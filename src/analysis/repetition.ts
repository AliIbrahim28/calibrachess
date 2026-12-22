/** Same pieces, side to move, castling and en passant: what counts as a repeat. */
const positionKey = (fen: string) => fen.split(' ', 4).join(' ');

/**
 * True when `ply` is the last move of the game and brings the same position up
 * for the third time. An earlier repeat that nobody stopped for was no draw.
 */
export function endedByRepetition(
  moves: { ply: number; fenBefore: string; fenAfter: string }[],
  ply: number,
): boolean {
  const last = moves[moves.length - 1];
  if (!last || last.ply !== ply) return false;
  const key = positionKey(last.fenAfter);
  return moves.filter((move) => positionKey(move.fenBefore) === key).length >= 2;
}
