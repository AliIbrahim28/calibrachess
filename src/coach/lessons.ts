import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { GeminiExplanationFields } from '../ai/prompts';
import type { MoveClass } from '../analysis/types';
import {
  buildBestMoveAdvice,
  buildWarningExplanation,
  getPraiseMessage,
} from './explain';
import { PATTERN_LABELS, PIECE_NAMES } from './patterns';
import {
  SPOKEN_LINE_PREVIEW_PLIES,
  summarizeSpokenLine,
  truncateLineAtLimitAndTerminal,
} from './lineExtend';
import {
  clampMovesAhead,
  type BestMoveAdvice,
  type CoachWarning,
  type DetectedThreat,
  type ExplanationStyle,
  type LessonLength,
  type StrategyPlan,
} from './types';

export interface LessonBuildOptions {
  movesAhead?: number;
  lessonLength?: LessonLength;
  extendedLineUci?: string[];
}

export type LessonColor = 'blue' | 'red' | 'green' | 'yellow' | 'orange';

export type LessonArrowOwner =
  | 'played'
  | 'walkthrough'
  | 'bestMove'
  | 'tryBetter'
  | 'linePreview'
  | 'lesson';

export type LessonArrowStyle = 'played' | 'coach' | 'threat';

export interface GhostPieceDescriptor {
  type: PieceSymbol;
  color: Color;
  square: Square;
}

export interface LessonArrow {
  from: Square;
  to: Square;
  color: LessonColor;
  owner?: LessonArrowOwner;
  /** Visual language: 'played' (solid dark ink + light outline), 'coach' (dashed blue + ghost), 'threat' (dashed red). */
  style?: LessonArrowStyle;
  /** Optional chip text rendered near the arrow destination (e.g., "You played e3", "Coach suggests Nxd5"). */
  label?: string;
  /** Optional translucent ghost piece drawn at destination square for coach suggestions. */
  ghostPiece?: GhostPieceDescriptor;
  /** Perpendicular pixel offset used when a played arrow and suggestion arrow share squares. */
  parallelOffsetPx?: number;
  /** Accessible description of the arrow role ("Played in the game" / "Coach suggestion" / "Threat"). */
  ariaLabel?: string;
}

export interface LessonHighlight {
  square: Square;
  color: LessonColor;
  owner?: LessonArrowOwner;
}

export interface LessonStep {
  id: string;
  text: string;
  arrows: LessonArrow[];
  highlights: LessonHighlight[];
  bubbleSquare: Square;
  bubbleColor: LessonColor;
  /** Optional temporary board position for line preview steps */
  previewFen?: string;
  /** Optional silent reading duration override (ms) */
  duration?: number;
}

export const LESSON_COLOR_HEX: Record<LessonColor, string> = {
  blue: '#4aa3ff',
  green: '#5cc46a',
  yellow: '#f2c94c',
  orange: '#f2994a',
  red: '#eb5757',
};

function classToLessonColor(moveClass: MoveClass): LessonColor {
  if (moveClass === 'blunder') return 'red';
  if (moveClass === 'mistake') return 'orange';
  if (moveClass === 'inaccuracy') return 'yellow';
  if (moveClass === 'good') return 'green';
  return 'blue';
}

function buildLinePreviewSteps(
  baseFen: string,
  lineUci: string[],
  lineSummary: string,
  maxPlies: number,
  idPrefix: string,
  perspectiveColor: Color = 'w',
  finalEvalCp?: number | null,
  finalMate?: number | null,
): LessonStep[] {
  const truncated = truncateLineAtLimitAndTerminal(baseFen, lineUci, maxPlies);
  const steps: LessonStep[] = [];
  const totalPlies = truncated.uci.length;
  if (totalPlies === 0) return steps;

  const isLongLine = totalPlies > SPOKEN_LINE_PREVIEW_PLIES;
  const spokenLimit = Math.min(totalPlies, SPOKEN_LINE_PREVIEW_PLIES);
  const summaryInfo = summarizeSpokenLine({
    baseFen,
    lineUci: truncated.uci,
    perspectiveColor,
    targetPlies: totalPlies,
    finalEvalCp,
    finalMate,
  });

  for (let i = 0; i < spokenLimit; i += 1) {
    const uci = truncated.uci[i];
    const san = truncated.san[i];
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const isFirst = i === 0;
    const isLastOfAll = i === totalPlies - 1;
    const endNote = truncated.terminationNote ?? lineSummary;

    const text =
      isFirst && isLastOfAll
        ? `After ${san}, ${endNote}`
        : isFirst
          ? `After that, the game could continue ${san}.`
          : isLastOfAll
            ? `Then ${san}. ${endNote}`
            : `Then ${san}.`;

    steps.push({
      id: `${idPrefix}-pv-${i}`,
      text,
      arrows: [{ from, to, color: 'green' }],
      highlights: [{ square: to, color: 'green' }],
      bubbleSquare: to,
      bubbleColor: 'green',
      previewFen: truncated.fens[i + 1],
    });
  }

  // For long lines (> 4 plies), summarize the remaining continuation instead of reading all moves aloud
  if (isLongLine) {
    const lastUci = truncated.uci[totalPlies - 1];
    const lastFrom = lastUci.slice(0, 2) as Square;
    const lastTo = lastUci.slice(2, 4) as Square;
    steps.push({
      id: `${idPrefix}-pv-summary`,
      text: summaryInfo.spokenSummary,
      arrows: [{ from: lastFrom, to: lastTo, color: 'green' }],
      highlights: [{ square: lastTo, color: 'green' }],
      bubbleSquare: lastTo,
      bubbleColor: 'green',
      previewFen: truncated.finalFen,
    });
  }

  return steps;
}

/**
 * A) Lesson sequence after a mistake, blunder, or inaccuracy warning.
 */
export function buildWarningLesson(
  warning: CoachWarning,
  style: ExplanationStyle,
  gemini?: GeminiExplanationFields | null,
  options?: LessonBuildOptions,
): LessonStep[] {
  const {
    moveRecord,
    bestMoveFrom,
    bestMoveTo,
    opponentReplySan,
    opponentReplyTargetPiece,
    opponentReplyTargetSquare,
    pattern,
  } = warning;

  const lessonLength: LessonLength = options?.lessonLength ?? 'normal';
  const movesAhead =
    options?.movesAhead !== undefined
      ? clampMovesAhead(options.movesAhead)
      : style === 'detailed'
        ? 4
        : 3;

  const explanation = buildWarningExplanation({
    record: moveRecord,
    opponentReplySan,
    opponentReplyTargetPiece,
    opponentReplyTargetSquare,
    pattern,
    style,
  });

  const geminiWhatWentWrong = gemini?.whatWentWrong?.trim() || '';
  const geminiWhyBetter = gemini?.whyBestMoveIsBetter?.trim() || '';
  const geminiLineLeads = gemini?.whereTheLineLeads?.trim() || '';
  const geminiNextTime = gemini?.lookForNextTime?.trim() || '';

  const playedTo = moveRecord.uci.slice(2, 4) as Square;
  const classColor = classToLessonColor(moveRecord.class);
  const steps: LessonStep[] = [];

  const bestAdvice =
    moveRecord.topLines.length > 0
      ? buildBestMoveAdvice({
          fen: moveRecord.fenBefore,
          playerColor: moveRecord.color,
          lines: moveRecord.topLines,
          threat: null,
          style,
          movesAhead,
          overrideLineUci: options?.extendedLineUci,
        })
      : null;

  // Short lesson: concise 2-step sequence (what went wrong + better move)
  if (lessonLength === 'short') {
    const hasReply =
      Boolean(moveRecord.opponentReplyUci) &&
      moveRecord.opponentReplyUci!.length >= 4 &&
      Boolean(opponentReplySan);
    const replyFrom = hasReply
      ? (moveRecord.opponentReplyUci!.slice(0, 2) as Square)
      : null;
    const replyTo = hasReply
      ? (moveRecord.opponentReplyUci!.slice(2, 4) as Square)
      : null;
    const targetSq = opponentReplyTargetSquare ?? replyTo ?? playedTo;

    const wrongText =
      geminiWhatWentWrong ||
      (hasReply
        ? `You played ${moveRecord.san}, which allows ${opponentReplySan}.`
        : `You played ${moveRecord.san}. ${explanation.headline}.`);

    steps.push({
      id: `warn-${moveRecord.ply}-short-wrong`,
      text: wrongText,
      arrows:
        replyFrom && replyTo
          ? [{ from: replyFrom, to: replyTo, color: 'red' }]
          : [],
      highlights: [{ square: targetSq, color: hasReply ? 'red' : classColor }],
      bubbleSquare: targetSq,
      bubbleColor: hasReply ? 'red' : classColor,
    });

    if (bestMoveFrom && bestMoveTo) {
      steps.push({
        id: `warn-${moveRecord.ply}-short-best`,
        text: `A better move was ${moveRecord.bestMoveSan}.`,
        arrows: [{ from: bestMoveFrom, to: bestMoveTo, color: 'blue' }],
        highlights: [{ square: bestMoveFrom, color: 'blue' }],
        bubbleSquare: bestMoveTo,
        bubbleColor: 'blue',
        previewFen: moveRecord.fenBefore,
      });
    }

    return steps;
  }

  // Step 1: Highlight the played move square
  steps.push({
    id: `warn-${moveRecord.ply}-played`,
    text: `You played ${moveRecord.san}. ${explanation.headline}.`,
    arrows: [],
    highlights: [{ square: playedTo, color: classColor }],
    bubbleSquare: playedTo,
    bubbleColor: classColor,
  });

  // Step 2: Red arrow for opponent's refutation / capture
  if (
    moveRecord.opponentReplyUci &&
    moveRecord.opponentReplyUci.length >= 4 &&
    opponentReplySan
  ) {
    const replyFrom = moveRecord.opponentReplyUci.slice(0, 2) as Square;
    const replyTo = moveRecord.opponentReplyUci.slice(2, 4) as Square;
    const targetSq = opponentReplyTargetSquare ?? replyTo;

    let step2Text: string;
    if (geminiWhatWentWrong) {
      step2Text = geminiWhatWentWrong;
    } else if (moveRecord.flags.hungPiece && opponentReplyTargetPiece) {
      step2Text = `Now your opponent can play ${opponentReplySan}, which wins your ${PIECE_NAMES[opponentReplyTargetPiece]}.`;
    } else if (moveRecord.flags.allowedMate) {
      step2Text = `Now your opponent can play ${opponentReplySan}. ${explanation.body}`;
    } else {
      step2Text = `Now your opponent can answer with ${opponentReplySan}. ${explanation.body}`;
    }

    steps.push({
      id: `warn-${moveRecord.ply}-refutation`,
      text: step2Text,
      arrows: [{ from: replyFrom, to: replyTo, color: 'red' }],
      highlights: [{ square: targetSq, color: 'red' }],
      bubbleSquare: targetSq,
      bubbleColor: 'red',
    });
  } else {
    steps.push({
      id: `warn-${moveRecord.ply}-why`,
      text: geminiWhatWentWrong || explanation.body,
      arrows: [],
      highlights: [{ square: playedTo, color: classColor }],
      bubbleSquare: playedTo,
      bubbleColor: classColor,
    });
  }

  // Step 3: Blue arrow for engine's best move (on fenBefore so the player sees the right move cleanly)
  if (bestMoveFrom && bestMoveTo) {
    const whyBest =
      geminiWhyBetter ||
      bestAdvice?.explanation ||
      `${moveRecord.bestMoveSan} keeps your pieces better coordinated.`;

    steps.push({
      id: `warn-${moveRecord.ply}-best`,
      text: geminiWhyBetter
        ? geminiWhyBetter
        : `A better move was ${moveRecord.bestMoveSan}. ${whyBest}`,
      arrows: [{ from: bestMoveFrom, to: bestMoveTo, color: 'blue' }],
      highlights: [{ square: bestMoveFrom, color: 'blue' }],
      bubbleSquare: bestMoveTo,
      bubbleColor: 'blue',
      previewFen: moveRecord.fenBefore,
    });

    // Step 4: Preview of the best line on temporary board
    const pvUci =
      options?.extendedLineUci && options.extendedLineUci.length > 0
        ? options.extendedLineUci
        : (bestAdvice?.lineUci ?? moveRecord.topLines[0]?.pv ?? []);
    if (pvUci.length >= 2 && movesAhead >= 2) {
      const previewSteps = buildLinePreviewSteps(
        moveRecord.fenBefore,
        pvUci,
        geminiLineLeads ||
          bestAdvice?.lineSummary ||
          `This line keeps your position solid after ${moveRecord.bestMoveSan}.`,
        movesAhead,
        `warn-${moveRecord.ply}`,
        moveRecord.color,
        moveRecord.evalBeforeCp,
        moveRecord.mateBefore,
      );
      steps.push(...previewSteps);
    }
  }

  // Step 5 (Full lesson): 2nd and 3rd engine alternatives
  if (lessonLength === 'full' && bestAdvice && bestAdvice.alternatives.length > 0) {
    const altText = bestAdvice.alternatives.map((a) => a.moveSan).join(' and ');
    steps.push({
      id: `warn-${moveRecord.ply}-alts`,
      text: `Other strong options in that position were ${altText}.`,
      arrows:
        bestMoveFrom && bestMoveTo
          ? [{ from: bestMoveFrom, to: bestMoveTo, color: 'blue' }]
          : [],
      highlights: [{ square: bestMoveTo ?? playedTo, color: 'blue' }],
      bubbleSquare: bestMoveTo ?? playedTo,
      bubbleColor: 'blue',
      previewFen: moveRecord.fenBefore,
    });
  }

  // Step 6: Detailed style OR Full lesson pattern / takeaway
  if (style === 'detailed' || lessonLength === 'full') {
    const patternText = geminiNextTime
      ? geminiNextTime
      : pattern
        ? `Next time, look out for ${PATTERN_LABELS[pattern].toLowerCase()} before you move. ${explanation.nextTimeTip ?? ''}`
        : `Next time, ${explanation.nextTimeTip ?? 'double-check your opponent’s sharpest reply before moving.'}`;

    steps.push({
      id: `warn-${moveRecord.ply}-takeaway`,
      text: patternText.trim(),
      arrows: [],
      highlights: [{ square: playedTo, color: classColor }],
      bubbleSquare: playedTo,
      bubbleColor: classColor,
    });
  }

  return steps;
}

/**
 * B) Lesson sequence when "Show best move" is triggered before the player's move.
 */
export function buildBestMoveLesson(
  fen: string,
  advice: BestMoveAdvice,
  style: ExplanationStyle,
  gemini?: GeminiExplanationFields | null,
  options?: LessonBuildOptions,
): LessonStep[] {
  const lessonLength: LessonLength = options?.lessonLength ?? 'normal';
  const movesAhead =
    options?.movesAhead !== undefined
      ? clampMovesAhead(options.movesAhead)
      : style === 'detailed'
        ? 4
        : 2;

  const whyText = gemini?.whyBestMoveIsBetter?.trim() || advice.explanation;
  const lineSummary = gemini?.whereTheLineLeads?.trim() || advice.lineSummary;

  const steps: LessonStep[] = [
    {
      id: `best-${advice.moveUci}-intro`,
      text: `The best move here is ${advice.moveSan}.`,
      arrows: [{ from: advice.from, to: advice.to, color: 'blue' }],
      highlights: [{ square: advice.from, color: 'blue' }],
      bubbleSquare: advice.to,
      bubbleColor: 'blue',
    },
    {
      id: `best-${advice.moveUci}-why`,
      text: whyText,
      arrows: [{ from: advice.from, to: advice.to, color: 'blue' }],
      highlights: [{ square: advice.to, color: 'blue' }],
      bubbleSquare: advice.to,
      bubbleColor: 'blue',
    },
  ];

  if (lessonLength === 'short') {
    return steps;
  }

  // Step 3: Line preview
  const sourcePv =
    options?.extendedLineUci && options.extendedLineUci.length > 0
      ? options.extendedLineUci
      : advice.lineUci;
  if (sourcePv.length >= 2 && movesAhead >= 2) {
    const turnInFen: Color = fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
    const previewSteps = buildLinePreviewSteps(
      fen,
      sourcePv,
      lineSummary,
      movesAhead,
      `best-${advice.moveUci}`,
      turnInFen,
      advice.evalCp,
      advice.mate,
    );
    steps.push(...previewSteps);
  }

  // Step 4: Other good options (Detailed style or Full lesson)
  if (
    (style === 'detailed' || lessonLength === 'full') &&
    advice.alternatives.length > 0
  ) {
    const altText = advice.alternatives
      .map((a) => a.moveSan)
      .join(' and ');
    steps.push({
      id: `best-${advice.moveUci}-alts`,
      text: `Other good options: ${altText}.`,
      arrows: [{ from: advice.from, to: advice.to, color: 'blue' }],
      highlights: [{ square: advice.to, color: 'blue' }],
      bubbleSquare: advice.to,
      bubbleColor: 'blue',
    });
  }

  return steps;
}

/**
 * C) Lesson sequence for an opponent threat.
 */
export function buildThreatLesson(
  threat: DetectedThreat,
  gemini?: GeminiExplanationFields | null,
): LessonStep[] {
  if (!threat.hasThreat || !threat.from || !threat.to) {
    return [];
  }

  const targetSq = threat.targetSquare ?? threat.to;
  const cleaned = threat.summary.replace(/^Threat:\s*/i, '');
  const geminiThreatText = gemini?.whatWentWrong?.trim() || '';

  return [
    {
      id: `threat-${threat.moveUci ?? threat.to}`,
      text: geminiThreatText || `Careful: ${cleaned}.`,
      arrows: [{ from: threat.from, to: threat.to, color: 'red' }],
      highlights: [{ square: targetSq, color: 'red' }],
      bubbleSquare: targetSq,
      bubbleColor: 'red',
    },
  ];
}

/**
 * D) Short praise lesson for Great / Best / Good moves (Auto-speak: Everything).
 */
export function buildPraiseLesson(
  san: string,
  toSquare: Square,
  moveClass: MoveClass,
  gemini?: GeminiExplanationFields | null,
): LessonStep[] {
  const praise = getPraiseMessage(moveClass);
  const color: LessonColor =
    moveClass === 'good' ? 'green' : 'blue';
  const geminiPraise = gemini?.whyBestMoveIsBetter?.trim() || '';

  return [
    {
      id: `praise-${san}-${toSquare}`,
      text: geminiPraise || `${praise} ${san} is a strong move.`,
      arrows: [],
      highlights: [{ square: toSquare, color: 'green' }],
      bubbleSquare: toSquare,
      bubbleColor: color,
    },
  ];
}

function findSquaresForStrategyTip(
  fen: string,
  playerColor: Color,
  tipText: string,
): Square[] {
  const chess = new Chess(fen);

  // 1. Explicit square mentioned in the tip (e.g. "on e5", "on c4")
  const explicitMatch = /\bon\s+([a-h][1-8])\b/i.exec(tipText);
  if (explicitMatch) {
    return [explicitMatch[1].toLowerCase() as Square];
  }

  const lower = tipText.toLowerCase();

  // 2. Undeveloped knights/bishops
  if (lower.includes('knight') || lower.includes('bishop')) {
    const startSquares: Square[] =
      playerColor === 'w'
        ? ['b1', 'c1', 'f1', 'g1']
        : ['b8', 'c8', 'f8', 'g8'];
    const matching = startSquares.filter((sq) => {
      const p = chess.get(sq);
      return p?.color === playerColor && (p.type === 'n' || p.type === 'b');
    });
    if (matching.length > 0) return matching;

    const allMinors = [
      ...chess.findPiece({ type: 'n', color: playerColor }),
      ...chess.findPiece({ type: 'b', color: playerColor }),
    ];
    if (allMinors.length > 0) return allMinors.slice(0, 2);
  }

  // 3. Castling / King safety / Activate king
  if (lower.includes('castle') || lower.includes('king')) {
    const kingSq = chess.findPiece({ type: 'k', color: playerColor });
    if (kingSq.length > 0) return kingSq;
  }

  // 4. Center pawns
  if (lower.includes('center')) {
    return ['d4', 'e4', 'd5', 'e5'];
  }

  // 5. Rook / open file
  if (lower.includes('rook')) {
    const rooks = chess.findPiece({ type: 'r', color: playerColor });
    if (rooks.length > 0) return rooks;
  }

  // 6. Queen
  if (lower.includes('queen')) {
    const queens = chess.findPiece({ type: 'q', color: playerColor });
    if (queens.length > 0) return queens;
  }

  // Fallback: anchor on player's king
  const fallbackKing = chess.findPiece({ type: 'k', color: playerColor })[0];
  return [fallbackKing ?? (playerColor === 'w' ? 'e1' : 'e8')];
}

/**
 * E) Strategy plan walkthrough triggered by "Explain the plan".
 */
export function buildStrategyLesson(
  fen: string,
  playerColor: Color,
  plan: StrategyPlan,
  style: ExplanationStyle,
  geminiStrategyTip?: string | null,
): LessonStep[] {
  const evalTip =
    geminiStrategyTip && geminiStrategyTip.trim()
      ? { ...plan.evalTip, text: geminiStrategyTip.trim() }
      : plan.evalTip;
  const allTips =
    style === 'detailed'
      ? [...plan.tips, evalTip]
      : [...plan.tips.slice(0, 2), evalTip];

  return allTips.map((tip, index) => {
    const squares = findSquaresForStrategyTip(fen, playerColor, tip.text);
    const anchor = squares[0] ?? (playerColor === 'w' ? 'e1' : 'e8');
    return {
      id: `strategy-${plan.phase}-${index}`,
      text: tip.text,
      arrows: [],
      highlights: squares.map((sq) => ({ square: sq, color: 'green' })),
      bubbleSquare: anchor,
      bubbleColor: 'green',
    };
  });
}
