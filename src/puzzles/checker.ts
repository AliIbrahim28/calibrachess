import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCp } from '../analysis/classify';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import type { AnalysisLine, AnalyzeOptions } from '../engine/types';

export const ALT_MOVE_ANALYSIS_DEPTH = 12;
export const ALT_MOVE_TIMEOUT_MS = 2200;
/** Alternative winning move must be within 0.5 pawns (50 cp) of best AND at least +2.0 pawns (+200 cp) for solver. */
export const ALT_MOVE_MAX_CP_DIFF = 50;
export const ALT_MOVE_MIN_ADVANTAGE_CP = 200;

export type AnalyzeFenFn = (
  fen: string,
  options?: AnalyzeOptions,
) => Promise<AnalysisLine[] | null>;

export interface CheckPuzzleMoveInput {
  /** FEN right before the player's move (after opponent's previous move). */
  fenBeforeMove: string;
  /** Player's attempted move in UCI (e.g. "e2e4", "e7e8q"). */
  attemptUci: string;
  /** Expected next move from the puzzle's stored solution (null when continuing on an alt-winning engine line). */
  expectedSolutionUci: string | null;
  /** Whether the puzzle solution ends in checkmate (so mate requirement applies). */
  puzzleRequiresMate: boolean;
  /** Setting "Accept other winning moves" (default ON). */
  acceptOtherWinningMoves: boolean;
  /** Lazy analysis engine function; if null/omitted or times out, non-solution moves are treated as wrong. */
  analyzeFen?: AnalyzeFenFn | null;
}

export type PuzzleMoveCheckResult =
  | {
      kind: 'correct';
      playedSan: string;
      fenAfter: string;
      isMate: boolean;
    }
  | {
      kind: 'correct-mate';
      playedSan: string;
      fenAfter: string;
      note: string;
    }
  | {
      kind: 'also-winning';
      playedSan: string;
      fenAfter: string;
      mainLineSan: string;
      note: string;
      /** Best opponent reply UCI from engine so puzzle can continue on the alternative winning branch. */
      opponentReplyUci: string | null;
      /** True if the clear win / mate is already settled and the puzzle can finish now. */
      isSettledWin: boolean;
    }
  | {
      kind: 'wrong';
      playedSan: string;
      fenAfter: string;
      reason: 'illegal' | 'not-best' | 'timeout';
    };

export function uciToSanInFen(fen: string, uci: string): string {
  if (!uci || uci.length < 4) return uci;
  try {
    const chess = new Chess(fen);
    const mv = chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion:
        uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined,
    });
    return mv?.san ?? uci;
  } catch {
    return uci;
  }
}

export function doesPuzzleSolutionEndInMate(
  initialFen: string,
  moves: string[],
): boolean {
  try {
    const chess = new Chess(initialFen);
    for (const uci of moves) {
      if (uci.length < 4) return false;
      const mv = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined,
      });
      if (!mv) return false;
    }
    return chess.isCheckmate();
  } catch {
    return false;
  }
}

async function analyzeWithSharedCache(
  fen: string,
  multiPV: number,
  analyzeFen: AnalyzeFenFn,
): Promise<AnalysisLine[] | null> {
  const cached = getCachedFenAnalysis(fen, ALT_MOVE_ANALYSIS_DEPTH, multiPV);
  if (cached && cached.length > 0) return cached;
  try {
    const lines = await analyzeFen(fen, {
      depth: ALT_MOVE_ANALYSIS_DEPTH,
      multiPV,
      timeoutMs: ALT_MOVE_TIMEOUT_MS,
    });
    if (lines && lines.length > 0) {
      setCachedFenAnalysis(fen, ALT_MOVE_ANALYSIS_DEPTH, multiPV, lines);
      return lines;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks a player's move in a puzzle:
 * a) Exact match with stored solution move -> 'correct'
 * b) Any move delivering checkmate -> 'correct-mate'
 * c) Alternative winning move (when setting ON & engine available):
 *    - Keeps forced mate when puzzle requires mate, OR
 *    - Keeps eval within 0.5 pawns of best AND >= +2.0 for player
 *    -> 'also-winning' with note "Also a good move. The puzzle's main line was <move>."
 * d) Otherwise -> 'wrong'
 */
export async function checkPuzzleMove(
  input: CheckPuzzleMoveInput,
): Promise<PuzzleMoveCheckResult> {
  const {
    fenBeforeMove,
    attemptUci,
    expectedSolutionUci,
    puzzleRequiresMate,
    acceptOtherWinningMoves,
    analyzeFen,
  } = input;

  const cleanAttempt = attemptUci.trim().toLowerCase();
  const cleanExpected = expectedSolutionUci?.trim().toLowerCase() ?? null;

  // Validate legality first
  let playedSan = cleanAttempt;
  let fenAfter = fenBeforeMove;
  let isCheckmate = false;
  let playerColor: Color = 'w';

  try {
    const chess = new Chess(fenBeforeMove);
    playerColor = chess.turn();
    const moved = chess.move({
      from: cleanAttempt.slice(0, 2) as Square,
      to: cleanAttempt.slice(2, 4) as Square,
      promotion:
        cleanAttempt.length >= 5
          ? (cleanAttempt[4] as PieceSymbol)
          : undefined,
    });
    if (!moved) {
      return {
        kind: 'wrong',
        playedSan: cleanAttempt,
        fenAfter: fenBeforeMove,
        reason: 'illegal',
      };
    }
    playedSan = moved.san;
    fenAfter = chess.fen();
    isCheckmate = chess.isCheckmate();
  } catch {
    return {
      kind: 'wrong',
      playedSan: cleanAttempt,
      fenAfter: fenBeforeMove,
      reason: 'illegal',
    };
  }

  // a) Exact solution move
  if (cleanExpected && cleanAttempt === cleanExpected) {
    return {
      kind: 'correct',
      playedSan,
      fenAfter,
      isMate: isCheckmate,
    };
  }

  // b) Alternative checkmate (any legal mate is always accepted!)
  if (isCheckmate) {
    return {
      kind: 'correct-mate',
      playedSan,
      fenAfter,
      note: `Checkmate with ${playedSan}!`,
    };
  }

  // c) Check "also winning" via analysis engine if enabled
  if (!acceptOtherWinningMoves || !analyzeFen) {
    return {
      kind: 'wrong',
      playedSan,
      fenAfter,
      reason: 'not-best',
    };
  }

  const linesBefore = await analyzeWithSharedCache(
    fenBeforeMove,
    3,
    analyzeFen,
  );
  if (!linesBefore || linesBefore.length === 0) {
    return {
      kind: 'wrong',
      playedSan,
      fenAfter,
      reason: 'timeout',
    };
  }

  const bestBefore = linesBefore[0];
  const bestCpForPlayer = scoreToCp(bestBefore, false);
  const bestHasForcedMate =
    bestBefore.mate !== null && bestBefore.mate > 0;

  const linesAfter = await analyzeWithSharedCache(fenAfter, 1, analyzeFen);
  if (!linesAfter || linesAfter.length === 0) {
    return {
      kind: 'wrong',
      playedSan,
      fenAfter,
      reason: 'timeout',
    };
  }

  // linesAfter[0] is from opponent's perspective -> invert for player's perspective
  const oppBest = linesAfter[0];
  const afterCpForPlayer = scoreToCp(oppBest, true);
  const afterHasForcedMateForPlayer =
    oppBest.mate !== null && oppBest.mate < 0;

  const requiresMate = puzzleRequiresMate || bestHasForcedMate;

  let isAlsoWinning = false;
  if (requiresMate) {
    isAlsoWinning = afterHasForcedMateForPlayer;
  } else {
    const cpLoss = bestCpForPlayer - afterCpForPlayer;
    isAlsoWinning =
      afterHasForcedMateForPlayer ||
      (cpLoss <= ALT_MOVE_MAX_CP_DIFF &&
        afterCpForPlayer >= ALT_MOVE_MIN_ADVANTAGE_CP);
  }

  if (!isAlsoWinning) {
    return {
      kind: 'wrong',
      playedSan,
      fenAfter,
      reason: 'not-best',
    };
  }

  const mainLineSan = cleanExpected
    ? uciToSanInFen(fenBeforeMove, cleanExpected)
    : uciToSanInFen(fenBeforeMove, bestBefore.move);

  // Determine whether the alternative winning move already finishes a clear material win
  // (when we have no remaining forced mate and opponent has no immediate tactic, or mate is in 1)
  let isSettledWin = false;
  try {
    const afterChess = new Chess(fenAfter);
    if (afterChess.isGameOver()) {
      isSettledWin = true;
    } else if (!requiresMate && afterCpForPlayer >= 300) {
      // Check if we already won decisive material compared to before the move
      const beforeMat = computeSimpleMaterialBalance(fenBeforeMove, playerColor);
      const afterMat = computeSimpleMaterialBalance(fenAfter, playerColor);
      if (afterMat > beforeMat && !oppBest.move) {
        isSettledWin = true;
      }
    }
  } catch {
    // Keep false
  }

  const note = cleanExpected
    ? `Also a good move. The puzzle's main line was ${mainLineSan}.`
    : 'Strong move that keeps the winning advantage.';

  return {
    kind: 'also-winning',
    playedSan,
    fenAfter,
    mainLineSan,
    note,
    opponentReplyUci: oppBest.move || null,
    isSettledWin,
  };
}

const PIECE_VALS: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function computeSimpleMaterialBalance(fen: string, side: Color): number {
  const chess = new Chess(fen);
  let sum = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const v = PIECE_VALS[sq.type] ?? 0;
      sum += sq.color === side ? v : -v;
    }
  }
  return sum;
}
