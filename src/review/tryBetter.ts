import { Chess, type Square } from 'chess.js';
import { classifyMove } from '../analysis/classify';
import { isGoodOrBetter, type MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import {
  buildBestMoveAdvice,
  buildWarningExplanation,
} from '../coach/explain';
import type { LessonArrow, LessonHighlight } from '../coach/lessons';
import { detectPrimaryPattern, PIECE_NAMES } from '../coach/patterns';
import type { ExplanationStyle } from '../coach/types';
import type { AnalysisLine } from '../engine/types';

export type TryBetterOutcomeKind =
  | 'better'
  | 'same-mistake'
  | 'worse'
  | 'error';

export interface TryBetterFeedback {
  kind: TryBetterOutcomeKind;
  attemptSan: string;
  attemptUci: string;
  headline: string;
  detail: string;
  engineBestSan: string;
  engineBestUci: string;
  /** True when user found a good move that differs from the #1 engine move */
  hasEngineAlternative: boolean;
  solved: boolean;
}

export interface TryBetterHintView {
  level: 0 | 1 | 2 | 3;
  text: string | null;
  arrows: LessonArrow[];
  highlights: LessonHighlight[];
}

export function judgeTryBetterAttempt(params: {
  record: ClassifiedMoveRecord;
  attemptFrom: Square;
  attemptTo: Square;
  attemptPromotion?: 'q' | 'r' | 'b' | 'n';
  linesBefore: AnalysisLine[];
  linesAfter: AnalysisLine[];
  style: ExplanationStyle;
}): TryBetterFeedback {
  const {
    record,
    attemptFrom,
    attemptTo,
    attemptPromotion,
    linesBefore,
    linesAfter,
    style,
  } = params;

  const chess = new Chess(record.fenBefore);
  let moved: ReturnType<Chess['move']>;
  try {
    moved = chess.move({
      from: attemptFrom,
      to: attemptTo,
      promotion: attemptPromotion,
    });
  } catch {
    return {
      kind: 'error',
      attemptSan: '',
      attemptUci: '',
      headline: 'Illegal move',
      detail: 'Choose a legal move for this position.',
      engineBestSan: record.bestMoveSan,
      engineBestUci: record.bestMoveUci,
      hasEngineAlternative: false,
      solved: false,
    };
  }

  const attemptUci = `${moved.from}${moved.to}${moved.promotion ?? ''}`;
  const attemptSan = moved.san;

  // Same bad move played in the game
  if (attemptUci.toLowerCase() === record.uci.toLowerCase()) {
    return {
      kind: 'same-mistake',
      attemptSan,
      attemptUci,
      headline: `That is the same mistake (${attemptSan}).`,
      detail: 'Try a different move, or press Hint for a nudge.',
      engineBestSan: record.bestMoveSan,
      engineBestUci: record.bestMoveUci,
      hasEngineAlternative: false,
      solved: false,
    };
  }

  const classified = classifyMove({
    ply: record.ply,
    san: attemptSan,
    uci: attemptUci,
    color: record.color,
    fenBefore: record.fenBefore,
    fenAfter: chess.fen(),
    linesBefore,
    linesAfter,
    // The point is to find a good move, so no first-moves discount.
    skipOpeningLeniency: true,
  });

  if (
    classified &&
    isGoodOrBetter(classified.class)
  ) {
    const matchedEngineTop =
      attemptUci.toLowerCase() === record.bestMoveUci.toLowerCase();
    const advice = buildBestMoveAdvice({
      fen: record.fenBefore,
      playerColor: record.color,
      lines: linesBefore,
      threat: null,
      style,
    });
    const detail = matchedEngineTop
      ? advice?.explanation || `${attemptSan} was the engine's top choice here.`
      : `${attemptSan} keeps your position strong and avoids the earlier mistake.`;

    return {
      kind: 'better',
      attemptSan,
      attemptUci,
      headline: `Better. You found a good move (${attemptSan}).`,
      detail,
      engineBestSan: record.bestMoveSan,
      engineBestUci: record.bestMoveUci,
      hasEngineAlternative: !matchedEngineTop && Boolean(record.bestMoveSan),
      solved: true,
    };
  }

  // Worse / still a mistake
  if (classified) {
    const pattern = detectPrimaryPattern({
      fenAfter: classified.fenAfter,
      playerColor: classified.color,
      opponentReplyUci: classified.opponentReplyUci ?? null,
      isMateFlag: classified.flags.allowedMate || classified.flags.missedMate,
      isHungPiece: classified.flags.hungPiece,
    });
    const explanation = buildWarningExplanation({
      record: classified,
      opponentReplySan: null,
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: null,
      pattern,
      style,
    });
    return {
      kind: 'worse',
      attemptSan,
      attemptUci,
      headline: `${attemptSan}: ${explanation.headline}.`,
      detail: `${explanation.body} Try another move or press Hint.`,
      engineBestSan: record.bestMoveSan,
      engineBestUci: record.bestMoveUci,
      hasEngineAlternative: false,
      solved: false,
    };
  }

  return {
    kind: 'worse',
    attemptSan,
    attemptUci,
    headline: `${attemptSan} does not solve the position.`,
    detail: 'Try looking for a safer or more active move.',
    engineBestSan: record.bestMoveSan,
    engineBestUci: record.bestMoveUci,
    hasEngineAlternative: false,
    solved: false,
  };
}

/**
 * Progressive 3-level Hint inside "Try a better move":
 * 1) Which piece to move (highlight source square)
 * 2) Blue arrow from -> to
 * 3) Plain-language reason why the engine's best move works
 */
export function buildTryBetterHint(
  record: ClassifiedMoveRecord,
  level: 0 | 1 | 2 | 3,
  style: ExplanationStyle,
): TryBetterHintView {
  if (level === 0 || record.bestMoveUci.length < 4) {
    return { level: 0, text: null, arrows: [], highlights: [] };
  }

  const from = record.bestMoveUci.slice(0, 2) as Square;
  const to = record.bestMoveUci.slice(2, 4) as Square;
  const chess = new Chess(record.fenBefore);
  const piece = chess.get(from);
  const pieceWord = piece ? PIECE_NAMES[piece.type] : 'piece';

  if (level === 1) {
    return {
      level: 1,
      text: `Hint 1/3: Look at moving your ${pieceWord} on ${from}.`,
      arrows: [],
      highlights: [{ square: from, color: 'blue' }],
    };
  }

  if (level === 2) {
    return {
      level: 2,
      text: `Hint 2/3: Move your ${pieceWord} from ${from} to ${to} (${record.bestMoveSan}).`,
      arrows: [{ from, to, color: 'blue' }],
      highlights: [{ square: from, color: 'blue' }],
    };
  }

  const advice =
    record.topLines.length > 0
      ? buildBestMoveAdvice({
          fen: record.fenBefore,
          playerColor: record.color,
          lines: record.topLines,
          threat: null,
          style,
        })
      : null;

  return {
    level: 3,
    text: `Hint 3/3: ${record.bestMoveSan}. ${advice?.explanation ?? 'keeps your pieces coordinated and safe.'}`,
    arrows: [{ from, to, color: 'blue' }],
    highlights: [
      { square: from, color: 'blue' },
      { square: to, color: 'blue' },
    ],
  };
}
