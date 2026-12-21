import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { AnalysisLine } from '../engine/types';
import { isEasyCapture, sacrificedPiece } from './sacrifice';
import type { MoveClass, MoveFlags, MoveRecord } from './types';

export const MATE_CP = 10000;
const OPENING_LENIENCY_MOVES = 6;
const HUNG_PIECE_MIN_VALUE = 3;
const TACTICAL_CP_THRESHOLD = 150;

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export interface ClassifyMoveInput {
  ply: number;
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  /** MultiPV lines for fenBefore (mover's perspective) */
  linesBefore: AnalysisLine[];
  /** Top line(s) for fenAfter (opponent's perspective; empty if fenAfter is terminal) */
  linesAfter: AnalysisLine[];
  /** Disable opening-book leniency (first 6 moves) for custom-position games. */
  skipOpeningLeniency?: boolean;
}

export function winPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function scoreToCp(
  score: { cp: number | null; mate: number | null },
  negate: boolean = false,
): number {
  let value: number;
  if (score.mate !== null) {
    if (score.mate > 0) {
      value = MATE_CP;
    } else if (score.mate < 0) {
      value = -MATE_CP;
    } else {
      value = 0;
    }
  } else {
    value = score.cp ?? 0;
  }

  return negate ? -value : value;
}

export function uciPvToSan(
  fen: string,
  uciMoves: string[],
  maxMoves: number = 5,
): string[] {
  const chess = new Chess(fen);
  const sanMoves: string[] = [];

  for (const uci of uciMoves.slice(0, maxMoves)) {
    if (uci.length < 4) break;
    try {
      const moved = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion:
          uci.length >= 5
            ? (uci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });
      sanMoves.push(moved.san);
    } catch {
      break;
    }
  }

  return sanMoves;
}

function getPieceValueCapturedByUci(fen: string, uci: string): number {
  if (uci.length < 4) return 0;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion:
        uci.length >= 5 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
    });
    return move.captured ? PIECE_VALUES[move.captured] : 0;
  } catch {
    return 0;
  }
}

function isUciCapture(fen: string, uci: string): boolean {
  return getPieceValueCapturedByUci(fen, uci) > 0;
}

/** Top end of the scale, in win-chance points. */
const GREAT_GAP = 15;
const EXCELLENT_LOSS = 2;
/** A brilliant move leaves you at least level... */
const BRILLIANT_MIN_WIN_PCT = 48;
/** ...in a game another move wasn't already winning for you. */
const ALREADY_WINNING_PCT = 90;
/** Dropping this much (pawns x100) is not "practically as good", even when still winning. */
const EXCELLENT_MAX_CP_LOSS = 150;

/** Win chance of the best move other than the one played, or null when there was none. */
function bestAlternativeWinPct(lines: AnalysisLine[], uci: string): number | null {
  const other = lines.find((line) => line.move.toLowerCase() !== uci.toLowerCase());
  return other ? winPct(scoreToCp(other, false)) : null;
}

export function classifyMove(input: ClassifyMoveInput): MoveRecord | null {
  const { ply, san, uci, color, fenBefore, fenAfter, linesBefore, linesAfter } =
    input;

  const topBefore = linesBefore[0];
  if (!topBefore) {
    return null;
  }

  const chessAfter = new Chess(fenAfter);
  const isCheckmateAfter = chessAfter.isCheckmate();
  const isDrawAfter = chessAfter.isDraw();

  const evalBeforeCp = scoreToCp(topBefore, false);
  const mateBefore = topBefore.mate;

  let evalAfterCp: number;
  let mateAfter: number | null;
  const topAfter = linesAfter[0];

  if (isCheckmateAfter) {
    // The mover just delivered checkmate.
    evalAfterCp = MATE_CP;
    mateAfter = 0;
  } else if (isDrawAfter) {
    evalAfterCp = 0;
    mateAfter = null;
  } else if (topAfter) {
    // Convert from opponent's perspective to mover's perspective.
    evalAfterCp = scoreToCp(topAfter, true);
    mateAfter = topAfter.mate !== null ? -topAfter.mate : null;
  } else {
    return null;
  }

  const bestMoveUci = topBefore.move;
  const bestLineSan = uciPvToSan(fenBefore, topBefore.pv, 5);
  const bestMoveSan = bestLineSan[0] ?? bestMoveUci;

  const isTopMove =
    uci.toLowerCase() === bestMoveUci.toLowerCase() || isCheckmateAfter;

  const winPctBefore = winPct(evalBeforeCp);
  const winPctAfter = winPct(evalAfterCp);
  const winPctLoss = isTopMove
    ? 0
    : Math.max(0, winPctBefore - winPctAfter);
  const cpLoss = isTopMove ? 0 : Math.max(0, evalBeforeCp - evalAfterCp);

  // Flags
  const hadForcedMateBefore = mateBefore !== null && mateBefore > 0;
  const keptForcedMate =
    isCheckmateAfter || (mateAfter !== null && mateAfter > 0);
  const missedMate = !isTopMove && hadForcedMateBefore && !keptForcedMate;

  const opponentAlreadyHadMate = mateBefore !== null && mateBefore < 0;
  const opponentHasMateAfter =
    !isCheckmateAfter &&
    topAfter !== undefined &&
    topAfter.mate !== null &&
    topAfter.mate > 0;
  const allowedMate = opponentHasMateAfter && !opponentAlreadyHadMate;

  const capturedByOpponentValue =
    !isCheckmateAfter && !isDrawAfter && topAfter?.move
      ? getPieceValueCapturedByUci(fenAfter, topAfter.move)
      : 0;
  const hungPiece =
    !isTopMove &&
    capturedByOpponentValue >= HUNG_PIECE_MIN_VALUE &&
    cpLoss >= TACTICAL_CP_THRESHOLD;

  const bestWasCaptureOrMate =
    hadForcedMateBefore || isUciCapture(fenBefore, bestMoveUci);
  const missedOpportunity =
    !isTopMove && bestWasCaptureOrMate && cpLoss >= TACTICAL_CP_THRESHOLD;

  const flags: MoveFlags = {
    hungPiece,
    missedMate,
    allowedMate,
    missedOpportunity,
  };

  let moveClass: MoveClass;
  let sacrificed: PieceSymbol | null = null;

  const alternative = bestAlternativeWinPct(linesBefore, uci);
  const isNearTop = winPctLoss < EXCELLENT_LOSS && !missedMate;
  if (
    isNearTop &&
    !allowedMate &&
    winPctAfter >= BRILLIANT_MIN_WIN_PCT &&
    alternative !== null &&
    alternative < ALREADY_WINNING_PCT
  ) {
    sacrificed = sacrificedPiece(fenBefore, uci);
  }

  // A missed mate is rated like any other move, by the win chance it cost.
  // The flag still puts "there was a mate here" next to it.
  if (allowedMate || winPctLoss >= 20 || (hungPiece && winPctLoss >= 10)) {
    moveClass = 'blunder';
  } else if (sacrificed) {
    moveClass = 'brilliant';
  } else if (isTopMove) {
    // Taking back a piece or giving mate in one is often the only strong move,
    // but nobody needs telling.
    const isOnlyStrongMove =
      alternative !== null &&
      winPctBefore - alternative >= GREAT_GAP &&
      !isCheckmateAfter &&
      !isEasyCapture(fenBefore, uci);
    moveClass = isOnlyStrongMove ? 'great' : 'best';
  } else if (isNearTop && cpLoss < EXCELLENT_MAX_CP_LOSS) {
    moveClass = 'excellent';
  } else if (winPctLoss < 5) {
    moveClass = 'good';
  } else if (winPctLoss < 10) {
    moveClass = 'inaccuracy';
  } else {
    moveClass = 'mistake';
  }

  // Opening leniency: first 6 moves of the player downgrade inaccuracy/mistake to good unless winPctLoss >= 20.
  // Disabled for custom-position games where move 1 is not the opening.
  const playerMoveNumber = Math.ceil(ply / 2);
  if (
    !input.skipOpeningLeniency &&
    playerMoveNumber <= OPENING_LENIENCY_MOVES &&
    (moveClass === 'inaccuracy' || moveClass === 'mistake') &&
    winPctLoss < 20
  ) {
    moveClass = 'good';
  }

  return {
    ply,
    san,
    uci,
    color,
    fenBefore,
    fenAfter,
    evalBeforeCp,
    evalAfterCp,
    bestMoveUci,
    bestMoveSan,
    bestLineSan,
    winPctBefore,
    winPctAfter,
    winPctLoss,
    cpLoss,
    class: moveClass,
    flags,
    topLines: linesBefore.slice(0, 3),
    opponentReplyUci: topAfter?.move ?? null,
    mateBefore,
    mateAfter,
    ...(sacrificed ? { sacrificed } : {}),
  };
}
