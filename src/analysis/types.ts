import type { Color, PieceSymbol } from 'chess.js';
import type { AnalysisLine } from '../engine/types';

/** How good a move was, best first. */
export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface MoveFlags {
  hungPiece: boolean;
  missedMate: boolean;
  allowedMate: boolean;
  missedOpportunity: boolean;
}

export interface MoveRecord {
  ply: number;
  san: string;
  uci: string;
  color: Color;
  /** Optional player label (e.g. "Stockfish ~1600" in Watch mode); additive for backwards compatibility */
  playerLabel?: string;
  fenBefore: string;
  fenAfter: string;
  /** Evaluation before the move from the mover's perspective (mate = +/-10000) */
  evalBeforeCp: number;
  /** Evaluation after the move from the mover's perspective (mate = +/-10000) */
  evalAfterCp: number;
  bestMoveUci: string;
  bestMoveSan: string;
  bestLineSan: string[];
  winPctBefore: number;
  winPctAfter: number;
  winPctLoss: number;
  cpLoss: number;
  class: MoveClass;
  flags: MoveFlags;
  /** Top lines before the move (side-to-move perspective) for debug display */
  topLines: AnalysisLine[];
  /** Opponent's best reply UCI in fenAfter (used by Coach explanations) */
  opponentReplyUci: string | null;
  mateBefore: number | null;
  mateAfter: number | null;
  /** The piece a brilliant move gave up. */
  sacrificed?: PieceSymbol;
}

/** What a move is shown as. "Book" is a label for known opening moves only. */
export type MoveMark = MoveClass | 'book';

/** Every mark, best first: the order lists and legends use. */
export const MOVE_MARKS: readonly MoveMark[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'blunder',
];

/** The ratings a move can earn (no "Book"), best first. */
export const MOVE_CLASSES = MOVE_MARKS.filter((mark): mark is MoveClass => mark !== 'book');

export const MOVE_MARK_META: Record<MoveMark, { label: string; description: string }> = {
  brilliant: {
    label: 'Brilliant',
    description: 'You gave up a piece on purpose, and it works',
  },
  great: { label: 'Great', description: 'The only strong move here' },
  best: { label: 'Best', description: "The engine's top pick" },
  excellent: { label: 'Excellent', description: 'Practically as good as the top pick' },
  good: { label: 'Good', description: 'Solid, costs very little' },
  book: { label: 'Book', description: 'A known opening move' },
  inaccuracy: { label: 'Inaccuracy', description: 'A small slip' },
  mistake: { label: 'Mistake', description: 'A real slip that gives something away' },
  blunder: { label: 'Blunder', description: 'Throws away a big chunk of your winning chances' },
};

const GOOD_OR_BETTER: ReadonlySet<MoveMark> = new Set<MoveMark>([
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
]);

/** Anything from Good up: the move did no harm. */
export function isGoodOrBetter(mark: MoveMark): boolean {
  return GOOD_OR_BETTER.has(mark);
}

/** Brilliant and Great: moves worth stopping for. */
export function isStandout(mark: MoveMark): boolean {
  return mark === 'brilliant' || mark === 'great';
}

/**
 * What to show for a rated move. A known opening move reads "Book" instead of
 * a rating, unless it went wrong.
 */
export function markFor(record: Pick<MoveRecord, 'ply' | 'class'>, bookPlies: number): MoveMark {
  return record.ply <= bookPlies && isGoodOrBetter(record.class) ? 'book' : record.class;
}

const NO_FLAGS: MoveFlags = {
  hungPiece: false,
  missedMate: false,
  allowedMate: false,
  missedOpportunity: false,
};

/**
 * The move ratings in stored data that can be used, brought up to date. One
 * that is missing what every screen reads is left out: its move then shows as
 * not analyzed yet, instead of taking the page down.
 */
export function readStoredRecords(raw: unknown): MoveRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: Partial<MoveRecord> | null): item is MoveRecord => {
      if (!item || typeof item !== 'object') return false;
      const texts = [item.san, item.uci, item.fenBefore, item.fenAfter];
      const numbers = [item.ply, item.evalBeforeCp, item.evalAfterCp, item.winPctLoss];
      return (
        texts.every((value) => typeof value === 'string') &&
        numbers.every((value) => Number.isFinite(value)) &&
        MOVE_CLASSES.includes(item.class as MoveClass)
      );
    })
    .map((item) =>
      withCurrentRating({
        ...item,
        flags: { ...NO_FLAGS, ...item.flags },
        bestLineSan: item.bestLineSan ?? [],
        topLines: item.topLines ?? [],
        mateBefore: item.mateBefore ?? null,
        mateAfter: item.mateAfter ?? null,
      }),
    );
}

/** Where Good, Inaccuracy, Mistake and Blunder start, by win chance lost. */
export function classForLoss(winPctLoss: number): MoveClass {
  if (winPctLoss >= 20) return 'blunder';
  if (winPctLoss >= 10) return 'mistake';
  if (winPctLoss >= 5) return 'inaccuracy';
  return 'good';
}

/**
 * Brings a stored move up to the current rules. Best used to cover every
 * near-top move, and walking into a mate used to be a Blunder even in a game
 * that was already lost.
 */
export function withCurrentRating(record: MoveRecord): MoveRecord {
  const isTopMove =
    record.uci?.toLowerCase() === record.bestMoveUci?.toLowerCase() || record.san.endsWith('#');
  if (record.class === 'best' && !isTopMove) return { ...record, class: 'excellent' };
  const wasMateRule =
    record.class === 'blunder' && record.flags.allowedMate && !record.flags.hungPiece;
  if (!wasMateRule || !(record.winPctLoss < 20)) return record;
  return { ...record, class: isTopMove ? 'best' : classForLoss(record.winPctLoss) };
}
