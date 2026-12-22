import type { MoveClass, MoveFlags } from '../analysis/types';
import type { ExplanationStyle, GamePhase } from '../coach/types';

export type PromptVariant =
  | 'mistake'
  | 'best-move'
  | 'threat'
  | 'praise'
  | 'review-summary';

export interface GeminiExplanationFields {
  whatWentWrong: string;
  whyBestMoveIsBetter: string;
  whereTheLineLeads: string;
  lookForNextTime: string;
  strategyTip: string;
}

export interface GeminiReviewSummaryFields {
  overview: string;
  mainHabits: string;
}

export interface PromptAlternative {
  moveSan: string;
  moveUci?: string;
  evalPawns: number;
  mate: number | null;
}

export interface MovePromptData {
  variant: Exclude<PromptVariant, 'review-summary'>;
  fenBefore: string;
  myMoveSan?: string | null;
  myMoveUci?: string | null;
  moveClass?: MoveClass | null;
  evalBeforePawns: number;
  evalAfterPawns?: number | null;
  mateBefore?: number | null;
  mateAfter?: number | null;
  bestMoveSan?: string | null;
  bestMoveUci?: string | null;
  bestLineSan?: string[];
  alternatives?: PromptAlternative[];
  flags?: MoveFlags | null;
  patternName?: string | null;
  threatMoveSan?: string | null;
  threatMoveUci?: string | null;
  threatTargetSquare?: string | null;
  threatSummary?: string | null;
  threatMateIn?: number | null;
  gamePhase: GamePhase;
  style: ExplanationStyle;
  playerLevel?: string;
}

export interface ReviewSummaryPromptData {
  resultMessage: string;
  accuracy: number | null;
  totalPlayerMoves: number;
  counts: {
    brilliant: number;
    great: number;
    best: number;
    excellent: number;
    good: number;
    inaccuracies: number;
    mistakes: number;
    blunders: number;
    takeBacks: number;
    longestCleanStreak: number;
  };
  mistakePatterns: string[];
  flagCounts: {
    hungPiece: number;
    missedMate: number;
    allowedMate: number;
    missedOpportunity: number;
  };
  style: ExplanationStyle;
  playerLevel?: string;
}

export interface ValidationContext {
  variant: PromptVariant;
  style: ExplanationStyle;
  allowedMoves: string[];
  allowedSquares: string[];
  allowedEvalsPawns: number[];
  allowedMates: number[];
}

export const SYSTEM_COACH_INSTRUCTIONS = [
  'You are a calm, friendly chess coach. Use ONLY the moves and facts given below. Never invent moves, evaluations or piece positions. Never suggest any move that is not listed. Explain in plain language and define any chess term you use. Simple style: 1-2 short sentences per field. Detailed style: up to 4 sentences per field. Reply with JSON only, exactly this shape:',
  '{ "whatWentWrong": string, "whyBestMoveIsBetter": string, "whereTheLineLeads": string, "lookForNextTime": string, "strategyTip": string }',
  'Use empty strings for fields that do not apply.',
].join('\n');

export const REVIEW_SUMMARY_INSTRUCTIONS = [
  'You are a calm, friendly chess coach. Use ONLY the counts and mistake patterns given below. Never invent chess moves, evaluations, or board positions. Explain in plain language and define any chess term you use. Keep the entire summary to 3-4 sentences total across both fields. Reply with JSON only, exactly this shape:',
  '{ "overview": string, "mainHabits": string }',
].join('\n');

function formatPawns(pawns: number, mate?: number | null): string {
  if (mate !== undefined && mate !== null) {
    if (mate === 0) return 'Mate';
    return mate > 0 ? `+M${mate}` : `-M${Math.abs(mate)}`;
  }
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function formatFlags(flags?: MoveFlags | null): string {
  if (!flags) return 'none';
  const active: string[] = [];
  if (flags.hungPiece) active.push('hung piece');
  if (flags.missedMate) active.push('missed mate');
  if (flags.allowedMate) active.push('allowed mate');
  if (flags.missedOpportunity) active.push('missed opportunity');
  return active.length > 0 ? active.join(', ') : 'none';
}

function extractSquaresFromMove(token: string): string[] {
  const matches = token.match(/[a-h][1-8]/g);
  return matches ? [...matches] : [];
}

/**
 * Derive the strict allowlist of moves, squares, evaluations, and mate counts
 * directly from the structured engine data sent to Gemini.
 */
export function buildValidationContext(
  data: MovePromptData,
): ValidationContext {
  const allowedMoves = new Set<string>();
  const allowedSquares = new Set<string>();
  const allowedEvals = new Set<number>();
  const allowedMates = new Set<number>();

  const addMove = (m?: string | null) => {
    if (!m) return;
    const trimmed = m.trim();
    if (!trimmed) return;
    allowedMoves.add(trimmed);
    for (const sq of extractSquaresFromMove(trimmed)) {
      allowedSquares.add(sq);
    }
  };

  if (data.threatTargetSquare) {
    allowedSquares.add(data.threatTargetSquare.toLowerCase());
  }

  // Threat variant must NEVER allow best move or alternatives so "Ask first" cannot leak them
  if (data.variant === 'threat') {
    addMove(data.threatMoveSan);
    addMove(data.threatMoveUci);
    if (data.mateBefore !== undefined && data.mateBefore !== null) {
      allowedMates.add(Math.abs(data.mateBefore));
    } else {
      allowedEvals.add(data.evalBeforePawns);
    }
    if (data.threatMateIn !== undefined && data.threatMateIn !== null) {
      allowedMates.add(Math.abs(data.threatMateIn));
    }

    return {
      variant: data.variant,
      style: data.style,
      allowedMoves: Array.from(allowedMoves),
      allowedSquares: Array.from(allowedSquares),
      allowedEvalsPawns: Array.from(allowedEvals),
      allowedMates: Array.from(allowedMates),
    };
  }

  addMove(data.myMoveSan);
  addMove(data.myMoveUci);
  addMove(data.bestMoveSan);
  addMove(data.bestMoveUci);
  addMove(data.threatMoveSan);
  addMove(data.threatMoveUci);

  for (const ply of (data.bestLineSan ?? []).slice(0, 6)) {
    addMove(ply);
  }

  for (const alt of (data.alternatives ?? []).slice(0, 2)) {
    addMove(alt.moveSan);
    addMove(alt.moveUci);
    if (alt.mate !== null) {
      allowedMates.add(Math.abs(alt.mate));
    } else {
      allowedEvals.add(alt.evalPawns);
    }
  }

  if (data.mateBefore !== undefined && data.mateBefore !== null) {
    allowedMates.add(Math.abs(data.mateBefore));
  } else {
    allowedEvals.add(data.evalBeforePawns);
  }

  if (data.evalAfterPawns !== undefined && data.evalAfterPawns !== null) {
    if (data.mateAfter !== undefined && data.mateAfter !== null) {
      allowedMates.add(Math.abs(data.mateAfter));
    } else {
      allowedEvals.add(data.evalAfterPawns);
      if (data.mateBefore === undefined || data.mateBefore === null) {
        const swing = Math.abs(data.evalBeforePawns - data.evalAfterPawns);
        allowedEvals.add(swing);
        allowedEvals.add(-swing);
      }
    }
  }

  if (data.threatMateIn !== undefined && data.threatMateIn !== null) {
    allowedMates.add(Math.abs(data.threatMateIn));
  }

  return {
    variant: data.variant,
    style: data.style,
    allowedMoves: Array.from(allowedMoves),
    allowedSquares: Array.from(allowedSquares),
    allowedEvalsPawns: Array.from(allowedEvals),
    allowedMates: Array.from(allowedMates),
  };
}

export function buildReviewSummaryValidationContext(
  style: ExplanationStyle,
): ValidationContext {
  return {
    variant: 'review-summary',
    style,
    allowedMoves: [],
    allowedSquares: [],
    allowedEvalsPawns: [],
    allowedMates: [],
  };
}

export function buildMovePrompt(data: MovePromptData): string {
  const level = data.playerLevel ?? 'beginner to intermediate';
  const styleLabel = data.style === 'detailed' ? 'Detailed' : 'Simple';
  const bestLine = (data.bestLineSan ?? []).slice(0, 6);
  const alts = (data.alternatives ?? []).slice(0, 2);

  const lines: string[] = [SYSTEM_COACH_INSTRUCTIONS, ''];

  if (data.variant === 'mistake') {
    lines.push(
      'TASK: Explain this inaccuracy/mistake/blunder/missed opportunity. Fill all five fields: whatWentWrong, whyBestMoveIsBetter, whereTheLineLeads, lookForNextTime, strategyTip.',
    );
  } else if (data.variant === 'best-move') {
    lines.push(
      'TASK: Explain the engine best move before the player moves. Fill whyBestMoveIsBetter, whereTheLineLeads, and strategyTip. Set whatWentWrong and lookForNextTime to "".',
    );
  } else if (data.variant === 'threat') {
    lines.push(
      'TASK: Describe only the opponent threat in "whatWentWrong" (do NOT suggest a reply move). Set whyBestMoveIsBetter, whereTheLineLeads, lookForNextTime, and strategyTip to "".',
    );
  } else if (data.variant === 'praise') {
    lines.push(
      'TASK: Write one short encouraging sentence in "whyBestMoveIsBetter" praising this Great/Best move. Set all other fields to "".',
    );
  }

  lines.push('', 'ENGINE FACTS (USE ONLY THESE):');
  lines.push(`- FEN before: ${data.fenBefore}`);
  lines.push(`- Game phase: ${data.gamePhase}`);
  lines.push(`- Explanation style: ${styleLabel}`);
  lines.push(`- Player level: ${level}`);
  lines.push(
    `- Evaluation before (pawns, player perspective): ${formatPawns(data.evalBeforePawns, data.mateBefore)}`,
  );

  // Threat variant intentionally omits best move, best line, and alternatives
  if (data.variant === 'threat') {
    lines.push(`- Opponent threat move (SAN): ${data.threatMoveSan ?? 'none'}`);
    if (data.threatTargetSquare) {
      lines.push(`- Threatened square: ${data.threatTargetSquare}`);
    }
    if (data.threatSummary) {
      lines.push(`- Engine threat fact: ${data.threatSummary}`);
    }
    return lines.join('\n');
  }

  if (data.myMoveSan) {
    lines.push(`- Player move (SAN): ${data.myMoveSan}`);
  }
  if (data.moveClass) {
    lines.push(`- Classification: ${data.moveClass}`);
  }
  if (data.evalAfterPawns !== undefined && data.evalAfterPawns !== null) {
    lines.push(
      `- Evaluation after (pawns, player perspective): ${formatPawns(data.evalAfterPawns, data.mateAfter)}`,
    );
  }
  if (data.bestMoveSan) {
    lines.push(`- Engine best move (SAN): ${data.bestMoveSan}`);
  }
  if (bestLine.length > 0) {
    lines.push(`- Best line (first 6 plies, SAN): ${bestLine.join(' ')}`);
  }
  if (alts.length > 0) {
    const formattedAlts = alts
      .map(
        (alt, idx) =>
          `${idx + 2}) ${alt.moveSan} (${formatPawns(alt.evalPawns, alt.mate)})`,
      )
      .join(', ');
    lines.push(`- Other engine options (2nd & 3rd): ${formattedAlts}`);
  } else {
    lines.push('- Other engine options (2nd & 3rd): none');
  }

  lines.push(`- Flags: ${formatFlags(data.flags)}`);
  lines.push(`- Detected tactical pattern: ${data.patternName ?? 'none'}`);
  lines.push(`- Opponent threat/refutation move (SAN): ${data.threatMoveSan ?? 'none'}`);

  return lines.join('\n');
}

export function buildReviewSummaryPrompt(data: ReviewSummaryPromptData): string {
  const level = data.playerLevel ?? 'beginner to intermediate';
  const styleLabel = data.style === 'detailed' ? 'Detailed' : 'Simple';
  const accuracyStr =
    data.accuracy !== null ? `${Math.round(data.accuracy)}%` : 'unknown';
  const patternsStr =
    data.mistakePatterns.length > 0 ? data.mistakePatterns.join(', ') : 'none';

  return [
    REVIEW_SUMMARY_INSTRUCTIONS,
    '',
    'GAME SUMMARY FACTS (USE ONLY THESE):',
    `- Result: ${data.resultMessage}`,
    `- Player level: ${level}`,
    `- Explanation style: ${styleLabel}`,
    `- Player moves analyzed: ${data.totalPlayerMoves}`,
    `- Average accuracy: ${accuracyStr}`,
    `- Brilliant moves: ${data.counts.brilliant}, Great moves: ${data.counts.great}, Best moves: ${data.counts.best}, Excellent moves: ${data.counts.excellent}, Good moves: ${data.counts.good}`,
    `- Inaccuracies: ${data.counts.inaccuracies}, Mistakes: ${data.counts.mistakes}, Blunders: ${data.counts.blunders}`,
    `- Longest clean streak: ${data.counts.longestCleanStreak}, Take-backs: ${data.counts.takeBacks}`,
    `- Detected mistake patterns: ${patternsStr}`,
    `- Flags observed: hung piece (${data.flagCounts.hungPiece}), missed mate (${data.flagCounts.missedMate}), allowed mate (${data.flagCounts.allowedMate}), missed opportunity (${data.flagCounts.missedOpportunity})`,
  ].join('\n');
}
