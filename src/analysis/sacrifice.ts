import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';

type Values = Record<PieceSymbol, number>;
const VALUE: Values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** The same without pawns, to tell a gift from a trade that costs a pawn. */
const PIECES_ONLY: Values = { ...VALUE, p: 0 };

/** After taking back what you can, a sacrifice leaves you a pawn or more down... */
const MIN_GIVEN = 1;
/** ...and at least a rook for a knight or bishop down, pawns not counted. */
const MIN_PIECES_GIVEN = 2;

const promotionGain = (move: Move, values: Values) =>
  move.promotion ? values[move.promotion] - values.p : 0;

/** The legal captures on `square`, cheapest piece first. */
function capturesOn(chess: Chess, square: Square): Move[] {
  return chess
    .attackers(square, chess.turn())
    .flatMap((from) => chess.moves({ verbose: true, square: from }))
    .filter((m) => m.to === square && m.captured)
    .sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
}

/** Squares of the pieces the side to move could try to take, `least` in value or more. */
function targets(chess: Chess, least: number): Square[] {
  return chess
    .board()
    .flat()
    .filter((p) => p && p.color !== chess.turn() && VALUE[p.type] >= least)
    .map((p) => p!.square);
}

/** What the side to move wins by taking on `square`, if both sides keep taking there. */
function exchangeOn(chess: Chess, square: Square, values: Values): number {
  const cheapest = capturesOn(chess, square)[0];
  return cheapest ? Math.max(0, netOf(chess, cheapest, values)) : 0;
}

/** What a capture is worth after the other side has taken back. */
function netOf(chess: Chess, capture: Move, values: Values): number {
  chess.move(capture);
  const net =
    values[capture.captured!] +
    promotionGain(capture, values) -
    exchangeOn(chess, capture.to, values);
  chess.undo();
  return net;
}

/** The most the side to move can win back at once. */
function bestReply(chess: Chess, values: Values): number {
  const wins = targets(chess, VALUE.p)
    .flatMap((square) => capturesOn(chess, square))
    .map((capture) => netOf(chess, capture, values));
  return Math.max(0, ...wins);
}

const hasMateInOne = (chess: Chess) => chess.moves().some((san) => san.endsWith('#'));

/** True when taking `capture.to` leaves the giver at least `min` down in `values`. */
function staysGiven(
  chess: Chess,
  capture: Move,
  taken: PieceSymbol | undefined,
  values: Values,
  min: number,
): boolean {
  const alreadyTaken = taken ? values[taken] : 0;
  if (netOf(chess, capture, values) - alreadyTaken < min) return false;
  chess.move(capture);
  // A piece that comes straight back somewhere else on the board was a trade.
  const down = values[capture.captured!] - alreadyTaken - bestReply(chess, values);
  const given = down >= min || hasMateInOne(chess);
  chess.undo();
  return given;
}

/** True when the side to move can take `square` for good, `taken` being what the last move captured. */
function isGift(chess: Chess, square: Square, taken: PieceSymbol | undefined): boolean {
  return capturesOn(chess, square).some(
    (capture) =>
      staysGiven(chess, capture, taken, VALUE, MIN_GIVEN) &&
      staysGiven(chess, capture, taken, PIECES_ONLY, MIN_PIECES_GIVEN),
  );
}

/** The same position with the other side to move, or null when that isn't legal. */
function passTurn(fen: string): Chess | null {
  const parts = fen.split(' ');
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  try {
    const chess = new Chess(parts.join(' '));
    // The side that "passed" was in check: its king could be taken.
    return chess.moves({ verbose: true }).some((m) => m.captured === 'k') ? null : chess;
  } catch {
    return null;
  }
}

/**
 * The piece a move gives up on purpose, or null when it gives up nothing.
 * Says nothing about whether that was wise; the engine score does.
 */
export function sacrificedPiece(fenBefore: string, uci: string): PieceSymbol | null {
  const chess = new Chess(fenBefore);
  let played: Move;
  try {
    played = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
  } catch {
    return null;
  }
  if (chess.isGameOver()) return null;

  // The biggest gift is the one that counts.
  const square = targets(chess, VALUE.n)
    .sort((x, y) => VALUE[chess.get(y)!.type] - VALUE[chess.get(x)!.type])
    .find((target) => isGift(chess, target, played.captured));
  if (!square) return null;
  const piece = chess.get(square)!.type;
  // A new queen that gets taken cost a pawn.
  if (square === played.to) return played.promotion ? null : piece;

  // The piece was in danger before the move too. Leaving it there is only a
  // choice if it could have moved away, or its attacker been taken, without
  // losing as much elsewhere.
  const before = passTurn(fenBefore);
  if (!before) return null; // In check: there was no free choice.
  if (!isGift(before, square, undefined)) return piece;
  const attackers = before.attackers(square, before.turn());
  const options = new Chess(fenBefore);
  const couldSave = options
    .moves({ verbose: true })
    .filter((move) => move.from === square || attackers.includes(move.to))
    .some((move) => {
      options.move(move);
      const lost = targets(options, VALUE[piece]).some((t) => isGift(options, t, move.captured));
      options.undo();
      return !lost;
    });
  return couldSave ? piece : null;
}

/** True for a capture that simply wins material, such as taking back a piece. */
export function isEasyCapture(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  const move = chess
    .moves({ verbose: true })
    .find((m) => m.from + m.to + (m.promotion ?? '') === uci.toLowerCase());
  return Boolean(move?.captured) && netOf(chess, move!, VALUE) > 0;
}
