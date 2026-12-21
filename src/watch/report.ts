import { Chess, type Color } from 'chess.js';
import { sharedGeminiCache } from '../ai/cache';
import { sharedGeminiClient } from '../ai/gemini';
import type { GeminiReviewSummaryFields } from '../ai/prompts';
import { validateReviewSummaryResponse } from '../ai/validate';
import {
  MOVE_CLASSES,
  MOVE_MARK_META,
  type MoveClass,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import { computeAverageAccuracy, formatEvalNumber } from '../coach/explain';
import type { LessonStep } from '../coach/lessons';
import { PIECE_VALUES } from '../coach/patterns';
import { detectGamePhase } from '../coach/strategy';
import type { ExplanationStyle, GamePhase } from '../coach/types';
import type { GameStatus, MoveRecord as GameMove } from '../game/types';
import { cleanCommentary } from '../voice/cleanCommentary';
import { buildWhyThisMoveLesson } from './commentary';
import { getDrawReasonMeta, type WatchDrawReason } from './drawRules';
import {
  formatBotDisplayLabel,
  normalizeBotName,
  type SayNamesMode,
} from './names';
import { detectPunishment } from './punish';

export interface BotBiggestMistake {
  ply: number;
  moveNumber: number;
  san: string;
  moveClass: MoveClass;
  winPctLoss: number;
  cpLoss: number;
  bestMoveSan: string;
}

export interface BotBestFind {
  ply: number;
  moveNumber: number;
  san: string;
  moveClass: MoveClass;
  evalAfterCp: number;
}

export interface BotSideReport {
  color: Color;
  botName: string;
  approxRating: number;
  moveCount: number;
  accuracy: number | null;
  counts: Record<MoveClass, number>;
  avgCpLoss: number | null;
  biggestMistake: BotBiggestMistake | null;
  bestFind: BotBestFind | null;
  phaseAccuracy: Record<GamePhase, number | null>;
}

export interface WatchEvalPoint {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  /** Clamped/raw White-perspective centipawns for graphing */
  whiteCp: number;
  whiteMate: number | null;
  moveClass: MoveClass | null;
  isMistake: boolean;
}

export interface KeyMomentTourItem {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  botName: string;
  moveClass: MoveClass;
  swingWinPct: number;
  headline: string;
  lessonSteps: LessonStep[];
}

export interface WatchMatchReport {
  resultLabel: string;
  winner: Color | null;
  resultDetail: string;
  drawReason: WatchDrawReason | null;
  drawReasonLabel: string | null;
  opening: string;
  totalMoves: number;
  finalEvalFormatted: string;
  finalEvalWhiteCp: number;
  finalEvalWhiteMate: number | null;
  white: BotSideReport;
  black: BotSideReport;
  verdictTitle: string;
  verdictText: string;
  evalSeries: WatchEvalPoint[];
  keyMoments: KeyMomentTourItem[];
}

/** Which moves can be a side's "best find", and which one wins. */
const FIND_SCORE: Partial<Record<MoveClass, number>> = { brilliant: 3, great: 2, best: 1 };

function emptyClassCounts(): Record<MoveClass, number> {
  return Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>;
}

function computeSideReport(params: {
  color: Color;
  botName: string;
  approxRating: number;
  records: ClassifiedMoveRecord[];
}): BotSideReport {
  const { color, botName, approxRating, records } = params;
  const counts = emptyClassCounts();
  const byPhase: Record<GamePhase, ClassifiedMoveRecord[]> = {
    opening: [],
    middlegame: [],
    endgame: [],
  };

  let cpLossSum = 0;
  let biggestMistake: BotBiggestMistake | null = null;
  let bestFind: BotBestFind | null = null;

  for (const rec of records) {
    counts[rec.class] += 1;
    cpLossSum += Math.max(0, rec.cpLoss);

    const phase = detectGamePhase(rec.fenBefore);
    byPhase[phase].push(rec);

    if (
      rec.class === 'blunder' ||
      rec.class === 'mistake' ||
      rec.class === 'inaccuracy'
    ) {
      if (
        !biggestMistake ||
        rec.winPctLoss > biggestMistake.winPctLoss ||
        (Math.abs(rec.winPctLoss - biggestMistake.winPctLoss) < 0.01 &&
          rec.cpLoss > biggestMistake.cpLoss)
      ) {
        biggestMistake = {
          ply: rec.ply,
          moveNumber: Math.ceil(rec.ply / 2),
          san: rec.san,
          moveClass: rec.class,
          winPctLoss: rec.winPctLoss,
          cpLoss: rec.cpLoss,
          bestMoveSan: rec.bestMoveSan,
        };
      }
    }

    // Finding the top move in a game that is already won or lost is no find.
    const wasOpen = Math.abs(rec.evalBeforeCp) <= 800;
    const rankScore = FIND_SCORE[rec.class] ?? 0;
    if (rankScore > 1 || (rankScore === 1 && wasOpen)) {
      const prevScore = bestFind ? (FIND_SCORE[bestFind.moveClass] ?? 0) : 0;
      if (
        !bestFind ||
        rankScore > prevScore ||
        (rankScore === prevScore && rec.evalAfterCp > bestFind.evalAfterCp)
      ) {
        bestFind = {
          ply: rec.ply,
          moveNumber: Math.ceil(rec.ply / 2),
          san: rec.san,
          moveClass: rec.class,
          evalAfterCp: rec.evalAfterCp,
        };
      }
    }
  }

  return {
    color,
    botName,
    approxRating,
    moveCount: records.length,
    accuracy: computeAverageAccuracy(records),
    counts,
    avgCpLoss: records.length > 0 ? Math.round(cpLossSum / records.length) : null,
    biggestMistake,
    bestFind,
    phaseAccuracy: {
      opening: computeAverageAccuracy(byPhase.opening),
      middlegame: computeAverageAccuracy(byPhase.middlegame),
      endgame: computeAverageAccuracy(byPhase.endgame),
    },
  };
}

function materialSummaryAtFen(fen: string): string {
  try {
    const chess = new Chess(fen);
    let diff = 0;
    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell) continue;
        const val = PIECE_VALUES[cell.type];
        diff += cell.color === 'w' ? val : -val;
      }
    }
    if (diff === 0) return 'material was equal';
    const aheadSide = diff > 0 ? 'White' : 'Black';
    const abs = Math.abs(diff);
    return `${aheadSide} was ahead by ${abs} pawn${abs === 1 ? '' : 's'} of material`;
  } catch {
    return 'material was balanced';
  }
}

function toWhiteEvalFromRecord(rec: ClassifiedMoveRecord): {
  whiteCp: number;
  whiteMate: number | null;
} {
  const sign = rec.color === 'w' ? 1 : -1;
  return {
    whiteCp: rec.evalAfterCp * sign,
    whiteMate: rec.mateAfter !== null ? rec.mateAfter * sign : null,
  };
}

function buildVerdict(params: {
  winner: Color | null;
  drawReason: WatchDrawReason | null;
  white: BotSideReport;
  black: BotSideReport;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  history: GameMove[];
  evalSeries: WatchEvalPoint[];
}): { verdictTitle: string; verdictText: string } {
  const {
    winner,
    drawReason,
    white,
    black,
    recordsByPly,
    history,
    evalSeries,
  } = params;

  const totalMoves = Math.ceil(history.length / 2);

  if (winner === null) {
    // Draw verdict
    const reasonMeta = drawReason ? getDrawReasonMeta(drawReason) : null;

    // Check if one side had a big winning advantage (> 3 pawns) earlier and failed to convert
    let maxWhiteCp = 0;
    let maxBlackCp = 0;
    for (const pt of evalSeries) {
      if (pt.whiteCp > maxWhiteCp) maxWhiteCp = pt.whiteCp;
      if (-pt.whiteCp > maxBlackCp) maxBlackCp = -pt.whiteCp;
    }

    const reasonPhrase =
      drawReason === 'threefold'
        ? 'threefold repetition'
        : drawReason === 'stalemate'
          ? 'stalemate'
          : drawReason === 'fifty-move'
            ? 'the fifty-move rule'
            : drawReason === 'insufficient-material'
              ? 'insufficient material'
              : drawReason === 'agreement'
                ? 'agreement in a level position'
                : drawReason === 'move-limit'
                  ? 'the move limit'
                  : 'a draw';

    if (maxWhiteCp >= 300 && maxWhiteCp > maxBlackCp + 150) {
      return {
        verdictTitle: 'Why it was a draw',
        verdictText: `White (${white.botName}) built a winning advantage of +${(maxWhiteCp / 100).toFixed(1)} pawns but could not convert it, and the game ended in a draw by ${reasonPhrase} at move ${totalMoves}.`,
      };
    }

    if (maxBlackCp >= 300 && maxBlackCp > maxWhiteCp + 150) {
      return {
        verdictTitle: 'Why it was a draw',
        verdictText: `Black (${black.botName}) built a winning advantage of +${(maxBlackCp / 100).toFixed(1)} pawns but could not convert it, and the game ended in a draw by ${reasonPhrase} at move ${totalMoves}.`,
      };
    }

    const wAcc = white.accuracy !== null ? `${Math.round(white.accuracy)}%` : 'solid';
    const bAcc = black.accuracy !== null ? `${Math.round(black.accuracy)}%` : 'solid';
    if (drawReason === 'agreement') {
      return {
        verdictTitle: 'Why it was a draw',
        verdictText: `Both bots played accurately (${wAcc} vs ${bAcc}) and the position stayed level, so neither could make progress. ${reasonMeta?.detailText ?? ''}`.trim(),
      };
    }

    return {
      verdictTitle: 'Why it was a draw',
      verdictText: `Neither side could break through (${wAcc} for White vs ${bAcc} for Black), and the match ended in a draw by ${reasonPhrase} after ${totalMoves} moves.`,
    };
  }

  // Win verdict
  const winnerSide = winner === 'w' ? white : black;
  const loserSide = winner === 'w' ? black : white;
  const winnerLabel = winner === 'w' ? 'White' : 'Black';
  const loserLabel = winner === 'w' ? 'Black' : 'White';

  // Find biggest turning point move
  let turningRecord: ClassifiedMoveRecord | null = null;
  for (const rec of Object.values(recordsByPly)) {
    if (
      !turningRecord ||
      rec.winPctLoss > turningRecord.winPctLoss
    ) {
      turningRecord = rec;
    }
  }

  const parts: string[] = [];
  if (winnerSide.accuracy !== null && loserSide.accuracy !== null) {
    const gap = Math.round(winnerSide.accuracy - loserSide.accuracy);
    const gapText =
      gap > 0
        ? `a ${gap}-point accuracy advantage (${Math.round(winnerSide.accuracy)}% vs ${Math.round(loserSide.accuracy)}%)`
        : `${Math.round(winnerSide.accuracy)}% accuracy compared to ${Math.round(loserSide.accuracy)}%`;
    parts.push(
      `${winnerLabel} (${winnerSide.botName}) won with ${gapText}.`,
    );
  } else {
    parts.push(`${winnerLabel} (${winnerSide.botName}) won the match.`);
  }

  if (loserSide.counts.blunder > 0 || loserSide.counts.mistake > 0) {
    parts.push(
      `${loserLabel} (${loserSide.botName}) made ${loserSide.counts.blunder} blunder${loserSide.counts.blunder === 1 ? '' : 's'} and ${loserSide.counts.mistake} mistake${loserSide.counts.mistake === 1 ? '' : 's'} (versus ${winnerSide.counts.blunder} blunder${winnerSide.counts.blunder === 1 ? '' : 's'} by ${winnerLabel}).`,
    );
  }

  if (turningRecord && turningRecord.winPctLoss >= 8) {
    const phase = detectGamePhase(turningRecord.fenBefore);
    const matNote = materialSummaryAtFen(turningRecord.fenAfter);
    const turnMoveNum = Math.ceil(turningRecord.ply / 2);
    parts.push(
      `The decisive swing happened in the ${phase} on move ${turnMoveNum} (${turningRecord.san}), after which ${matNote}.`,
    );
  }

  return {
    verdictTitle: `Why ${winnerSide.botName} won`,
    verdictText: parts.join(' '),
  };
}

/**
 * Generates the complete end-of-match comparison report, eval series,
 * verdict paragraph, and top-5 Key Moments Tour.
 */
export function buildWatchMatchReport(params: {
  history: GameMove[];
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  whiteBotName: string;
  blackBotName: string;
  whiteShortName?: string;
  blackShortName?: string;
  whiteRating: number;
  blackRating: number;
  opening: string;
  gameStatus: GameStatus;
  drawReason: WatchDrawReason | null;
  finalEvalWhite: { cp: number | null; mate: number | null };
  style?: ExplanationStyle;
  sayNamesMode?: SayNamesMode;
}): WatchMatchReport {
  const {
    history,
    recordsByPly,
    whiteBotName,
    blackBotName,
    whiteShortName,
    blackShortName,
    whiteRating,
    blackRating,
    opening,
    gameStatus,
    drawReason,
    finalEvalWhite,
    style = 'detailed',
    sayNamesMode = 'name',
  } = params;

  const wShort = whiteShortName
    ? normalizeBotName(whiteShortName, 'w')
    : whiteBotName;
  const bShort = blackShortName
    ? normalizeBotName(blackShortName, 'b')
    : blackBotName;
  const wDisplay = whiteShortName
    ? formatBotDisplayLabel(wShort, whiteRating)
    : whiteBotName;
  const bDisplay = blackShortName
    ? formatBotDisplayLabel(bShort, blackRating)
    : blackBotName;
  const botRatings = [whiteRating, blackRating];

  const allRecords = Object.values(recordsByPly).sort((a, b) => a.ply - b.ply);
  const whiteRecords = allRecords.filter((r) => r.color === 'w');
  const blackRecords = allRecords.filter((r) => r.color === 'b');

  const white = computeSideReport({
    color: 'w',
    botName: wDisplay,
    approxRating: whiteRating,
    records: whiteRecords,
  });
  const black = computeSideReport({
    color: 'b',
    botName: bDisplay,
    approxRating: blackRating,
    records: blackRecords,
  });

  const evalSeries: WatchEvalPoint[] = history.map((move) => {
    const rec = recordsByPly[move.ply];
    if (rec) {
      const { whiteCp, whiteMate } = toWhiteEvalFromRecord(rec);
      return {
        ply: move.ply,
        moveNumber: move.moveNumber,
        color: move.color,
        san: move.san,
        whiteCp,
        whiteMate,
        moveClass: rec.class,
        isMistake:
          rec.class === 'inaccuracy' ||
          rec.class === 'mistake' ||
          rec.class === 'blunder',
      };
    }
    return {
      ply: move.ply,
      moveNumber: move.moveNumber,
      color: move.color,
      san: move.san,
      whiteCp: 0,
      whiteMate: null,
      moveClass: null,
      isMistake: false,
    };
  });

  // Top 5 biggest swings for the Key Moments Tour (ordered chronologically after picking top 5)
  const scoredSwings = history
    .map((move, index) => {
      const rec = recordsByPly[move.ply];
      if (!rec) return null;
      const swing = Math.max(
        rec.winPctLoss,
        Math.abs(rec.winPctAfter - rec.winPctBefore),
      );
      return { move, index, rec, swing };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.swing - a.swing)
    .slice(0, 5)
    .sort((a, b) => a.move.ply - b.move.ply);

  const keyMoments: KeyMomentTourItem[] = scoredSwings.map(
    ({ move, index, rec, swing }) => {
      const shortName = move.color === 'w' ? wShort : bShort;
      const prevMove = index > 0 ? history[index - 1] : null;
      const prevRec = prevMove ? recordsByPly[prevMove.ply] : null;
      const punish =
        prevMove && prevRec
          ? detectPunishment({
              previousMove: prevMove,
              previousRecord: prevRec,
              previousBotName: prevMove.color === 'w' ? wShort : bShort,
              currentMove: move,
              currentRecord: rec,
              currentBotName: shortName,
              sayNamesMode,
              botRatings,
            })
          : null;

      const lessonSteps = buildWhyThisMoveLesson({
        move,
        record: rec,
        botName: shortName,
        style,
        sayNamesMode,
        botRatings,
        punishResult: punish,
      });

      const moveNotation = `${move.moveNumber}.${move.color === 'b' ? '..' : ''} ${move.san}`;
      return {
        ply: move.ply,
        moveNumber: move.moveNumber,
        color: move.color,
        san: move.san,
        botName: shortName,
        moveClass: rec.class,
        swingWinPct: Math.round(swing),
        headline: cleanCommentary(
          `${moveNotation} · ${MOVE_MARK_META[rec.class].label} (${shortName})`,
          { botRatings },
        ),
        lessonSteps,
      };
    },
  );

  const drawMeta = drawReason ? getDrawReasonMeta(drawReason) : null;
  const winner = gameStatus.winner;
  const resultLabel =
    winner === 'w'
      ? `${wDisplay} wins`
      : winner === 'b'
        ? `${bDisplay} wins`
        : 'Draw';
  const resultDetail = drawMeta ? drawMeta.detailText : gameStatus.message;

  const { verdictTitle, verdictText } = buildVerdict({
    winner,
    drawReason,
    white,
    black,
    recordsByPly,
    history,
    evalSeries,
  });

  const lastPoint = evalSeries[evalSeries.length - 1];
  const finalEvalWhiteCp = finalEvalWhite.cp ?? lastPoint?.whiteCp ?? 0;
  const finalEvalWhiteMate =
    finalEvalWhite.mate ?? lastPoint?.whiteMate ?? null;

  return {
    resultLabel,
    winner,
    resultDetail,
    drawReason,
    drawReasonLabel: drawMeta?.shortLabel ?? null,
    opening,
    totalMoves: Math.ceil(history.length / 2),
    finalEvalFormatted: formatEvalNumber(finalEvalWhiteCp, finalEvalWhiteMate),
    finalEvalWhiteCp,
    finalEvalWhiteMate,
    white,
    black,
    verdictTitle,
    verdictText,
    evalSeries,
    keyMoments,
  };
}

/**
 * Generates an annotated PGN for a Watch match, including exact Result tag,
 * draw reason comment, and `{class, eval, best: ...}` comments on mistakes.
 */
export function buildAnnotatedWatchPgn(params: {
  history: GameMove[];
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  whiteBotName: string;
  blackBotName: string;
  opening: string;
  winner: Color | null;
  drawReason: WatchDrawReason | null;
  initialFen?: string;
  dateIso?: string;
}): string {
  const {
    history,
    recordsByPly,
    whiteBotName,
    blackBotName,
    opening,
    winner,
    drawReason,
    initialFen,
    dateIso = new Date().toISOString(),
  } = params;

  const pgnResult = winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2';
  const datePart = dateIso.slice(0, 10).replace(/-/g, '.');

  const headers = [
    `[Event "calibrachess Watch Match"]`,
    `[Site "calibrachess"]`,
    `[Date "${datePart}"]`,
    `[White "${whiteBotName}"]`,
    `[Black "${blackBotName}"]`,
    `[Result "${pgnResult}"]`,
    `[Opening "${opening}"]`,
  ];

  const standardFen =
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  if (initialFen && initialFen !== standardFen) {
    headers.push(`[SetUp "1"]`);
    headers.push(`[FEN "${initialFen}"]`);
  }

  const tokens: string[] = [];
  for (let i = 0; i < history.length; i += 1) {
    const move = history[i];
    if (move.color === 'w') {
      tokens.push(`${move.moveNumber}. ${move.san}`);
    } else if (i === 0) {
      tokens.push(`${move.moveNumber}... ${move.san}`);
    } else {
      tokens.push(move.san);
    }

    const rec = recordsByPly[move.ply];
    if (
      rec &&
      (rec.class === 'inaccuracy' ||
        rec.class === 'mistake' ||
        rec.class === 'blunder')
    ) {
      const ev = formatEvalNumber(rec.evalAfterCp, rec.mateAfter);
      tokens.push(
        `{${MOVE_MARK_META[rec.class].label}, eval ${ev}, best ${rec.bestMoveSan}}`,
      );
    }
  }

  if (winner === null && drawReason) {
    tokens.push(`{${getDrawReasonMeta(drawReason).pgnComment}}`);
  }
  tokens.push(pgnResult);

  return `${headers.join('\n')}\n\n${tokens.join(' ')}\n`;
}

/**
 * Optional Gemini rewrite for the Match Report verdict paragraph.
 * Validated with Stage 6 rules; returns null on failure so template stays.
 */
export async function requestWatchGeminiVerdict(params: {
  report: WatchMatchReport;
  signal?: AbortSignal;
}): Promise<string | null> {
  const { report, signal } = params;
  const status = sharedGeminiClient.getStatus();
  if (!status.isActive) return null;

  const botRatings = [report.white.approxRating, report.black.approxRating];
  const cacheKey = `watch-verdict-v2|${report.white.botName}|${report.black.botName}|${report.totalMoves}|${report.resultLabel}|${report.drawReason ?? ''}|${status.config.model}`;
  const cached = sharedGeminiCache.get<GeminiReviewSummaryFields>(cacheKey);
  if (cached?.overview) {
    return cleanCommentary(cached.overview, { botRatings }) || null;
  }

  const prompt = [
    'You are a chess coach summarizing a finished match between two Stockfish bots.',
    'Rewrite the verdict paragraph below in clear, natural language (2-3 sentences max).',
    'STRICT RULES: Do not invent any chess moves or evaluation numbers not in Facts.',
    'Return ONLY valid JSON: {"overview": "<2-3 sentence summary>", "mainHabits": ""}',
    '',
    'Facts:',
    `- Result: ${report.resultLabel} (${report.resultDetail})`,
    `- White: ${report.white.botName}, accuracy ${report.white.accuracy !== null ? `${Math.round(report.white.accuracy)}%` : 'N/A'}, blunders ${report.white.counts.blunder}, mistakes ${report.white.counts.mistake}`,
    `- Black: ${report.black.botName}, accuracy ${report.black.accuracy !== null ? `${Math.round(report.black.accuracy)}%` : 'N/A'}, blunders ${report.black.counts.blunder}, mistakes ${report.black.counts.mistake}`,
    `- Draft verdict: ${report.verdictText}`,
  ].join('\n');

  const res = await sharedGeminiClient.request({
    prompt,
    channel: 'watch-verdict',
    dedupeKey: cacheKey,
    signal,
    maxOutputTokens: 200,
  });

  if (!res.ok) return null;

  const allowedMoves = report.keyMoments.map((k) => k.san);
  const validated = validateReviewSummaryResponse(res.text, {
    variant: 'review-summary',
    allowedMoves,
    allowedSquares: [],
    allowedEvalsPawns: [report.finalEvalWhiteCp / 100],
    allowedMates:
      report.finalEvalWhiteMate !== null ? [report.finalEvalWhiteMate] : [],
    style: 'detailed',
  });

  const text = cleanCommentary(validated.value?.overview?.trim() ?? '', {
    botRatings,
  });
  if (!validated.valid || !text || !validated.value) {
    return null;
  }

  sharedGeminiCache.set(cacheKey, { ...validated.value, overview: text });
  return text;
}
