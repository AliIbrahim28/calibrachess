import { Chess, type Color, type Square } from 'chess.js';
import { sharedGeminiCache } from '../ai/cache';
import { sharedGeminiClient } from '../ai/gemini';
import type {
  GeminiExplanationFields,
  ValidationContext,
} from '../ai/prompts';
import { validateMoveExplanationResponse } from '../ai/validate';
import { scoreToCp, uciPvToSan, winPct } from '../analysis/classify';
import {
  MOVE_MARK_META,
  type MoveClass,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import {
  buildBestMoveAdvice,
  buildWarningExplanation,
  formatEvalNumber,
} from '../coach/explain';
import type { LessonArrow, LessonColor, LessonStep } from '../coach/lessons';
import {
  detectPrimaryPattern,
  PATTERN_LABELS,
  PIECE_NAMES,
} from '../coach/patterns';
import {
  SPOKEN_LINE_PREVIEW_PLIES,
  summarizeSpokenLine,
  truncateLineAtLimitAndTerminal,
} from '../coach/lineExtend';
import { isDeveloping } from '../coach/moveFacts';
import { detectGamePhase } from '../coach/strategy';
import {
  clampMovesAhead,
  type ExplanationStyle,
  type LessonLength,
} from '../coach/types';
import type { MoveRecord as GameMove } from '../game/types';
import { cleanCommentary } from '../voice/cleanCommentary';
import {
  resolveCommentaryActorName,
  shouldMentionMoverName,
  type SayNamesMode,
} from './names';
import type { PunishResult } from './punish';

export type CommentaryMode = 'every-move' | 'key-moments' | 'silent';

export const WATCH_COMMENTARY_SETTINGS_KEY = 'chess-coach-watch-commentary-v1';

export interface WatchCommentarySettings {
  mode: CommentaryMode;
  waitForCoach: boolean;
  sayNamesMode: SayNamesMode;
}

export const DEFAULT_WATCH_COMMENTARY_SETTINGS: WatchCommentarySettings = {
  mode: 'key-moments',
  waitForCoach: true,
  sayNamesMode: 'name',
};

export function loadWatchCommentarySettings(): WatchCommentarySettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_WATCH_COMMENTARY_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(WATCH_COMMENTARY_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_WATCH_COMMENTARY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<WatchCommentarySettings>;
    const mode: CommentaryMode =
      parsed.mode === 'every-move' || parsed.mode === 'silent'
        ? parsed.mode
        : 'key-moments';
    const sayNamesMode: SayNamesMode =
      parsed.sayNamesMode === 'color' || parsed.sayNamesMode === 'never'
        ? parsed.sayNamesMode
        : 'name';
    return {
      mode,
      waitForCoach:
        typeof parsed.waitForCoach === 'boolean'
          ? parsed.waitForCoach
          : mode !== 'silent',
      sayNamesMode,
    };
  } catch {
    return { ...DEFAULT_WATCH_COMMENTARY_SETTINGS };
  }
}

export function saveWatchCommentarySettings(
  settings: WatchCommentarySettings,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      WATCH_COMMENTARY_SETTINGS_KEY,
      JSON.stringify(settings),
    );
  } catch {
    // Ignore storage errors
  }
}

export type KeyMomentReason =
  | 'only-move'
  | 'sacrifice'
  | 'error'
  | 'missed-opportunity'
  | 'major-capture'
  | 'mating-check'
  | 'big-swing'
  | 'left-opening'
  | 'entered-endgame'
  | 'draw-progress';

export interface KeyMomentDetection {
  isKeyMoment: boolean;
  isCritical: boolean;
  reasons: KeyMomentReason[];
}

export interface DetectKeyMomentInput {
  move: GameMove;
  record: ClassifiedMoveRecord;
  drawCounterJustStarted?: boolean;
}

/**
 * Detects whether a move in a Watch match is a Key Moment according to all
 * Part B rules.
 */
export function detectKeyMoment(
  input: DetectKeyMomentInput,
): KeyMomentDetection {
  const { move, record, drawCounterJustStarted = false } = input;
  const reasons: KeyMomentReason[] = [];

  // 1. Great or Best finds that are only-moves
  if (record.class === 'brilliant') {
    reasons.push('sacrifice');
  } else if (record.class === 'great' || record.class === 'best') {
    const first = record.topLines[0];
    const second = record.topLines[1];
    if (first && second) {
      const gap = winPct(scoreToCp(first, false)) - winPct(scoreToCp(second, false));
      if (gap >= 15 || record.class === 'great') {
        reasons.push('only-move');
      }
    } else if (record.class === 'great') {
      reasons.push('only-move');
    }
  }

  // 2. Any Inaccuracy, Mistake or Blunder
  if (
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder'
  ) {
    reasons.push('error');
  }

  // 3. Missed opportunities
  if (record.flags.missedOpportunity) {
    reasons.push('missed-opportunity');
  }

  // 4. Captures of a queen or rook
  if (move.captured === 'q' || move.captured === 'r') {
    reasons.push('major-capture');
  }

  // 5. Checks that lead to mate
  const isCheckOrMate = move.san.includes('+') || move.san.includes('#');
  if (isCheckOrMate && record.mateAfter !== null && record.mateAfter > 0) {
    reasons.push('mating-check');
  }

  // 6. Swing of 15 win% or more
  const winSwing = Math.max(
    record.winPctLoss,
    Math.abs(record.winPctAfter - record.winPctBefore),
  );
  if (winSwing >= 15) {
    reasons.push('big-swing');
  }

  // 7 & 8. Phase transitions (leaving opening, entering endgame)
  const phaseBefore = detectGamePhase(record.fenBefore);
  const phaseAfter = detectGamePhase(record.fenAfter);
  if (phaseBefore === 'opening' && phaseAfter !== 'opening') {
    reasons.push('left-opening');
  }
  if (phaseBefore !== 'endgame' && phaseAfter === 'endgame') {
    reasons.push('entered-endgame');
  }

  // 9. Draw counter starting to build
  if (drawCounterJustStarted) {
    reasons.push('draw-progress');
  }

  const isCritical =
    record.class === 'blunder' ||
    record.class === 'mistake' ||
    reasons.includes('mating-check') ||
    reasons.includes('big-swing') ||
    reasons.includes('major-capture') ||
    reasons.includes('draw-progress');

  return {
    isKeyMoment: reasons.length > 0,
    isCritical,
    reasons,
  };
}

function classToLessonColor(moveClass: MoveClass): LessonColor {
  if (moveClass === 'blunder') return 'red';
  if (moveClass === 'mistake') return 'orange';
  if (moveClass === 'inaccuracy') return 'yellow';
  if (moveClass === 'good') return 'green';
  return 'blue';
}

function isPassedPawnMove(fenAfter: string, toSquare: Square, color: 'w' | 'b'): boolean {
  try {
    const chess = new Chess(fenAfter);
    const piece = chess.get(toSquare);
    if (!piece || piece.type !== 'p' || piece.color !== color) return false;
    const file = toSquare.charCodeAt(0) - 97;
    const rank = Number(toSquare[1]) - 1;
    const enemyColor = color === 'w' ? 'b' : 'w';

    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== enemyColor || cell.type !== 'p') continue;
        const ef = cell.square.charCodeAt(0) - 97;
        const er = Number(cell.square[1]) - 1;
        if (Math.abs(ef - file) <= 1) {
          if (color === 'w' && er > rank) return false;
          if (color === 'b' && er < rank) return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

function describeWhatMoveDoes(
  move: GameMove,
  record: ClassifiedMoveRecord,
  isError: boolean,
): string {
  if (move.san.includes('#')) return 'delivers checkmate';
  if (move.san === 'O-O' || move.san === 'O-O-O') {
    return 'castles to keep the king safe';
  }
  if (move.promotion) {
    return `promotes a pawn to a ${PIECE_NAMES[move.promotion]}`;
  }
  if (move.captured) {
    const capturedName = PIECE_NAMES[move.captured];
    return move.san.includes('+')
      ? `captures a ${capturedName} with check`
      : `captures a ${capturedName}`;
  }
  if (move.san.includes('+')) {
    return record.mateAfter !== null && record.mateAfter > 0
      ? `gives check and forces mate in ${record.mateAfter}`
      : 'gives check';
  }
  if (move.piece === 'p' && isPassedPawnMove(record.fenAfter, move.to, move.color)) {
    return 'pushes a passed pawn';
  }
  if (isDeveloping(move)) return `develops the ${PIECE_NAMES[move.piece]}`;
  if (move.piece === 'p' && ['d4', 'e4', 'd5', 'e5', 'c4', 'c5'].includes(move.to)) {
    return 'claims central space';
  }
  // Kind words like these don't fit a mistake.
  if (move.piece === 'r' && !isError) return 'activates the rook';
  if (move.piece === 'q' && !isError) return 'repositions the queen to add pressure';
  return `moves the ${PIECE_NAMES[move.piece]} to ${move.to}`;
}

/** The coach's reasons talk to the player. In Watch nobody is "you". */
function aboutThePlayer(reason: string): string {
  return reason.replace(/\byour\b/g, 'the').replace(/\bYour\b/g, 'The');
}

/** Reasons that add something to "develops the knight" or "captures a pawn". */
const TELLING_REASON = /^(wins |places |is )/;

export interface WatchCommentaryItem {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  botName: string;
  moveClass: MoveClass;
  text: string;
  isGemini: boolean;
  isKeyMoment: boolean;
  isCritical: boolean;
  reasons: KeyMomentReason[];
  bubbleSquare: Square;
  bubbleColor: LessonColor;
  arrows: LessonArrow[];
  lessonStep: LessonStep;
}

export interface BuildWatchCommentaryInput {
  move: GameMove;
  record: ClassifiedMoveRecord;
  /** Short bot name (e.g. "Ada" or "White"). Never includes ratings or "Stockfish". */
  botName: string;
  style: ExplanationStyle;
  sayNamesMode?: SayNamesMode;
  previousCommentedSide?: Color | null;
  botRatings?: readonly number[];
  punishResult?: PunishResult | null;
  drawCounterJustStarted?: boolean;
}

function getOpponentReplySan(record: ClassifiedMoveRecord): string | null {
  if (!record.opponentReplyUci || record.opponentReplyUci.length < 4) {
    return null;
  }
  return uciPvToSan(record.fenAfter, [record.opponentReplyUci], 1)[0] ?? null;
}

/**
 * Generates rule-based commentary for a Watch move using the existing
 * src/coach/explain.ts and patterns.ts helpers.
 * - Uses ONLY short names (never "Stockfish" or ratings), at most once per commentary.
 * - Prefers action-first phrasing instead of repeating a bot's name on every sentence.
 * - Omits the name when two commentaries in a row are about the same bot.
 * - Passes every output string through cleanCommentary().
 */
export function buildWatchMoveCommentary(
  input: BuildWatchCommentaryInput,
): WatchCommentaryItem {
  const {
    move,
    record,
    botName,
    style,
    sayNamesMode = 'name',
    previousCommentedSide = null,
    botRatings = [],
    punishResult = null,
    drawCounterJustStarted = false,
  } = input;

  const keyInfo = detectKeyMoment({
    move,
    record,
    drawCounterJustStarted,
  });

  const actorName = resolveCommentaryActorName({
    side: move.color,
    customName: botName,
    mode: sayNamesMode,
  });
  const meta = MOVE_MARK_META[record.class];
  const opponentReplySan = getOpponentReplySan(record);
  const isError =
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder';
  const whatItDoes = describeWhatMoveDoes(move, record, isError);

  const includeName =
    actorName !== null &&
    shouldMentionMoverName({
      side: move.color,
      mode: sayNamesMode,
      previousCommentedSide,
      isError,
      hasPunish: Boolean(punishResult),
    });

  const bestUci = record.bestMoveUci;
  const bestFrom = bestUci.length >= 4 ? (bestUci.slice(0, 2) as Square) : null;
  const bestTo = bestUci.length >= 4 ? (bestUci.slice(2, 4) as Square) : null;
  const replyUci = record.opponentReplyUci;
  const replyFrom =
    replyUci && replyUci.length >= 4 ? (replyUci.slice(0, 2) as Square) : null;
  const replyTo =
    replyUci && replyUci.length >= 4 ? (replyUci.slice(2, 4) as Square) : null;

  const arrows: LessonArrow[] = [];
  if (isError && bestFrom && bestTo && bestUci !== record.uci) {
    arrows.push({ from: bestFrom, to: bestTo, color: 'blue' });
  }
  if (isError && replyFrom && replyTo) {
    arrows.push({ from: replyFrom, to: replyTo, color: 'red' });
  }

  const bestAdvice =
    record.topLines.length > 0
      ? buildBestMoveAdvice({
          fen: record.fenBefore,
          playerColor: record.color,
          lines: record.topLines,
          threat: null,
          style,
        })
      : null;

  const pattern = isError
    ? detectPrimaryPattern(record)
    : null;

  const sentences: string[] = [];

  if (drawCounterJustStarted) {
    sentences.push(
      'The position is level and neither side can make progress.',
    );
  } else if (punishResult && style === 'simple') {
    sentences.push(punishResult.sentence);
  } else if (isError) {
    const betterSan = record.bestMoveSan;
    const article = record.class === 'inaccuracy' ? 'an' : 'a';
    if (style === 'simple') {
      const betterSuffix =
        betterSan && betterSan !== move.san ? `; ${betterSan} was better` : '';
      if (includeName && actorName) {
        sentences.push(
          `${actorName} plays ${move.san}, ${article} ${meta.label.toLowerCase()} that ${whatItDoes}${betterSuffix}.`,
        );
      } else {
        sentences.push(
          `${move.san} is ${article} ${meta.label.toLowerCase()} that ${whatItDoes}${betterSuffix}.`,
        );
      }
    } else {
      if (includeName && actorName) {
        sentences.push(
          `${actorName} plays ${move.san}, ${article} ${meta.label.toLowerCase()} (${formatEvalNumber(record.evalBeforeCp, record.mateBefore)} to ${formatEvalNumber(record.evalAfterCp, record.mateAfter)}).`,
        );
      } else {
        sentences.push(
          `${move.san} is ${article} ${meta.label.toLowerCase()} (${formatEvalNumber(record.evalBeforeCp, record.mateBefore)} to ${formatEvalNumber(record.evalAfterCp, record.mateAfter)}).`,
        );
      }
      if (betterSan && betterSan !== move.san) {
        const whyBetter = aboutThePlayer(
          bestAdvice?.reasons[0] ?? 'keeps the pieces better coordinated',
        );
        sentences.push(`${betterSan} was better because it ${whyBetter}.`);
      }
      if (punishResult) {
        sentences.push(punishResult.sentence);
      } else if (pattern) {
        sentences.push(
          `Watch for the ${PATTERN_LABELS[pattern].toLowerCase()} motif here.`,
        );
      } else if (replyUci && opponentReplySan) {
        sentences.push(`This allows ${opponentReplySan} in reply.`);
      }
    }
  } else {
    // Great, Best, or Good move — prefer action-first wording so names aren't repeated
    const phaseNote = keyInfo.reasons.includes('entered-endgame')
      ? ' and enters the endgame'
      : keyInfo.reasons.includes('left-opening')
        ? ' as the game leaves the opening'
        : '';

    const gift = record.sacrificed ? PIECE_NAMES[record.sacrificed] : null;
    if (style === 'simple') {
      if (gift) {
        sentences.push(`${move.san} gives up a ${gift}, and it works.`);
      } else if (includeName && actorName && keyInfo.reasons.includes('only-move')) {
        sentences.push(
          `${actorName} finds ${move.san}, which ${whatItDoes}${phaseNote}.`,
        );
      } else {
        sentences.push(`${move.san} ${whatItDoes}${phaseNote}.`);
      }
    } else {
      if (includeName && actorName && !punishResult) {
        sentences.push(
          `${actorName} plays ${move.san}, which ${whatItDoes}${phaseNote}.`,
        );
      } else {
        sentences.push(`${move.san} ${whatItDoes}${phaseNote}.`);
      }
      if (punishResult) {
        sentences.push(punishResult.sentence);
      } else if (gift) {
        sentences.push(`It gives up a ${gift}, and it works.`);
      } else if (keyInfo.reasons.includes('only-move')) {
        sentences.push(
          `This was the only strong move, holding the evaluation at ${formatEvalNumber(record.evalAfterCp, record.mateAfter)}.`,
        );
      } else if (bestAdvice && record.uci === record.bestMoveUci) {
        const news = bestAdvice.reasons.find(
          (reason) => TELLING_REASON.test(reason) && !(move.captured && reason === `wins a ${PIECE_NAMES[move.captured]}`),
        );
        if (news) sentences.push(`It ${aboutThePlayer(news)}.`);
      }
    }
  }

  const maxSentences = style === 'simple' ? 1 : 3;
  const dedupeNames = actorName ? [actorName] : [];
  const text = cleanCommentary(sentences.slice(0, maxSentences).join(' '), {
    botRatings,
    dedupeNames,
  });
  const bubbleColor = classToLessonColor(record.class);

  const lessonStep: LessonStep = {
    id: `watch-comment-${record.ply}`,
    text,
    arrows,
    highlights: [{ square: move.to, color: bubbleColor }],
    bubbleSquare: move.to,
    bubbleColor,
  };

  return {
    ply: record.ply,
    moveNumber: move.moveNumber,
    color: move.color,
    san: move.san,
    botName: actorName ?? botName,
    moveClass: record.class,
    text,
    isGemini: false,
    isKeyMoment: keyInfo.isKeyMoment,
    isCritical: keyInfo.isCritical,
    reasons: keyInfo.reasons,
    bubbleSquare: move.to,
    bubbleColor,
    arrows,
    lessonStep,
  };
}

/**
 * Builds a complete multi-step LessonStep[] sequence for "Why this move?" on
 * any move from either bot, passing every step's text through cleanCommentary().
 */
export function buildWhyThisMoveLesson(params: {
  move: GameMove;
  record: ClassifiedMoveRecord;
  botName: string;
  style: ExplanationStyle;
  sayNamesMode?: SayNamesMode;
  botRatings?: readonly number[];
  punishResult?: PunishResult | null;
  movesAhead?: number;
  lessonLength?: LessonLength;
}): LessonStep[] {
  const {
    move,
    record,
    botName,
    style,
    sayNamesMode = 'name',
    botRatings = [],
    punishResult = null,
    movesAhead,
    lessonLength = 'normal',
  } = params;
  const actorName = resolveCommentaryActorName({
    side: move.color,
    customName: botName,
    mode: sayNamesMode,
  });
  const sanitize = (raw: string) =>
    cleanCommentary(raw, {
      botRatings,
      dedupeNames: actorName ? [actorName] : [],
    });

  const classColor = classToLessonColor(record.class);
  const meta = MOVE_MARK_META[record.class];
  const steps: LessonStep[] = [];

  const isError =
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder';

  const bestAdvice =
    record.topLines.length > 0
      ? buildBestMoveAdvice({
          fen: record.fenBefore,
          playerColor: record.color,
          lines: record.topLines,
          threat: null,
          style,
        })
      : null;

  const pattern = isError
    ? detectPrimaryPattern(record)
    : null;
  const opponentReplySan = getOpponentReplySan(record);

  // Step 1: What was played
  const commentary = buildWatchMoveCommentary({
    move,
    record,
    botName,
    style,
    sayNamesMode,
    previousCommentedSide: null,
    botRatings,
    punishResult,
  });

  steps.push({
    id: `why-${record.ply}-played`,
    text: commentary.text,
    arrows: [{ from: move.from, to: move.to, color: classColor }],
    highlights: [{ square: move.to, color: classColor }],
    bubbleSquare: move.to,
    bubbleColor: classColor,
    previewFen: record.fenAfter,
  });

  // Step 2: Opponent punishing reply if error
  if (
    isError &&
    record.opponentReplyUci &&
    record.opponentReplyUci.length >= 4 &&
    opponentReplySan
  ) {
    const replyFrom = record.opponentReplyUci.slice(0, 2) as Square;
    const replyTo = record.opponentReplyUci.slice(2, 4) as Square;
    const warnExpl = buildWarningExplanation({
      record,
      opponentReplySan,
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: replyTo,
      pattern,
      style,
    });
    steps.push({
      id: `why-${record.ply}-reply`,
      text: sanitize(
        `${opponentReplySan} is the strongest reply. ${aboutThePlayer(warnExpl.body)}`,
      ),
      arrows: [{ from: replyFrom, to: replyTo, color: 'red' }],
      highlights: [{ square: replyTo, color: 'red' }],
      bubbleSquare: replyTo,
      bubbleColor: 'red',
      previewFen: record.fenAfter,
    });
  }

  // Step 3: Best move arrow on fenBefore
  const bestFrom =
    record.bestMoveUci.length >= 4
      ? (record.bestMoveUci.slice(0, 2) as Square)
      : null;
  const bestTo =
    record.bestMoveUci.length >= 4
      ? (record.bestMoveUci.slice(2, 4) as Square)
      : null;

  if (bestFrom && bestTo && (isError || record.bestMoveUci !== record.uci)) {
    const whyBetter = aboutThePlayer(
      bestAdvice?.explanation || 'It kept the position better coordinated.',
    );
    steps.push({
      id: `why-${record.ply}-best`,
      text: sanitize(`Best move was ${record.bestMoveSan}. ${whyBetter}`),
      arrows: [{ from: bestFrom, to: bestTo, color: 'blue' }],
      highlights: [{ square: bestFrom, color: 'blue' }],
      bubbleSquare: bestTo,
      bubbleColor: 'blue',
      previewFen: record.fenBefore,
    });
  } else if (bestFrom && bestTo && bestAdvice) {
    steps.push({
      id: `why-${record.ply}-confirm-best`,
      text: sanitize(
        `${move.san} matched the top choice (${meta.label}). ${aboutThePlayer(bestAdvice.explanation)}`,
      ),
      arrows: [{ from: bestFrom, to: bestTo, color: 'blue' }],
      highlights: [{ square: bestTo, color: 'blue' }],
      bubbleSquare: bestTo,
      bubbleColor: 'blue',
      previewFen: record.fenBefore,
    });
  }

  // Step 4+: Preview best line honoring movesAhead and lessonLength
  const pvUci = bestAdvice?.lineUci ?? record.topLines[0]?.pv ?? [];
  const targetPlies =
    movesAhead !== undefined
      ? clampMovesAhead(movesAhead)
      : style === 'detailed'
        ? 4
        : 3;
  if (lessonLength !== 'short' && pvUci.length >= 2 && targetPlies >= 2) {
    const truncated = truncateLineAtLimitAndTerminal(
      record.fenBefore,
      pvUci,
      targetPlies,
    );
    const spokenLimit = Math.min(truncated.uci.length, SPOKEN_LINE_PREVIEW_PLIES);
    for (let i = 0; i < spokenLimit; i += 1) {
      const uci = truncated.uci[i];
      const san = truncated.san[i];
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const isLast = i === truncated.uci.length - 1;
      const stepText =
        i === 0
          ? `Best line starts with ${san}.`
          : isLast && truncated.terminationNote
            ? `Then ${san}. ${truncated.terminationNote}`
            : `Followed by ${san}.`;
      steps.push({
        id: `why-${record.ply}-pv-${i}`,
        text: sanitize(stepText),
        arrows: [{ from, to, color: 'green' }],
        highlights: [{ square: to, color: 'green' }],
        bubbleSquare: to,
        bubbleColor: 'green',
        previewFen: truncated.fens[i + 1],
      });
    }
    if (truncated.uci.length > SPOKEN_LINE_PREVIEW_PLIES) {
      const lastUci = truncated.uci[truncated.uci.length - 1];
      const lastFrom = lastUci.slice(0, 2) as Square;
      const lastTo = lastUci.slice(2, 4) as Square;
      const summary = summarizeSpokenLine({
        baseFen: record.fenBefore,
        lineUci: truncated.uci,
        perspectiveColor: move.color,
        targetPlies,
        finalEvalCp: record.evalBeforeCp,
        finalMate: record.mateBefore,
      });
      steps.push({
        id: `why-${record.ply}-pv-summary`,
        text: sanitize(summary.spokenSummary),
        arrows: [{ from: lastFrom, to: lastTo, color: 'green' }],
        highlights: [{ square: lastTo, color: 'green' }],
        bubbleSquare: lastTo,
        bubbleColor: 'green',
        previewFen: truncated.finalFen,
      });
    }
  }

  return steps;
}

/**
 * Optional Gemini rewrite for Watch key-moment commentary.
 * Applies cleanCommentary() to BOTH cached and fresh Gemini responses.
 */
export async function requestWatchGeminiCommentary(params: {
  item: WatchCommentaryItem;
  record: ClassifiedMoveRecord;
  style: ExplanationStyle;
  sayNamesMode?: SayNamesMode;
  botRatings?: readonly number[];
  signal?: AbortSignal;
}): Promise<string | null> {
  const {
    item,
    record,
    style,
    sayNamesMode = 'name',
    botRatings = [],
    signal,
  } = params;
  const status = sharedGeminiClient.getStatus();
  if (!status.isActive || !item.isKeyMoment) {
    return null;
  }

  const actorName = resolveCommentaryActorName({
    side: item.color,
    customName: item.botName,
    mode: sayNamesMode,
  });
  const dedupeNames = actorName ? [actorName] : [];
  const sanitize = (raw: string) =>
    cleanCommentary(raw, { botRatings, dedupeNames });

  const cacheKey = `watch-comment-v2|${record.fenBefore}|${record.uci}|${style}|${sayNamesMode}|${actorName ?? 'none'}|${status.config.model}`;
  const cached = sharedGeminiCache.get<GeminiExplanationFields>(cacheKey);
  if (cached?.whatWentWrong) {
    const cleanedCached = sanitize(cached.whatWentWrong);
    return cleanedCached || null;
  }

  const opponentReplySan = getOpponentReplySan(record);
  const evalBeforeStr = formatEvalNumber(record.evalBeforeCp, record.mateBefore);
  const evalAfterStr = formatEvalNumber(record.evalAfterCp, record.mateAfter);
  const sentenceRule =
    style === 'simple'
      ? 'Write exactly ONE short plain-English sentence (max 150 chars).'
      : 'Write 2 short plain-English sentences (max 260 chars).';

  const prompt = [
    'You are a chess coach narrating a live chess game.',
    'Rewrite the factual move commentary below in warm, concise natural language.',
    'STRICT RULES: Never say "Stockfish", ratings, "approximately", "Lvl", or "level". Never invent chess moves or evaluation numbers. Use the player name at most once (or omit it if not needed).',
    sentenceRule,
    'Return ONLY valid JSON: {"whatWentWrong": "<your commentary>", "whyBestMoveIsBetter": "", "whereTheLineLeads": "", "lookForNextTime": "", "strategyTip": ""}',
    '',
    'Facts:',
    ...(actorName ? [`- Player: ${actorName}`] : ['- Do not use player names.']),
    `- Played move: ${record.san} (${MOVE_MARK_META[record.class].label})`,
    `- Best move: ${record.bestMoveSan}`,
    ...(opponentReplySan
      ? [`- Opponent best reply: ${opponentReplySan}`]
      : []),
    `- Evaluation before -> after: ${evalBeforeStr} -> ${evalAfterStr}`,
    `- Draft commentary: ${item.text}`,
  ].join('\n');

  const res = await sharedGeminiClient.request({
    prompt,
    channel: 'watch-commentary',
    dedupeKey: cacheKey,
    signal,
    maxOutputTokens: 180,
  });

  if (!res.ok) return null;

  const allowedMoves = [
    record.san,
    record.uci,
    record.bestMoveSan,
    record.bestMoveUci,
    ...(opponentReplySan ? [opponentReplySan] : []),
    ...(record.opponentReplyUci ? [record.opponentReplyUci] : []),
    ...record.bestLineSan,
  ];
  const allowedSquares = [
    record.uci.slice(0, 2),
    record.uci.slice(2, 4),
    record.bestMoveUci.slice(0, 2),
    record.bestMoveUci.slice(2, 4),
    ...(record.opponentReplyUci && record.opponentReplyUci.length >= 4
      ? [
          record.opponentReplyUci.slice(0, 2),
          record.opponentReplyUci.slice(2, 4),
        ]
      : []),
  ].filter(Boolean);
  const allowedEvalsPawns = [record.evalBeforeCp / 100, record.evalAfterCp / 100];
  const allowedMates = [record.mateBefore, record.mateAfter].filter(
    (m): m is number => m !== null,
  );
  const ctx: ValidationContext = {
    variant: 'mistake',
    allowedMoves,
    allowedSquares,
    allowedEvalsPawns,
    allowedMates,
    style,
  };

  const validated = validateMoveExplanationResponse(res.text, ctx);
  const rawRewritten = validated.value?.whatWentWrong?.trim() ?? '';
  if (!validated.valid || !rawRewritten || !validated.value) {
    return null;
  }

  const cleaned = sanitize(rawRewritten);
  if (!cleaned) return null;

  sharedGeminiCache.set(cacheKey, {
    ...validated.value,
    whatWentWrong: cleaned,
  });
  return cleaned;
}
