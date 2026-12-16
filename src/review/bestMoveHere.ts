import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  getCachedFenAnalysis,
  normalizeFenPositionKey,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { buildBestMoveAdvice, formatEvalNumber } from '../coach/explain';
import type { GhostPieceDescriptor } from '../coach/lessons';
import {
  summarizeSpokenLine,
  truncateLineAtLimitAndTerminal,
} from '../coach/lineExtend';
import type { BestMoveAdvice, ExplanationStyle } from '../coach/types';
import type { AnalysisLine } from '../engine/types';
import { cleanCommentary } from '../voice/cleanCommentary';
import {
  formatCoachSuggestsSentence,
  resolveMovingPieceForGhost,
} from './arrowDescriptors';
import type { BestMoveArrowInput } from './walkthroughState';

export type BestMoveTargetMode = 'current' | 'instead';

export interface BestMovePositionStatus {
  turn: Color;
  isCheckmate: boolean;
  isStalemate: boolean;
  isTerminal: boolean;
  canSuggest: boolean;
}

export interface BestMoveHereResult {
  targetFen: string;
  targetPly: number;
  mode: BestMoveTargetMode;
  sideToMove: Color;
  sideLabel: string;
  replacedMoveSan: string | null;
  advice: BestMoveAdvice;
  evalLabel: string;
  lineSan: string[];
  lineUci: string[];
  lineFens: string[];
  lineSummary: string;
  fullReadText: string;
  spokenText: string;
  from: Square;
  to: Square;
  ghostPiece?: GhostPieceDescriptor;
}

/**
 * Checks whether a position can receive a "Best move here" suggestion.
 * Starting position (ply 0) and finished positions (checkmate, stalemate) show "No move to suggest".
 */
export function inspectPositionForBestMove(
  fen: string,
  ply: number,
  mode: BestMoveTargetMode = 'current',
): BestMovePositionStatus {
  try {
    const chess = new Chess(fen);
    const turn = chess.turn();
    const isCheckmate = chess.isCheckmate();
    const isStalemate = chess.isStalemate();
    const isTerminal = isCheckmate || isStalemate || chess.moves().length === 0;
    const isStartPosition = mode === 'current' && ply <= 0;
    return {
      turn,
      isCheckmate,
      isStalemate,
      isTerminal,
      canSuggest: !isStartPosition && !isTerminal,
    };
  } catch {
    return {
      turn: 'w',
      isCheckmate: false,
      isStalemate: false,
      isTerminal: true,
      canSuggest: false,
    };
  }
}

export function formatBestMoveSideLabel(params: {
  sideToMove: Color;
  playerColor: Color;
  isStudyBothSides: boolean;
  mode: BestMoveTargetMode;
  replacedMoveSan?: string | null;
}): string {
  const { sideToMove, playerColor, isStudyBothSides, mode, replacedMoveSan } =
    params;
  if (mode === 'instead' && replacedMoveSan) {
    return `Best instead of ${replacedMoveSan}`;
  }
  if (!isStudyBothSides && sideToMove === playerColor) {
    return 'Best for you';
  }
  return sideToMove === 'w' ? 'Best for White' : 'Best for Black';
}

/**
 * Looks up cached MultiPV lines for `targetFen` from:
 * 1. Existing game MoveRecords (`record.fenBefore` with stored `topLines`)
 * 2. The shared per-FEN analysis cache (`fenCache`)
 */
export function lookupCachedLinesForFen(
  targetFen: string,
  recordsByPly: Record<number, ClassifiedMoveRecord>,
  minDepth: number,
): AnalysisLine[] | null {
  const targetKey = normalizeFenPositionKey(targetFen);

  // Check game's stored MoveRecords first (avoids re-analyzing already-analyzed positions)
  for (const rec of Object.values(recordsByPly)) {
    if (
      rec.topLines.length > 0 &&
      normalizeFenPositionKey(rec.fenBefore) === targetKey
    ) {
      setCachedFenAnalysis(targetFen, minDepth, rec.topLines.length, rec.topLines);
      return rec.topLines;
    }
  }

  // Fallback to shared in-memory per-FEN cache
  return getCachedFenAnalysis(targetFen, Math.min(minDepth, 12), 1);
}

/**
 * Builds the full BestMoveHereResult from engine MultiPV lines using `explain.ts`
 * and respects `style` (Simple / Detailed) and `movesAhead`.
 */
export function buildBestMoveHereResult(params: {
  targetFen: string;
  targetPly: number;
  mode: BestMoveTargetMode;
  lines: AnalysisLine[];
  style: ExplanationStyle;
  movesAhead: number;
  playerColor: Color;
  isStudyBothSides: boolean;
  replacedMoveSan?: string | null;
  overrideLineUci?: string[];
}): BestMoveHereResult | null {
  const {
    targetFen,
    targetPly,
    mode,
    lines,
    style,
    movesAhead,
    playerColor,
    isStudyBothSides,
    replacedMoveSan = null,
    overrideLineUci,
  } = params;

  if (lines.length === 0) return null;

  let sideToMove: Color = 'w';
  try {
    sideToMove = new Chess(targetFen).turn();
  } catch {
    return null;
  }

  const advice = buildBestMoveAdvice({
    fen: targetFen,
    playerColor: sideToMove,
    lines,
    threat: null,
    style,
    movesAhead,
    overrideLineUci,
  });
  if (!advice) return null;

  const rawPv =
    overrideLineUci && overrideLineUci.length > 0
      ? overrideLineUci
      : advice.lineUci.length > 0
        ? advice.lineUci
        : (lines[0]?.pv ?? []);

  const truncated = truncateLineAtLimitAndTerminal(targetFen, rawPv, movesAhead);
  const spoken = summarizeSpokenLine({
    baseFen: targetFen,
    lineUci: truncated.uci,
    perspectiveColor: sideToMove,
    targetPlies: movesAhead,
    finalEvalCp: advice.evalCp,
    finalMate: advice.mate,
  });

  const sideLabel = formatBestMoveSideLabel({
    sideToMove,
    playerColor,
    isStudyBothSides,
    mode,
    replacedMoveSan,
  });

  const evalLabel = formatEvalNumber(advice.evalCp, advice.mate);
  const lineSummary =
    truncated.terminationNote ?? advice.lineSummary ?? spoken.spokenSummary;
  const spokenText = cleanCommentary(
    formatCoachSuggestsSentence({
      bestSan: advice.moveSan,
      reason: advice.explanation,
      isInstead: mode === 'instead',
    }),
  );
  const promo =
    advice.moveUci.length >= 5
      ? (advice.moveUci[4] as PieceSymbol)
      : undefined;
  const ghostPiece = resolveMovingPieceForGhost(
    targetFen,
    advice.from,
    advice.to,
    promo,
  );

  return {
    targetFen,
    targetPly,
    mode,
    sideToMove,
    sideLabel,
    replacedMoveSan,
    advice,
    evalLabel,
    lineSan: truncated.san,
    lineUci: truncated.uci,
    lineFens: truncated.fens,
    lineSummary,
    fullReadText: cleanCommentary(spoken.fullReadText),
    spokenText,
    from: advice.from,
    to: advice.to,
    ghostPiece,
  };
}

/**
 * Determines whether an existing best-move result should remain visible on a newly navigated ply.
 * - Always clears stale results from a different ply immediately.
 * - When `alwaysShowBestMove` is OFF, navigation ALWAYS clears the best-move overlay.
 */
export function resolveBestMoveArrowForPly(params: {
  result: BestMoveHereResult | null;
  currentPly: number;
  alwaysShowBestMove: boolean;
}): BestMoveArrowInput | null {
  const { result, currentPly } = params;
  if (!result) return null;
  if (result.targetPly !== currentPly) return null;
  return {
    from: result.from,
    to: result.to,
    key: `${result.targetPly}-${result.mode}-${result.from}${result.to}`,
    label: `Coach suggests ${result.advice.moveSan}`,
    ghostPiece: result.ghostPiece,
    ariaLabel: `Coach suggestion: Coach suggests ${result.advice.moveSan}`,
  };
}
