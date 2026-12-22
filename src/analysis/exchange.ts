import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { PIECE_VALUES } from '../chess/pieces';

/**
 * What captures are really worth once both sides have finished taking.
 * The ratings and the coach's words share this, so an even trade is never
 * called a hanging piece in one place and a trade in another.
 */
export type Values = Record<PieceSymbol, number>;
/** The same without pawns, to tell a gift from a trade that costs a pawn. */
const PIECES_ONLY: Values = { ...PIECE_VALUES, p: 0 };

/** Losing a piece leaves you a pawn or more down... */
const MIN_GIVEN = 1;
/** ...and at least a rook for a knight or bishop down, pawns not counted. */
const MIN_PIECES_GIVEN = 2;

/** What a capture takes, counting what a pawn gains by promoting. */
function gainOf(chess: Chess, from: Square, to: Square, values: Values): number {
  const promotes = chess.get(from)?.type === 'p' && (to[1] === '1' || to[1] === '8');
  // An empty square is a pawn taken en passant.
  return values[chess.get(to)?.type ?? 'p'] + (promotes ? values.q - values.p : 0);
}

/**
 * Plays a capture, runs `look` on the position after it and takes it back.
 * Undefined when the capture isn't legal. Building chess.js's own list of
 * captures costs many times more, and this runs for every rated move.
 */
function afterCapture<T>(chess: Chess, from: Square, to: Square, look: () => T): T | undefined {
  try {
    chess.move({ from, to, promotion: 'q' });
  } catch {
    return undefined;
  }
  const seen = look();
  chess.undo();
  return seen;
}

/** Where the side to move could take on `square` from, cheapest piece first. */
function takersOf(chess: Chess, square: Square): Square[] {
  const us = chess.turn();
  const isDefended = chess.attackers(square, us === 'w' ? 'b' : 'w').length > 0;
  return chess
    .attackers(square, us)
    .filter((from) => !isDefended || chess.get(from)!.type !== 'k')
    .sort((a, b) => rankOf(chess, a) - rankOf(chess, b));
}

/** Kings take last. */
const rankOf = (chess: Chess, square: Square) => PIECE_VALUES[chess.get(square)!.type] || 10;

/** Squares of the pieces the side to move could try to take, most valuable first. */
export function targets(chess: Chess, least: number): Square[] {
  return chess
    .board()
    .flat()
    .filter((p) => p && p.color !== chess.turn() && PIECE_VALUES[p.type] >= least)
    .sort((a, b) => PIECE_VALUES[b!.type] - PIECE_VALUES[a!.type])
    .map((p) => p!.square);
}

/** What the side to move wins by taking on `square`, if both sides keep taking there. */
export function exchangeOn(chess: Chess, square: Square, values: Values = PIECE_VALUES): number {
  for (const from of takersOf(chess, square)) {
    const net = netOf(chess, from, square, values);
    if (net !== null) return Math.max(0, net);
  }
  return 0;
}

/** What a capture is worth after the other side has taken back, or null if it isn't legal. */
export function netOf(
  chess: Chess,
  from: Square,
  to: Square,
  values: Values = PIECE_VALUES,
): number | null {
  const gain = gainOf(chess, from, to, values);
  return afterCapture(chess, from, to, () => gain - exchangeOn(chess, to, values)) ?? null;
}

/** True when the side to move can win back `least` or more at once. */
function canWinBack(chess: Chess, least: number, values: Values): boolean {
  if (least <= 0) return true;
  return targets(chess, PIECE_VALUES.p).some((square) =>
    takersOf(chess, square).some(
      (from) =>
        gainOf(chess, from, square, values) >= least &&
        (netOf(chess, from, square, values) ?? 0) >= least,
    ),
  );
}

/** True when taking leaves the other side at least `min` down in `values`. */
function staysLost(
  chess: Chess,
  from: Square,
  square: Square,
  taken: PieceSymbol | undefined,
  values: Values,
  min: number,
): boolean {
  const alreadyTaken = taken ? values[taken] : 0;
  const gain = gainOf(chess, from, square, values) - alreadyTaken;
  if (gain < min) return false;
  return Boolean(
    afterCapture(
      chess,
      from,
      square,
      () =>
        gain - exchangeOn(chess, square, values) >= min &&
        // A piece that comes straight back somewhere else was a trade.
        !canWinBack(chess, gain - min + 0.5, values),
    ),
  );
}

/**
 * True when the side to move can take the piece on `square` for good. `taken`
 * is what the other side's last move captured, so a trade counts as a trade.
 */
export function canTakeForGood(
  chess: Chess,
  square: Square,
  taken?: PieceSymbol,
  minPieces: number = MIN_PIECES_GIVEN,
): boolean {
  return takersOf(chess, square).some(
    (from) =>
      staysLost(chess, from, square, taken, PIECE_VALUES, MIN_GIVEN) &&
      staysLost(chess, from, square, taken, PIECES_ONLY, minPieces),
  );
}

/** True when taking the piece on `square` walks into mate in one: bait, not a trade. */
export function isMatingBait(chess: Chess, square: Square): boolean {
  return takersOf(chess, square).some((from) =>
    afterCapture(chess, from, square, () => chess.moves().some((san) => san.endsWith('#'))),
  );
}

/** The same position with the other side to move, or null when that isn't legal. */
export function passTurn(fen: string): Chess | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    const chess = new Chess(parts.join(' '));
    // The side that "passed" was in check: its king could be taken.
    const king = chess.findPiece({ type: 'k', color: parts[1] === 'w' ? 'b' : 'w' })[0];
    return !king || chess.isAttacked(king, chess.turn()) ? null : chess;
  } catch {
    return null;
  }
}

/**
 * The most `by` could get by taking the piece on `square`, whoever is to move.
 * Null when it can't be taken, or when `by` would have to answer a check first.
 */
export function bestCapture(fen: string, square: Square, by: Color): number | null {
  const chess = fen.split(' ')[1] === by ? new Chess(fen) : passTurn(fen);
  if (!chess) return null;
  const nets = takersOf(chess, square).flatMap((from) => netOf(chess, from, square) ?? []);
  return nets.length > 0 ? Math.max(...nets) : null;
}

/** True when `by` could win material by taking the piece on `square`. */
export function isHanging(fen: string, square: Square, by: Color): boolean {
  return (bestCapture(fen, square, by) ?? 0) > 0;
}
