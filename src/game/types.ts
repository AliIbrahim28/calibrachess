import type { Color, PieceSymbol, Square } from 'chess.js';

export type BoardOrientation = 'white' | 'black';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export type SoundEffect = 'move' | 'capture' | 'castle' | 'check';

export type GameOutcome =
  | 'playing'
  | 'checkmate'
  | 'stalemate'
  | 'draw_insufficient'
  | 'draw_threefold'
  | 'draw_fifty_move'
  | 'draw'
  | 'resigned';

export interface GameStatus {
  isGameOver: boolean;
  isCheck: boolean;
  outcome: GameOutcome;
  winner: Color | null;
  message: string;
}

export interface MoveRecord {
  ply: number;
  moveNumber: number;
  color: Color;
  from: Square;
  to: Square;
  san: string;
  fenBefore: string;
  fenAfter: string;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
}

export interface MovePair {
  moveNumber: number;
  white?: MoveRecord;
  black?: MoveRecord;
}

export interface LastMove {
  from: Square;
  to: Square;
}

export interface LegalTarget {
  square: Square;
  isCapture: boolean;
}

export interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

export interface CapturedPiecesState {
  /** Black pieces captured by White, sorted by descending value */
  byWhite: PieceSymbol[];
  /** White pieces captured by Black, sorted by descending value */
  byBlack: PieceSymbol[];
  /** Positive means White is ahead in material; negative means Black is ahead */
  materialAdvantage: number;
}
