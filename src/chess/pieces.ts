import type { Chess, Color, PieceSymbol, Square } from 'chess.js';

/** The chess basics every part of the app shares. */

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/** In pawns. The king has no price: it is never traded. */
export const PIECE_VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const CAPTURED_ORDER = 'qrbnpk';

export function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

/** Captured pieces the way they are shown: queen first, pawns last. */
export function sortCaptured(pieces: PieceSymbol[]): PieceSymbol[] {
  return [...pieces].sort((a, b) => CAPTURED_ORDER.indexOf(a) - CAPTURED_ORDER.indexOf(b));
}

/** Material on the board from White's side, in pawns. */
export function whiteMaterialLead(chess: Chess): number {
  return chess
    .board()
    .flat()
    .reduce(
      (lead, piece) =>
        piece ? lead + (piece.color === 'w' ? 1 : -1) * PIECE_VALUES[piece.type] : lead,
      0,
    );
}

/** Where the king in check stands, or null when nobody is in check. */
export function findCheckedKing(chess: Chess): Square | null {
  if (!chess.isCheck()) return null;
  return chess.findPiece({ type: 'k', color: chess.turn() })[0] ?? null;
}
