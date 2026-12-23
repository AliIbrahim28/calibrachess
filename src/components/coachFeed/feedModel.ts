import type { Color, Square } from 'chess.js';
import type { PlanNote } from '../play/scoresheetModel';

/**
 * Shared helpers for the Play screen coach feed: move ids, captured coach
 * notes and the lesson narration log. The scoresheet (components/play/
 * scoresheetModel.ts) turns these into rows, moments and tips. Move ids are
 * keyed by ply + SAN, so an undo removes them and a replayed move gets a new one.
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

export interface ActiveLessonProgress {
  /** First step id of the lesson that is playing / paused right now. */
  firstStepId: string;
  /** Index of the step being shown now (lines after it are not revealed yet). */
  stepIndex: number;
}

const MAX_LESSON_LOG_ITEMS = 8;

export function formatMoveLabel(move: Pick<FeedMoveInput, 'moveNumber' | 'color' | 'san'>): string {
  return `${move.moveNumber}.${move.color === 'b' ? '..' : ''} ${move.san}`;
}

export function moveEntryId(move: Pick<FeedMoveInput, 'ply' | 'san'>): string {
  return `move-${move.ply}-${move.san}`;
}

/**
 * Plan tips: one per game phase, anchored where the phase was first seen.
 * While the game follows the opening book, all its moves share one row and the
 * tip stands under it, so it keeps up with the position until the book ends.
 */
export function updatePlanNotes(
  plans: PlanNote[],
  now: { phase: string | null; text: string | null; historyLength: number; inBook: boolean },
): PlanNote[] {
  const { phase, text, historyLength, inBook } = now;
  const kept = plans.filter((plan) => plan.anchorPly <= historyLength);
  if (historyLength === 0) return plans.length === 0 ? plans : [];
  const same = kept.length === plans.length ? plans : kept;
  if (!phase || !text) return same;
  const id = `plan-${phase}`;
  const known = kept.find((plan) => plan.id === id);
  if (!known) return [...kept, { id, anchorPly: historyLength, text }];
  if (!inBook || known.text === text) return same;
  return kept.map((plan) => (plan === known ? { ...plan, text } : plan));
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

export function revealLessonLines(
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
