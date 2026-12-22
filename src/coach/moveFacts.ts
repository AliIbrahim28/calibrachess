import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { netOf } from '../analysis/exchange';

/** Checks behind what the coach says about a move, so it only says what is true. */

const HOME: Record<string, readonly string[]> = {
  wn: ['b1', 'g1'],
  wb: ['c1', 'f1'],
  bn: ['b8', 'g8'],
  bb: ['c8', 'f8'],
};

/** A knight or bishop leaving the square it starts the game on. */
export function isDeveloping(move: { piece: PieceSymbol; from: string; color: Color }): boolean {
  return HOME[move.color + move.piece]?.includes(move.from) ?? false;
}

/** How many king steps a square is from the nearest centre square. */
function stepsFromCenter(square: string): number {
  const file = Math.abs(square.charCodeAt(0) - 97 - 3.5);
  const rank = Math.abs(Number(square[1]) - 4.5);
  return Math.max(file, rank) - 0.5;
}

export function headsForCenter(from: string, to: string): boolean {
  return stepsFromCenter(to) < stepsFromCenter(from);
}

/** Both rooks on the back rank with nothing between them. */
export function rooksAreConnected(fen: string, color: Color): boolean {
  const row = new Chess(fen).board()[color === 'w' ? 7 : 0];
  const rooks = row.flatMap((cell, file) =>
    cell?.type === 'r' && cell.color === color ? [file] : [],
  );
  if (rooks.length < 2) return false;
  return row.slice(rooks[0] + 1, rooks[rooks.length - 1]).every((cell) => cell === null);
}

/** Pawns on a file: 'open' has none, 'half-open' only the other side's. */
export function fileFor(fen: string, square: string, color: Color): 'open' | 'half-open' | null {
  const file = square.charCodeAt(0) - 97;
  const pawns = new Chess(fen)
    .board()
    .map((row) => row[file])
    .filter((cell) => cell?.type === 'p');
  if (pawns.some((pawn) => pawn!.color === color)) return null;
  return pawns.length > 0 ? 'half-open' : 'open';
}

export type CaptureOutcome = 'won' | 'took-back' | 'traded' | 'took';

/**
 * What a capture really got: something for nothing, the other half of a trade,
 * or just a piece among others changing hands.
 */
export function captureOutcome(
  capture: { fenBefore: string; from: string; to: string },
  replyUci: string | null | undefined,
  previous?: { to: string; captured?: PieceSymbol },
): CaptureOutcome {
  if (previous?.captured && previous.to === capture.to) return 'took-back';
  const chess = new Chess(capture.fenBefore);
  const net = netOf(chess, capture.from as Square, capture.to as Square) ?? 0;
  if (net < 0) return 'took';
  if (net === 0) return 'traded';
  // Sometimes the piece comes back on another square.
  chess.move({ from: capture.from, to: capture.to, promotion: 'q' });
  const [from, to] = [replyUci?.slice(0, 2) as Square, replyUci?.slice(2, 4) as Square];
  if (replyUci && chess.get(to) && (netOf(chess, from, to) ?? 0) >= net) return 'traded';
  return 'won';
}

/** What the only strong move was good for, from its win chance afterwards. */
export function onlyMoveOutcome(winPctAfter: number): string {
  if (winPctAfter >= 60) return 'kept the upper hand';
  if (winPctAfter >= 40) return 'kept the game level';
  return 'kept you in the game';
}
