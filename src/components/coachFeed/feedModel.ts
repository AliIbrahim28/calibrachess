import type { Color, Square } from 'chess.js';
import {
  MOVE_CLASS_META,
  type MoveClass,
  type MoveRecord as ClassifiedMoveRecord,
} from '../../analysis/types';
import { getPraiseMessage } from '../../coach/explain';

/**
 * Pure model for the live coach feed (Play screen).
 *
 * The feed is DERIVED from the live game: one message per player move, keyed
 * by ply + SAN, so an undo/take-back removes its message and a new move at the
 * same ply gets a fresh one. A message starts as `thinking` the moment the move
 * exists and is replaced in place (same id) once Stockfish classifies it.
 * Lesson narration (the text that used to sit in the on-board bubble) is kept
 * in a small append-only log and either attached to the move it explains or
 * shown as its own coach message.
 */

export interface FeedMoveInput {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  to: Square;
}

/** Richer text captured for a move (praise toast, warning explanation) so it outlives the transient source. */
export interface FeedNote {
  text: string;
  detail: string | null;
}

export interface FeedLessonLine {
  id: string;
  text: string;
}

export interface LessonLogItem {
  /** Stable feed id for this lesson message. */
  id: string;
  /** History length when the lesson started; the message sits after that move. */
  anchorPly: number;
  firstStepId: string;
  lines: FeedLessonLine[];
}

export type FeedMoveStatus = 'thinking' | 'ready' | 'unclassified';

export interface FeedMoveEntry {
  kind: 'move';
  id: string;
  ply: number;
  moveLabel: string;
  status: FeedMoveStatus;
  moveClass: MoveClass | null;
  text: string;
  detail: string | null;
  /** Narration lines for this move (warning / praise lesson), already cut to what has been spoken so far. */
  lessonLines: FeedLessonLine[];
  lessonId: string | null;
}

export interface FeedLessonEntry {
  kind: 'lesson';
  id: string;
  anchorPly: number;
  lines: FeedLessonLine[];
}

export type FeedEntry = FeedMoveEntry | FeedLessonEntry;

export interface ActiveLessonProgress {
  /** First step id of the lesson that is playing / paused right now. */
  firstStepId: string;
  /** Index of the step being shown now (lines after it are not revealed yet). */
  stepIndex: number;
}

export const MAX_FEED_MOVE_ENTRIES = 40;
export const MAX_LESSON_LOG_ITEMS = 8;

export function formatMoveLabel(move: Pick<FeedMoveInput, 'moveNumber' | 'color' | 'san'>): string {
  return `${move.moveNumber}.${move.color === 'b' ? '..' : ''} ${move.san}`;
}

export function moveEntryId(move: Pick<FeedMoveInput, 'ply' | 'san'>): string {
  return `move-${move.ply}-${move.san}`;
}

/** Default one-line coach reaction for a classified move when no richer text was captured. */
export function fallbackMoveText(record: ClassifiedMoveRecord): string {
  if (
    record.class === 'great' ||
    record.class === 'best' ||
    record.class === 'good'
  ) {
    return getPraiseMessage(record.class);
  }
  const label = MOVE_CLASS_META[record.class].label;
  if (record.bestMoveSan && record.bestMoveSan !== record.san) {
    return `${label}. ${record.bestMoveSan} was stronger.`;
  }
  return `${label}.`;
}

/**
 * Add or update the lesson log from the lesson player's transcript.
 * - Same first step as the newest item: text updated in place (e.g. Gemini rewording).
 * - Otherwise a new item is appended; the log keeps the newest `maxItems`.
 * - Items anchored after the current history (undone moves) are dropped.
 */
export function upsertLessonLog(
  log: LessonLogItem[],
  transcript: FeedLessonLine[],
  historyLength: number,
  /** Id to give the lesson if it turns out to be a new one. */
  newId: string,
  maxItems: number = MAX_LESSON_LOG_ITEMS,
): LessonLogItem[] {
  const pruned = log.filter((item) => item.anchorPly <= historyLength);
  if (transcript.length === 0) {
    return pruned.length === log.length ? log : pruned;
  }

  const lines = transcript.map((step) => ({ id: step.id, text: step.text }));
  const firstStepId = lines[0].id;
  const last = pruned[pruned.length - 1];

  if (last && last.firstStepId === firstStepId) {
    const sameText =
      last.lines.length === lines.length &&
      last.lines.every(
        (line, idx) => line.id === lines[idx].id && line.text === lines[idx].text,
      );
    if (sameText) {
      return pruned.length === log.length ? log : pruned;
    }
    return [...pruned.slice(0, -1), { ...last, lines }];
  }

  const next = [
    ...pruned,
    { id: newId, anchorPly: historyLength, firstStepId, lines },
  ];
  return next.length > maxItems ? next.slice(next.length - maxItems) : next;
}

/** Which player move (if any) a lesson narrates, from the lesson's step ids. */
export function findLessonMoveId(
  firstStepId: string,
  playerMoves: FeedMoveInput[],
): string | null {
  const warnMatch = /^warn-(\d+)-/.exec(firstStepId);
  if (warnMatch) {
    const ply = Number(warnMatch[1]);
    const move = playerMoves.find((m) => m.ply === ply);
    return move ? moveEntryId(move) : null;
  }
  if (firstStepId.startsWith('praise-')) {
    for (let i = playerMoves.length - 1; i >= 0; i -= 1) {
      const move = playerMoves[i];
      if (firstStepId === `praise-${move.san}-${move.to}`) {
        return moveEntryId(move);
      }
    }
  }
  return null;
}

function revealLines(
  item: LessonLogItem,
  activeLesson: ActiveLessonProgress | null,
  isNewestLesson: boolean,
): FeedLessonLine[] {
  if (
    isNewestLesson &&
    activeLesson &&
    activeLesson.firstStepId === item.firstStepId
  ) {
    return item.lines.slice(0, Math.max(1, activeLesson.stepIndex + 1));
  }
  return item.lines;
}

export interface BuildCoachFeedParams {
  moves: FeedMoveInput[];
  playerColor: Color;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  unclassifiedPlies: number[];
  engineUnavailable: boolean;
  notes: Record<string, FeedNote>;
  lessonLog: LessonLogItem[];
  activeLesson: ActiveLessonProgress | null;
  maxMoveEntries?: number;
}

export function buildCoachFeed({
  moves,
  playerColor,
  recordsByPly,
  unclassifiedPlies,
  engineUnavailable,
  notes,
  lessonLog,
  activeLesson,
  maxMoveEntries = MAX_FEED_MOVE_ENTRIES,
}: BuildCoachFeedParams): FeedEntry[] {
  const historyLength = moves.length;
  const playerMoves = moves.filter((m) => m.color === playerColor);

  // Attach each lesson to the move it narrates (newest lesson wins per move).
  const lessonByMoveId = new Map<string, LessonLogItem>();
  const standaloneLessons: LessonLogItem[] = [];
  const liveLog = lessonLog.filter((item) => item.anchorPly <= historyLength);
  const newestLessonId = liveLog[liveLog.length - 1]?.id ?? null;

  for (const item of liveLog) {
    const moveId = findLessonMoveId(item.firstStepId, playerMoves);
    if (moveId) {
      lessonByMoveId.set(moveId, item);
    } else if (!/^(warn|praise)-/.test(item.firstStepId)) {
      standaloneLessons.push(item);
    }
  }

  const visibleMoves = playerMoves.slice(-maxMoveEntries);
  const firstVisiblePly = visibleMoves[0]?.ply ?? 0;

  const moveEntries: FeedMoveEntry[] = visibleMoves.map((move) => {
    const id = moveEntryId(move);
    const record = recordsByPly[move.ply];
    const note = notes[id];
    const lesson = lessonByMoveId.get(id) ?? null;
    const lessonLines = lesson
      ? revealLines(lesson, activeLesson, lesson.id === newestLessonId)
      : [];

    const isClassified = Boolean(record && record.san === move.san);
    let status: FeedMoveStatus = 'thinking';
    if (isClassified) {
      status = 'ready';
    } else if (engineUnavailable || unclassifiedPlies.includes(move.ply)) {
      status = 'unclassified';
    }

    let text = '';
    let detail: string | null = null;
    if (status === 'ready' && record) {
      text = note?.text ?? fallbackMoveText(record);
      detail = note?.detail ?? null;
    } else if (status === 'unclassified') {
      text = engineUnavailable
        ? 'The engine is unavailable, so I can’t judge this move.'
        : 'I couldn’t analyze this move in time.';
    }

    return {
      kind: 'move',
      id,
      ply: move.ply,
      moveLabel: formatMoveLabel(move),
      status,
      moveClass: status === 'ready' && record ? record.class : null,
      text,
      detail,
      lessonLines:
        status === 'ready'
          ? lessonLines.filter((line) => line.text.trim() !== text.trim())
          : [],
      lessonId: lesson?.id ?? null,
    };
  });

  const lessonEntries: FeedLessonEntry[] = standaloneLessons
    .filter((item) => item.anchorPly >= firstVisiblePly - 1)
    .map((item) => ({
      kind: 'lesson',
      id: item.id,
      anchorPly: item.anchorPly,
      lines: revealLines(item, activeLesson, item.id === newestLessonId),
    }));

  // Merge: moves by ply (1-based). A lesson anchored at history length N
  // started after move N, so it sits before any move with ply > N.
  const merged: FeedEntry[] = [];
  let lessonIdx = 0;
  for (const entry of moveEntries) {
    while (
      lessonIdx < lessonEntries.length &&
      lessonEntries[lessonIdx].anchorPly < entry.ply
    ) {
      merged.push(lessonEntries[lessonIdx]);
      lessonIdx += 1;
    }
    merged.push(entry);
  }
  while (lessonIdx < lessonEntries.length) {
    merged.push(lessonEntries[lessonIdx]);
    lessonIdx += 1;
  }
  return merged;
}
