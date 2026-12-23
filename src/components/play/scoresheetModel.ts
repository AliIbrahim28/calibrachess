import type { Color, Square } from 'chess.js';
import {
  MOVE_MARK_META,
  isGoodOrBetter,
  isStandout,
  markFor,
  type MoveClass,
  type MoveMark,
  type MoveRecord as ClassifiedMoveRecord,
} from '../../analysis/types';
import { PIECE_NAMES } from '../../chess/pieces';
import { formatEvalNumber } from '../../coach/explain';
import { onlyMoveOutcome } from '../../coach/moveFacts';
import { matchOpeningBook } from '../../history/openings';
import {
  findLessonMoveId,
  formatMoveLabel,
  moveEntryId,
  revealLessonLines,
  type ActiveLessonProgress,
  type FeedLessonLine,
  type FeedNote,
  type LessonLogItem,
} from '../coachFeed/feedModel';

/**
 * Pure model for the Play screen scoresheet feed.
 *
 * Every move is one quiet line on a scoresheet (move no. | White | Black |
 * remark | eval). Only real moments get more room: the player's inaccuracy or
 * worse, a great ("brilliant") move, an opponent slip, and coach plan tips.
 * Items are only ever appended or filled in place while a game goes on, so the
 * panel never pushes rows that are already on screen.
 *
 * Display only: it reads classifications, it never decides them.
 */

export interface SheetMoveInput {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  to: Square;
}

export interface PlanNote {
  id: string;
  /** History length when the tip was captured; it sits after that ply. */
  anchorPly: number;
  text: string;
  /** The player asked for it (a hint), so it shows even while the moves so far
   *  are folded into the opening-book row. */
  asked?: boolean;
}

export type RemarkStatus = 'thinking' | 'ready' | 'unclassified';
type RemarkTone = MoveMark;

export interface SheetRemark {
  status: RemarkStatus;
  tone: RemarkTone | null;
  word: string;
  reason: string | null;
}

export interface SheetCell {
  ply: number;
  san: string;
  isPlayer: boolean;
}

export interface SheetRowItem {
  kind: 'row';
  id: string;
  moveNumber: number;
  white: SheetCell | null;
  black: SheetCell | null;
  /** True when White's half of this move sits in the row above (a moment came between). */
  continued: boolean;
  remark: SheetRemark | null;
  evalText: string | null;
  /** Feed id of the player's move in this row (for timing + tests). */
  playerFeedId: string | null;
}

export interface SheetBookItem {
  kind: 'book';
  id: 'book';
  fromMove: number;
  toMove: number;
  opening: string | null;
  rows: SheetRowItem[];
}

export interface SheetMomentItem {
  kind: 'moment';
  id: string;
  ply: number;
  side: 'player' | 'opponent';
  moveLabel: string;
  tone: MoveClass | 'opponent';
  tagWord: string;
  evalBefore: string;
  evalAfter: string;
  verdict: string;
  body: string | null;
  /** The move in `body` to underline. */
  highlight: string | null;
}

interface SheetTipItem {
  kind: 'tip';
  id: string;
  lines: FeedLessonLine[];
}

export type SheetItem = SheetRowItem | SheetBookItem | SheetMomentItem | SheetTipItem;

/** Eval drop (pawns x100) that earns the "by less" remark on a Good-or-better move. */
const WINNING_BY_LESS_CP = 150;
/** Swing (pawns x100) in the player's favour that makes an opponent move a moment. */
const OPPONENT_SLIP_CP = 150;
/** Above this the player is already winning big; an extra swing is not news. */
const OPPONENT_SLIP_MAX_BEFORE_CP = 300;
const EVAL_CLAMP_CP = 1500;
/** From here a side is winning (pawns x100). */
const WINNING_CP = 300;
/** An opponent's slip is no chance while you are still this far behind. */
const STILL_LOST_CP = -300;

function classWord(tone: RemarkTone): string {
  return MOVE_MARK_META[tone].label;
}

function clampCp(cp: number): number {
  return Math.max(-EVAL_CLAMP_CP, Math.min(EVAL_CLAMP_CP, cp));
}

/** True when a Good-or-better move made a won game 1.5 pawns or more less won. */
export function isWinningByLess(record: ClassifiedMoveRecord): boolean {
  if (!isGoodOrBetter(record.class) || record.evalAfterCp < WINNING_CP) return false;
  if (record.mateBefore !== null || record.mateAfter !== null) return false;
  // Giving it up was the point, or the engine would have played the same.
  if (record.class === 'brilliant' || record.uci === record.bestMoveUci) return false;
  return record.evalBeforeCp - record.evalAfterCp >= WINNING_BY_LESS_CP;
}

/** Short reason shown after the class word on a routine line. */
export function shortReason(record: ClassifiedMoveRecord): string | null {
  // Nothing to point out when even the engine's own move allows it.
  if (record.flags.allowedMate && record.uci !== record.bestMoveUci) return 'allows a mate';
  if (record.flags.missedMate) return 'there was a mate here';
  // The hanging-piece flag is a static check. When the engine still rates
  // the move Good or better, the piece is not really lost (it is defended
  // tactically, or taking it loses), so the remark would contradict the tag.
  if (record.flags.hungPiece && !isGoodOrBetter(record.class)) {
    return 'leaves a piece hanging';
  }
  if (isWinningByLess(record)) return 'still winning, but by less';
  if (record.flags.missedOpportunity) return 'missed a chance';
  return null;
}

export function isPlayerMoment(record: ClassifiedMoveRecord): boolean {
  return isStandout(record.class) || !isGoodOrBetter(record.class);
}

/**
 * How far the opponent's move between two player moves swung the eval to the
 * player (pawns x100), or null when it is not a moment.
 */
export function opponentSlipCp(
  previous: ClassifiedMoveRecord | undefined,
  next: ClassifiedMoveRecord | undefined,
): number | null {
  if (!previous || !next) return null;
  if (next.ply !== previous.ply + 2) return null;
  const before = clampCp(previous.evalAfterCp);
  const after = clampCp(next.evalBeforeCp);
  if (before > OPPONENT_SLIP_MAX_BEFORE_CP || after < STILL_LOST_CP) return null;
  const swing = after - before;
  return swing >= OPPONENT_SLIP_CP ? swing : null;
}

/** Where `text` names the move `san`, or -1. "your queen on e4" is a square, not the move e4. */
export function indexOfMove(text: string, san: string): number {
  for (let at = text.indexOf(san); at >= 0; at = text.indexOf(san, at + 1)) {
    const before = text.slice(0, at);
    const after = text[at + san.length] ?? '';
    if (!/\w$|\bon $/.test(before) && !/[\w+#=]/.test(after)) return at;
  }
  return -1;
}

function firstSentences(text: string, count: number): string {
  const parts = text.match(/[^.!?]+[.!?]+(\s|$)/g);
  if (!parts || parts.length <= count) return text.trim();
  return parts.slice(0, count).join('').trim();
}

/**
 * Short headline for a player moment. The coach's own headline repeats the
 * class word ("Blunder! You lost ..."), which the tag already shows, so the
 * verdict is built here from the record (display only).
 */
export function momentVerdict(record: ClassifiedMoveRecord): string {
  if (record.class === 'brilliant') return 'A real sacrifice, and it works.';
  if (record.class === 'great') return 'The one strong move.';
  if (record.flags.allowedMate) return 'That allows a forced mate.';
  if (record.flags.missedMate) return 'There was a mate here.';
  if (record.flags.hungPiece) return 'That leaves a piece hanging.';
  const before = clampCp(record.evalBeforeCp);
  const after = clampCp(record.evalAfterCp);
  const swing = Math.round((before - after) / 10) / 10;
  if (swing >= 1) {
    const pawns = swing === 1 ? '1 pawn' : `${swing} pawns`;
    if (record.class === 'blunder') return `That gives away ${pawns}.`;
    if (record.class === 'mistake') return `That costs about ${pawns}.`;
    return `A small slip, about ${pawns}.`;
  }
  if (record.class === 'blunder') return 'That costs a lot.';
  if (record.class === 'mistake') return 'That gives something away.';
  return 'A small slip.';
}

/** The card of a brilliant or great move, until the player moves again. */
export function newStandout(items: SheetItem[]): SheetMomentItem | null {
  for (const item of [...items].reverse()) {
    if (item.kind === 'moment' && item.side === 'player') {
      return item.tone !== 'opponent' && isStandout(item.tone) ? item : null;
    }
    if (item.kind === 'row' && item.playerFeedId) return null;
  }
  return null;
}

/** What a brilliant move gave up and what the engine says it got. */
function brilliantReason(record: ClassifiedMoveRecord): string {
  const gift = record.sacrificed ? `your ${PIECE_NAMES[record.sacrificed]}` : 'material';
  const cp = record.evalAfterCp;
  let result = 'the game stays level';
  if (record.mateAfter !== null && record.mateAfter > 0) {
    result = 'it leads to checkmate';
  } else if (cp >= 300) {
    result = 'you are winning';
  } else if (cp >= 50) {
    result = 'you come out better';
  }
  return `You offered ${gift}, and ${result}.`;
}

function buildPlayerMoment(
  move: SheetMoveInput,
  record: ClassifiedMoveRecord,
  note: FeedNote | undefined,
): SheetMomentItem {
  const isGreat = isStandout(record.class);
  const verdict = momentVerdict(record);
  let body: string | null;
  if (record.class === 'brilliant') {
    body = brilliantReason(record);
  } else if (isGreat) {
    body = note?.text ?? `Only this move ${onlyMoveOutcome(record.winPctAfter)}.`;
  } else {
    body = note?.detail ? firstSentences(note.detail, 2) : null;
  }

  // Name the stronger move once, and underline it.
  const bestSan = record.bestMoveSan !== record.san ? record.bestMoveSan : null;
  const namesBest = () => Boolean(body && bestSan && indexOfMove(body, bestSan) >= 0);
  if (!isGreat && bestSan && !namesBest()) {
    const followUp = (record.bestLineSan ?? []).slice(1, 3).join(' ');
    const better = `Better was ${bestSan}${followUp ? `, then ${followUp}` : ''}.`;
    body = body ? `${body} ${better}` : better;
  }
  const highlight = namesBest() ? bestSan : null;

  return {
    kind: 'moment',
    id: `moment-${move.ply}-${move.san}`,
    ply: move.ply,
    side: 'player',
    moveLabel: formatMoveLabel(move),
    tone: record.class,
    tagWord: classWord(record.class),
    evalBefore: formatEvalNumber(record.evalBeforeCp, record.mateBefore),
    evalAfter: formatEvalNumber(record.evalAfterCp, record.mateAfter),
    verdict,
    body,
    highlight,
  };
}

function buildOpponentMoment(
  opponentMove: SheetMoveInput,
  previous: ClassifiedMoveRecord,
  next: ClassifiedMoveRecord,
): SheetMomentItem {
  const kept = isGoodOrBetter(next.class);
  const body = kept
    ? `${opponentMove.san} gave you a chance, and ${next.san} took it.`
    : `${opponentMove.san} gave you a chance. ${next.san} let some of it go.`;
  return {
    kind: 'moment',
    id: `moment-opp-${opponentMove.ply}-${opponentMove.san}`,
    ply: opponentMove.ply,
    side: 'opponent',
    moveLabel: formatMoveLabel(opponentMove),
    tone: 'opponent',
    tagWord: 'Opponent slip',
    evalBefore: formatEvalNumber(previous.evalAfterCp, previous.mateAfter),
    evalAfter: formatEvalNumber(next.evalBeforeCp, next.mateBefore),
    verdict: 'Your opponent slipped.',
    body,
    highlight: opponentMove.san,
  };
}

export interface BuildScoresheetParams {
  moves: SheetMoveInput[];
  playerColor: Color;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  unclassifiedPlies: number[];
  engineUnavailable: boolean;
  coachEnabled: boolean;
  /** Group the opening book (off for games from a custom position). */
  useBook: boolean;
  notes: Record<string, FeedNote>;
  lessonLog: LessonLogItem[];
  activeLesson: ActiveLessonProgress | null;
  planNotes?: PlanNote[];
}

/** Leading plies that are shown inside the collapsed book group (whole moves only). */
function bookCutPly(
  moves: SheetMoveInput[],
  playerColor: Color,
  recordsByPly: Record<number, ClassifiedMoveRecord>,
): { plies: number; opening: string | null; known: number } {
  const { plies, name } = matchOpeningBook(moves.map((m) => m.san));
  let cut = Math.min(plies, moves.length);
  // A player book move the engine still flagged stays out of the group.
  for (const move of moves.slice(0, cut)) {
    const record = recordsByPly[move.ply];
    if (
      move.color === playerColor &&
      record &&
      record.san === move.san &&
      !isGoodOrBetter(record.class)
    ) {
      cut = move.ply - 1;
      break;
    }
  }
  cut -= cut % 2;
  if (moves[0] && moves[0].color !== 'w') cut = 0;
  return { plies: cut, opening: name, known: plies };
}

export function buildScoresheet({
  moves,
  playerColor,
  recordsByPly,
  unclassifiedPlies,
  engineUnavailable,
  coachEnabled,
  useBook,
  notes,
  lessonLog,
  activeLesson,
  planNotes = [],
}: BuildScoresheetParams): SheetItem[] {
  const historyLength = moves.length;
  const items: SheetItem[] = [];
  const playerMoves = moves.filter((m) => m.color === playerColor);

  // Standalone coach tips (lessons not about one move), by anchor ply.
  const liveLog = lessonLog.filter((item) => item.anchorPly <= historyLength);
  const newestLessonId = liveLog[liveLog.length - 1]?.id ?? null;
  const tipsByPly = new Map<number, SheetTipItem[]>();
  const pushTip = (anchor: number, tip: SheetTipItem) => {
    const list = tipsByPly.get(anchor) ?? [];
    list.push(tip);
    tipsByPly.set(anchor, list);
  };
  if (coachEnabled) {
    for (const item of liveLog) {
      if (findLessonMoveId(item.firstStepId, playerMoves)) continue;
      if (/^(warn|praise)-/.test(item.firstStepId)) continue;
      pushTip(item.anchorPly, {
        kind: 'tip',
        id: item.id,
        lines: revealLessonLines(item, activeLesson, item.id === newestLessonId),
      });
    }
    const said = new Set([...tipsByPly.values()].flat().flatMap((t) => t.lines.map((l) => l.text)));
    for (const plan of planNotes) {
      if (plan.anchorPly > historyLength || said.has(plan.text)) continue;
      pushTip(plan.anchorPly, {
        kind: 'tip',
        id: plan.id,
        lines: [{ id: `${plan.id}-line`, text: plan.text }],
      });
    }
  }

  const book = useBook
    ? bookCutPly(moves, playerColor, recordsByPly)
    : { plies: 0, opening: null, known: 0 };

  const makeRemark = (move: SheetMoveInput): {
    remark: SheetRemark | null;
    evalText: string | null;
  } => {
    const record = recordsByPly[move.ply];
    const isClassified = Boolean(record && record.san === move.san);
    if (isClassified && record) {
      if (move.ply <= book.plies) {
        return {
          remark: { status: 'ready', tone: 'book', word: 'Book', reason: null },
          evalText: formatEvalNumber(record.evalAfterCp, record.mateAfter),
        };
      }
      return {
        remark: {
          status: 'ready',
          tone: markFor(record, book.known),
          word: classWord(markFor(record, book.known)),
          reason: shortReason(record),
        },
        evalText: formatEvalNumber(record.evalAfterCp, record.mateAfter),
      };
    }
    if (engineUnavailable || unclassifiedPlies.includes(move.ply)) {
      return {
        remark: {
          status: 'unclassified',
          tone: null,
          word: 'Not checked',
          reason: engineUnavailable ? 'engine unavailable' : 'ran out of time',
        },
        evalText: null,
      };
    }
    if (move.ply <= book.plies) {
      return {
        remark: { status: 'ready', tone: 'book', word: 'Book', reason: null },
        evalText: null,
      };
    }
    if (!coachEnabled) return { remark: null, evalText: null };
    return {
      remark: { status: 'thinking', tone: null, word: '', reason: null },
      evalText: null,
    };
  };

  let current: SheetRowItem | null = null;
  const bookRows: SheetRowItem[] = [];
  let target: SheetItem[] = items;

  const flush = () => {
    if (current) {
      target.push(current);
      current = null;
    }
  };

  for (const tip of tipsByPly.get(0) ?? []) items.push(tip);

  if (book.plies > 0) {
    target = bookRows;
  }

  for (const move of moves) {
    const isPlayer = move.color === playerColor;
    const cell: SheetCell = { ply: move.ply, san: move.san, isPlayer };
    const feedId = moveEntryId(move);

    if (move.color === 'w') {
      flush();
      current = {
        kind: 'row',
        id: `row-${move.ply}-${move.san}`,
        moveNumber: move.moveNumber,
        white: cell,
        black: null,
        continued: false,
        remark: null,
        evalText: null,
        playerFeedId: null,
      };
    } else {
      const open = current as SheetRowItem | null;
      if (open && open.moveNumber === move.moveNumber && !open.black) {
        open.black = cell;
      } else {
        flush();
        current = {
          kind: 'row',
          id: `row-${move.ply}-${move.san}`,
          moveNumber: move.moveNumber,
          white: null,
          black: cell,
          continued: true,
          remark: null,
          evalText: null,
          playerFeedId: null,
        };
      }
    }

    if (isPlayer && current) {
      const row = current as SheetRowItem;
      const { remark, evalText } = makeRemark(move);
      row.remark = remark;
      row.evalText = evalText;
      row.playerFeedId = feedId;
    }

    if (move.ply === book.plies && book.plies > 0) {
      flush();
      target = items;
      const askedIds = new Set(planNotes.filter((n) => n.asked).map((n) => n.id));
      const asked = [...tipsByPly.entries()]
        .filter(([ply]) => ply > 0 && ply <= book.plies)
        .flatMap(([, tips]) => tips.filter((tip) => askedIds.has(tip.id)));
      items.push({
        kind: 'book',
        id: 'book',
        fromMove: 1,
        toMove: moves[book.plies - 1].moveNumber,
        opening: book.opening,
        rows: bookRows,
      });
      items.push(...asked);
      continue;
    }
    if (move.ply < book.plies) continue;

    const extras: SheetItem[] = [];
    if (coachEnabled && isPlayer) {
      const record = recordsByPly[move.ply];
      if (record && record.san === move.san) {
        const previous = recordsByPly[move.ply - 2];
        const opponentMove = moves[move.ply - 2];
        if (
          opponentMove &&
          previous &&
          previous.san === moves[move.ply - 3]?.san &&
          opponentSlipCp(previous, record) !== null
        ) {
          extras.push(buildOpponentMoment(opponentMove, previous, record));
        }
        if (isPlayerMoment(record) && markFor(record, book.known) !== 'book') {
          extras.push(buildPlayerMoment(move, record, notes[feedId]));
        }
      }
    }
    for (const tip of tipsByPly.get(move.ply) ?? []) extras.push(tip);

    if (extras.length > 0) {
      flush();
      items.push(...extras);
    }
  }
  flush();

  // Tips anchored inside the book go right after the group.
  if (book.plies > 0) {
    const bookIndex = items.findIndex((item) => item.kind === 'book');
    const inside: SheetTipItem[] = [];
    for (let ply = 1; ply < book.plies; ply += 1) {
      inside.push(...(tipsByPly.get(ply) ?? []));
    }
    if (bookIndex >= 0 && inside.length > 0) {
      items.splice(bookIndex + 1, 0, ...inside);
    }
  }

  return items;
}

/** Feed ids of player moves with their remark status, newest last (for timing). */
export function collectRemarkStatuses(
  items: SheetItem[],
): Array<{ id: string; status: RemarkStatus }> {
  const out: Array<{ id: string; status: RemarkStatus }> = [];
  const visit = (row: SheetRowItem) => {
    if (row.playerFeedId && row.remark) {
      out.push({ id: row.playerFeedId, status: row.remark.status });
    }
  };
  for (const item of items) {
    if (item.kind === 'row') visit(item);
    else if (item.kind === 'book') item.rows.forEach(visit);
  }
  return out;
}
