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

/**
 * Games saved before Excellent existed called every near-top move Best.
 * Best now means the engine's own move (or checkmate).
 */
export function withCurrentRating(record: MoveRecord): MoveRecord {
  const isTopMove =
    record.uci?.toLowerCase() === record.bestMoveUci?.toLowerCase() || record.san.endsWith('#');
  return record.class === 'best' && !isTopMove ? { ...record, class: 'excellent' } : record;
}
