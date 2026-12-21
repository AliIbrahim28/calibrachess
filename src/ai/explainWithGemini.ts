import { scoreToCp, uciPvToSan } from '../analysis/classify';
import { isStandout, type MoveRecord } from '../analysis/types';
import { PATTERN_LABELS } from '../coach/patterns';
import { detectGamePhase } from '../coach/strategy';
import type {
  BestMoveAdvice,
  DetectedThreat,
  ExplanationStyle,
  TacticalPattern,
} from '../coach/types';
import {
  buildExplanationCacheKey,
  sharedGeminiCache,
  type GeminiExplanationCache,
} from './cache';
import { sharedGeminiClient, type GeminiClient } from './gemini';
import {
  buildMovePrompt,
  buildReviewSummaryPrompt,
  buildReviewSummaryValidationContext,
  buildValidationContext,
  type GeminiExplanationFields,
  type GeminiReviewSummaryFields,
  type MovePromptData,
  type PromptAlternative,
  type ReviewSummaryPromptData,
} from './prompts';
import {
  validateMoveExplanationResponse,
  validateReviewSummaryResponse,
} from './validate';

export interface GeminiExplainOutcome<T> {
  fields: T | null;
  fromGemini: boolean;
  fromCache: boolean;
}

export interface GeminiDeps {
  client?: GeminiClient;
  cache?: GeminiExplanationCache;
  signal?: AbortSignal;
  channel?: string;
}

export function isEligibleForGeminiMoveExplanation(record: MoveRecord): boolean {
  return (
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder' ||
    isStandout(record.class) ||
    record.flags.missedOpportunity
  );
}

export function isMistakeForBatchExplain(record: MoveRecord): boolean {
  return (
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder' ||
    record.flags.missedOpportunity
  );
}

function buildAlternativesFromRecord(record: MoveRecord): PromptAlternative[] {
  return record.topLines.slice(1, 3).map((line) => {
    const san = uciPvToSan(record.fenBefore, [line.move], 1)[0] ?? line.move;
    const cp = scoreToCp(line, false);
    return {
      moveSan: san,
      moveUci: line.move,
      evalPawns: Number((cp / 100).toFixed(2)),
      mate: line.mate,
    };
  });
}

export interface ExplainMoveParams extends GeminiDeps {
  record: MoveRecord;
  opponentReplySan: string | null;
  opponentReplyTargetSquare?: string | null;
  pattern: TacticalPattern | null;
  style: ExplanationStyle;
}

function buildWarningPromptData(params: ExplainMoveParams): MovePromptData {
  const { record, opponentReplySan, opponentReplyTargetSquare, pattern, style } =
    params;
  const variant =
    isStandout(record.class) && !record.flags.missedOpportunity
      ? 'praise'
      : 'mistake';

  return {
    variant,
    fenBefore: record.fenBefore,
    myMoveSan: record.san,
    myMoveUci: record.uci,
    moveClass: record.class,
    evalBeforePawns: Number((record.evalBeforeCp / 100).toFixed(2)),
    evalAfterPawns: Number((record.evalAfterCp / 100).toFixed(2)),
    mateBefore: record.mateBefore,
    mateAfter: record.mateAfter,
    bestMoveSan: record.bestMoveSan,
    bestMoveUci: record.bestMoveUci,
    bestLineSan: record.bestLineSan.slice(0, 6),
    alternatives: buildAlternativesFromRecord(record),
    flags: record.flags,
    patternName: pattern ? PATTERN_LABELS[pattern] : null,
    threatMoveSan: opponentReplySan,
    threatMoveUci: record.opponentReplyUci,
    threatTargetSquare: opponentReplyTargetSquare ?? null,
    gamePhase: detectGamePhase(record.fenBefore),
    style,
    playerLevel: 'beginner to intermediate',
  };
}

export function getCachedMoveExplanation(
  params: ExplainMoveParams,
): GeminiExplanationFields | null {
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const model = client.getConfig().model;
  const promptData = buildWarningPromptData(params);
  const key = buildExplanationCacheKey({
    fenBefore: promptData.fenBefore,
    move: params.record.uci || params.record.san,
    style: params.style,
    model,
    variant: promptData.variant,
  });
  return cache.get<GeminiExplanationFields>(key);
}

export async function explainMoveWithGemini(
  params: ExplainMoveParams,
): Promise<GeminiExplainOutcome<GeminiExplanationFields>> {
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const status = client.getStatus();
  const promptData = buildWarningPromptData(params);

  const cacheKey = buildExplanationCacheKey({
    fenBefore: promptData.fenBefore,
    move: params.record.uci || params.record.san,
    style: params.style,
    model: status.config.model,
    variant: promptData.variant,
  });

  const cached = cache.get<GeminiExplanationFields>(cacheKey);
  if (cached) {
    return { fields: cached, fromGemini: true, fromCache: true };
  }

  if (!status.isActive) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const prompt = buildMovePrompt(promptData);
  const validationContext = buildValidationContext(promptData);

  const response = await client.request({
    prompt,
    channel: params.channel ?? 'warning',
    dedupeKey: cacheKey,
    signal: params.signal,
  });

  if (!response.ok) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const validated = validateMoveExplanationResponse(
    response.text,
    validationContext,
  );
  if (!validated.valid || !validated.value) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  cache.set(cacheKey, validated.value);
  return { fields: validated.value, fromGemini: true, fromCache: false };
}

export interface ExplainBestMoveParams extends GeminiDeps {
  fen: string;
  advice: BestMoveAdvice;
  threat: DetectedThreat | null;
  style: ExplanationStyle;
}

function buildBestMovePromptData(params: ExplainBestMoveParams): MovePromptData {
  const { fen, advice, threat, style } = params;
  return {
    variant: 'best-move',
    fenBefore: fen,
    evalBeforePawns: Number((advice.evalCp / 100).toFixed(2)),
    mateBefore: advice.mate,
    bestMoveSan: advice.moveSan,
    bestMoveUci: advice.moveUci,
    bestLineSan: advice.lineSan.slice(0, 6),
    alternatives: advice.alternatives.slice(0, 2).map((alt) => ({
      moveSan: alt.moveSan,
      moveUci: alt.moveUci,
      evalPawns: Number((alt.evalCp / 100).toFixed(2)),
      mate: alt.mate,
    })),
    threatMoveSan: threat?.hasThreat ? threat.moveSan : null,
    threatMoveUci: threat?.hasThreat ? threat.moveUci : null,
    threatTargetSquare: threat?.hasThreat ? threat.targetSquare : null,
    threatMateIn: threat?.hasThreat ? threat.mateIn : null,
    gamePhase: detectGamePhase(fen),
    style,
    playerLevel: 'beginner to intermediate',
  };
}

export function getCachedBestMoveExplanation(
  params: ExplainBestMoveParams,
): GeminiExplanationFields | null {
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const key = buildExplanationCacheKey({
    fenBefore: params.fen,
    move: params.advice.moveUci || params.advice.moveSan,
    style: params.style,
    model: client.getConfig().model,
    variant: 'best-move',
  });
  return cache.get<GeminiExplanationFields>(key);
}

export async function explainBestMoveWithGemini(
  params: ExplainBestMoveParams,
): Promise<GeminiExplainOutcome<GeminiExplanationFields>> {
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const status = client.getStatus();

  const cacheKey = buildExplanationCacheKey({
    fenBefore: params.fen,
    move: params.advice.moveUci || params.advice.moveSan,
    style: params.style,
    model: status.config.model,
    variant: 'best-move',
  });

  const cached = cache.get<GeminiExplanationFields>(cacheKey);
  if (cached) {
    return { fields: cached, fromGemini: true, fromCache: true };
  }

  if (!status.isActive) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const promptData = buildBestMovePromptData(params);
  const prompt = buildMovePrompt(promptData);
  const validationContext = buildValidationContext(promptData);

  const response = await client.request({
    prompt,
    channel: params.channel ?? 'best-move',
    dedupeKey: cacheKey,
    signal: params.signal,
  });

  if (!response.ok) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const validated = validateMoveExplanationResponse(
    response.text,
    validationContext,
  );
  if (!validated.valid || !validated.value) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  cache.set(cacheKey, validated.value);
  return { fields: validated.value, fromGemini: true, fromCache: false };
}

export interface ExplainThreatParams extends GeminiDeps {
  fen: string;
  threat: DetectedThreat;
  evalBeforeCp: number;
  mateBefore: number | null;
  style: ExplanationStyle;
}

export function getCachedThreatExplanation(
  params: ExplainThreatParams,
): GeminiExplanationFields | null {
  if (!params.threat.hasThreat) return null;
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const key = buildExplanationCacheKey({
    fenBefore: params.fen,
    move: params.threat.moveUci ?? params.threat.moveSan ?? 'threat',
    style: params.style,
    model: client.getConfig().model,
    variant: 'threat',
  });
  return cache.get<GeminiExplanationFields>(key);
}

export async function explainThreatWithGemini(
  params: ExplainThreatParams,
): Promise<GeminiExplainOutcome<GeminiExplanationFields>> {
  if (!params.threat.hasThreat) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const status = client.getStatus();

  const moveKey = params.threat.moveUci ?? params.threat.moveSan ?? 'threat';
  const cacheKey = buildExplanationCacheKey({
    fenBefore: params.fen,
    move: moveKey,
    style: params.style,
    model: status.config.model,
    variant: 'threat',
  });

  const cached = cache.get<GeminiExplanationFields>(cacheKey);
  if (cached) {
    return { fields: cached, fromGemini: true, fromCache: true };
  }

  if (!status.isActive) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const promptData: MovePromptData = {
    variant: 'threat',
    fenBefore: params.fen,
    evalBeforePawns: Number((params.evalBeforeCp / 100).toFixed(2)),
    mateBefore: params.mateBefore,
    threatMoveSan: params.threat.moveSan,
    threatMoveUci: params.threat.moveUci,
    threatTargetSquare: params.threat.targetSquare,
    threatSummary: params.threat.summary,
    threatMateIn: params.threat.mateIn,
    gamePhase: detectGamePhase(params.fen),
    style: params.style,
    playerLevel: 'beginner to intermediate',
  };

  const prompt = buildMovePrompt(promptData);
  const validationContext = buildValidationContext(promptData);

  const response = await client.request({
    prompt,
    channel: params.channel ?? 'threat',
    dedupeKey: cacheKey,
    signal: params.signal,
  });

  if (!response.ok) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const validated = validateMoveExplanationResponse(
    response.text,
    validationContext,
  );
  if (!validated.valid || !validated.value || !validated.value.whatWentWrong) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  cache.set(cacheKey, validated.value);
  return { fields: validated.value, fromGemini: true, fromCache: false };
}

/**
 * Built-in deterministic template for the post-game Review Summary.
 */
export function buildTemplateReviewSummary(
  data: ReviewSummaryPromptData,
): GeminiReviewSummaryFields {
  const accuracyStr =
    data.accuracy !== null ? `${Math.round(data.accuracy)}%` : 'not yet scored';
  const totalErrors =
    data.counts.blunders + data.counts.mistakes + data.counts.inaccuracies;

  let overview: string;
  if (data.totalPlayerMoves === 0) {
    overview = `${data.resultMessage} Play a few moves to build a move-by-move coaching review.`;
  } else if (totalErrors === 0) {
    overview = `${data.resultMessage} You finished with ${accuracyStr} average accuracy across ${data.totalPlayerMoves} analyzed moves and kept the game clean without major errors.`;
  } else {
    overview = `${data.resultMessage} Across ${data.totalPlayerMoves} analyzed moves (${accuracyStr} accuracy), you had ${data.counts.blunders} blunder${data.counts.blunders === 1 ? '' : 's'}, ${data.counts.mistakes} mistake${data.counts.mistakes === 1 ? '' : 's'}, and ${data.counts.inaccuracies} inaccurac${data.counts.inaccuracies === 1 ? 'y' : 'ies'}.`;
  }

  let mainHabits: string;
  if (data.flagCounts.allowedMate > 0) {
    mainHabits =
      'Focus first on king safety: before pushing pawns near your king, scan for opponent checks and mating threats.';
  } else if (data.flagCounts.hungPiece > 0) {
    mainHabits =
      'Your main opportunity for quick gains is a brief blunder-check: verify that your moved piece and loose pieces remain defended before releasing the move.';
  } else if (data.mistakePatterns.length > 0) {
    mainHabits = `Watch out for ${data.mistakePatterns.slice(0, 2).join(' and ').toLowerCase()} in your next games, and double-check forcing replies before committing.`;
  } else if (data.counts.longestCleanStreak >= 4) {
    mainHabits = `Your ${data.counts.longestCleanStreak}-move clean streak shows solid control; keep checking forcing candidate moves to convert advantages cleanly.`;
  } else {
    mainHabits =
      'Keep checking your opponent’s sharpest reply and looking for checks, captures, and threats before settling on a quiet move.';
  }

  return { overview, mainHabits };
}

export interface ExplainReviewSummaryParams extends GeminiDeps {
  gameKey: string;
  data: ReviewSummaryPromptData;
}

export async function explainReviewSummaryWithGemini(
  params: ExplainReviewSummaryParams,
): Promise<GeminiExplainOutcome<GeminiReviewSummaryFields>> {
  const client = params.client ?? sharedGeminiClient;
  const cache = params.cache ?? sharedGeminiCache;
  const status = client.getStatus();

  const cacheKey = buildExplanationCacheKey({
    fenBefore: params.gameKey,
    move: `summary-${params.data.totalPlayerMoves}-${params.data.counts.blunders}-${params.data.counts.mistakes}`,
    style: params.data.style,
    model: status.config.model,
    variant: 'review-summary',
  });

  const cached = cache.get<GeminiReviewSummaryFields>(cacheKey);
  if (cached) {
    return { fields: cached, fromGemini: true, fromCache: true };
  }

  if (!status.isActive) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const prompt = buildReviewSummaryPrompt(params.data);
  const validationContext = buildReviewSummaryValidationContext(
    params.data.style,
  );

  const response = await client.request({
    prompt,
    channel: params.channel ?? 'review-summary',
    dedupeKey: cacheKey,
    signal: params.signal,
  });

  if (!response.ok) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  const validated = validateReviewSummaryResponse(
    response.text,
    validationContext,
  );
  if (!validated.valid || !validated.value) {
    return { fields: null, fromGemini: false, fromCache: false };
  }

  cache.set(cacheKey, validated.value);
  return { fields: validated.value, fromGemini: true, fromCache: false };
}
