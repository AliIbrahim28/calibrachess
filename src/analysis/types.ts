import type { Color } from 'chess.js';
import type { AnalysisLine } from '../engine/types';

export type MoveClass =
  | 'great'
  | 'best'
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
}

export interface MoveClassMeta {
  label: string;
  badge: string;
  color: string;
  squareGlow: string;
  rowTint: string;
  description: string;
}

export const MOVE_CLASS_META: Record<MoveClass, MoveClassMeta> = {
  great: {
    label: 'Great',
    badge: '★',
    color: '#4aa3ff',
    squareGlow: 'rgba(74, 163, 255, 0.42)',
    rowTint: 'rgba(74, 163, 255, 0.16)',
    description: 'Only strong move or decisive sacrifice',
  },
  best: {
    label: 'Best',
    badge: '✓',
    color: '#4aa3ff',
    squareGlow: 'rgba(74, 163, 255, 0.38)',
    rowTint: 'rgba(74, 163, 255, 0.14)',
    description: 'Engine top choice or under 2% win loss',
  },
  good: {
    label: 'Good',
    badge: '✓',
    color: '#5cc46a',
    squareGlow: 'rgba(92, 196, 106, 0.38)',
    rowTint: 'rgba(92, 196, 106, 0.14)',
    description: 'Solid move (under 5% win loss)',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    badge: '?!',
    color: '#f2c94c',
    squareGlow: 'rgba(242, 201, 76, 0.42)',
    rowTint: 'rgba(242, 201, 76, 0.15)',
    description: 'Slightly imprecise (5–10% win loss)',
  },
  mistake: {
    label: 'Mistake',
    badge: '?',
    color: '#f2994a',
    squareGlow: 'rgba(242, 153, 74, 0.45)',
    rowTint: 'rgba(242, 153, 74, 0.16)',
    description: 'Significant error (10–20% win loss)',
  },
  blunder: {
    label: 'Blunder',
    badge: '??',
    color: '#eb5757',
    squareGlow: 'rgba(235, 87, 87, 0.50)',
    rowTint: 'rgba(235, 87, 87, 0.18)',
    description: 'Major error, hung piece, or mate swing',
  },
};
