import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { PIECE_VALUES } from '../chess/pieces';
import { canTakeForGood, isMatingBait, netOf, passTurn, targets } from './exchange';

/** Leaving a piece to be taken while you take a knight or bishop is a trade. */
const MIN_LEFT_BEHIND = 3;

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

  const before = passTurn(fenBefore);

  const isSacrificed = (square: Square): boolean => {
    const bait = isMatingBait(chess, square);
    if (!bait && !canTakeForGood(chess, square, played.captured)) return false;
    // A new queen that gets taken cost a pawn.
    if (square === played.to) return !played.promotion;
    // In check there was no free choice.
    if (!before) return false;
    if (!canTakeForGood(before, square)) return true;

    // The piece was in danger before the move too. Leaving it there is only a
    // choice if it could have moved away, or its attacker been taken, without
    // losing as much elsewhere.
    if (!bait && !canTakeForGood(chess, square, played.captured, MIN_LEFT_BEHIND)) return false;
    const value = PIECE_VALUES[chess.get(square)!.type];
    const attackers = before.attackers(square, before.turn());
    const options = new Chess(fenBefore);
    return options
      .moves({ verbose: true })
      .filter((move) => move.from === square || attackers.includes(move.to))
      .some((move) => {
        options.move(move);
        const lost = targets(options, value).some((t) => canTakeForGood(options, t, move.captured));
        options.undo();
        return !lost;
      });
  };

  // The biggest piece is the one worth talking about.
  const square = targets(chess, PIECE_VALUES.n).find(isSacrificed);
  return square ? chess.get(square)!.type : null;
}

/** True for a capture that simply wins material, such as taking back a piece. */
export function isEasyCapture(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  const [from, to] = [uci.slice(0, 2) as Square, uci.slice(2, 4) as Square];
  return chess.get(to) !== undefined && (netOf(chess, from, to) ?? 0) > 0;
}
