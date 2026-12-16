import type {
  GeminiExplanationFields,
  GeminiReviewSummaryFields,
  ValidationContext,
} from './prompts';

export const EVAL_TOLERANCE_PAWNS = 0.3;

export const FIELD_MAX_LENGTH_SIMPLE = 360;
export const FIELD_MAX_LENGTH_DETAILED = 760;
export const SUMMARY_FIELD_MAX_LENGTH = 560;
export const SUMMARY_TOTAL_MAX_LENGTH = 950;

export interface ValidationResult<T> {
  valid: boolean;
  value: T | null;
  reasons: string[];
}

const EXPLANATION_KEYS: (keyof GeminiExplanationFields)[] = [
  'whatWentWrong',
  'whyBestMoveIsBetter',
  'whereTheLineLeads',
  'lookForNextTime',
  'strategyTip',
];

const SUMMARY_KEYS: (keyof GeminiReviewSummaryFields)[] = [
  'overview',
  'mainHabits',
];

/**
 * Strip markdown JSON fences if the model wrapped its reply, then parse JSON strictly.
 */
export function parseGeminiJson(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (candidate.startsWith('```')) {
    candidate = candidate
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeMoveToken(token: string): string {
  let t = token.trim();
  // Normalize castling zeros to O
  t = t.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O');
  // Strip trailing check/mate/annotation punctuation
  t = t.replace(/[+#!?]+$/, '');
  // Normalize hyphenated long coordinate moves (e2-e4 -> e2e4)
  if (/^[a-h][1-8]-[a-h][1-8][qrbnQRBN]?$/.test(t)) {
    t = t.replace('-', '').toLowerCase();
  } else if (/^[a-h][1-8][a-h][1-8][qrbnQRBN]?$/.test(t)) {
    t = t.toLowerCase();
  }
  return t;
}

export interface ExtractedMoveToken {
  raw: string;
  normalized: string;
  isStandaloneSquare: boolean;
  precededByLocationWord: boolean;
}

const LOCATION_PRECEDING_RE =
  /\b(?:on|at|from|square|squares|file|rank|diagonal|protect|protects|protecting|defend|defends|defending|guard|guards|guarding|attack|attacks|attacking|target|targets|targeting|control|controls|controlling|occupy|occupies|weakens|weakening)\s+(?:the\s+)?$/i;

/**
 * Extract every chess move-looking token from prose:
 * - Castling (O-O, O-O-O, 0-0, 0-0-0)
 * - Piece SAN (Nf3, Qxd5, Raxd1+, Qh4#, Nbd2, Bb5+)
 * - Pawn captures (exd5, gxh5+, axb8=Q)
 * - Promotions (e8=Q, a1=N+)
 * - Long coordinate / UCI forms (e2e4, e2-e4, e7e8q)
 * - Standalone pawn pushes / squares (e4, d5, g4, h4+)
 */
export function extractMoveTokens(text: string): ExtractedMoveToken[] {
  const results: ExtractedMoveToken[] = [];
  const pattern =
    /\b(?:(?:O-O-O|O-O|0-0-0|0-0)[+#]?|[a-h][1-8]-?[a-h][1-8][qrbnQRBN]?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|[a-h]x[a-h][1-8](?:=[QRBN])?[+#]?|[a-h][18]=[QRBN][+#]?|[a-h][1-8][+#]?)\b/g;

  let match: RegExpExecArray | null = pattern.exec(text);
  while (match !== null) {
    const raw = match[0];
    const startIdx = match.index;
    const prefix = text.slice(Math.max(0, startIdx - 28), startIdx);
    const isStandaloneSquare = /^[a-h][1-8]$/.test(raw);
    const precededByLocationWord =
      isStandaloneSquare && LOCATION_PRECEDING_RE.test(prefix);

    results.push({
      raw,
      normalized: normalizeMoveToken(raw),
      isStandaloneSquare,
      precededByLocationWord,
    });

    match = pattern.exec(text);
  }

  return results;
}

export interface ExtractedEvalNumber {
  raw: string;
  pawns: number;
}

/**
 * Extract signed evaluation numbers (+1.5, -3.2) and explicit pawn magnitudes ("2.5 pawns").
 */
export function extractEvalNumbers(text: string): ExtractedEvalNumber[] {
  const results: ExtractedEvalNumber[] = [];

  // Signed evaluation numbers like +1.4, -2.5, +0.0 (avoiding hyphenated words like "well-balanced" or "1-2")
  const signedRe = /(?:^|[\s([:])([+-]\d+(?:\.\d+)?)(?=$|[\s.,;:)\]])/g;
  let m: RegExpExecArray | null = signedRe.exec(text);
  while (m !== null) {
    const num = Number.parseFloat(m[1]);
    if (Number.isFinite(num)) {
      results.push({ raw: m[1], pawns: num });
    }
    m = signedRe.exec(text);
  }

  // Explicit "X pawns" / "X.Y pawn" numbers (skipping ones already captured with a sign)
  const pawnRe = /(?:^|[\s(])(\d+(?:\.\d+)?)\s+pawns?\b/gi;
  m = pawnRe.exec(text);
  while (m !== null) {
    const num = Number.parseFloat(m[1]);
    if (Number.isFinite(num)) {
      results.push({ raw: `${m[1]} pawns`, pawns: num });
    }
    m = pawnRe.exec(text);
  }

  return results;
}

export function extractMateNumbers(text: string): number[] {
  const mates: number[] = [];
  const re = /(?:[+-]?M(\d+)\b|\bmate\s+in\s+(\d+)\b)/gi;
  let m: RegExpExecArray | null = re.exec(text);
  while (m !== null) {
    const rawNum = m[1] ?? m[2];
    const parsed = Number.parseInt(rawNum, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      mates.push(parsed);
    }
    m = re.exec(text);
  }
  return mates;
}

function validateTextField(
  fieldName: string,
  text: string,
  context: ValidationContext,
  allowedMoveSet: Set<string>,
  allowedSquareSet: Set<string>,
  maxLength: number,
): string[] {
  const reasons: string[] = [];

  if (text.length > maxLength) {
    reasons.push(
      `Field "${fieldName}" exceeded max length (${text.length} > ${maxLength}).`,
    );
  }

  // 1. Validate every move-looking token against the allowed set
  const tokens = extractMoveTokens(text);
  for (const token of tokens) {
    if (allowedMoveSet.has(token.normalized)) {
      continue;
    }
    if (
      token.isStandaloneSquare &&
      token.precededByLocationWord &&
      allowedSquareSet.has(token.normalized.toLowerCase())
    ) {
      continue;
    }
    reasons.push(
      `Field "${fieldName}" mentioned disallowed move "${token.raw}".`,
    );
  }

  // 2. Validate evaluation numbers (within ±0.3 pawns of real evaluations/swings)
  const evals = extractEvalNumbers(text);
  for (const ev of evals) {
    if (context.allowedEvalsPawns.length === 0) {
      reasons.push(
        `Field "${fieldName}" mentioned evaluation "${ev.raw}" when none was provided.`,
      );
      continue;
    }
    const matchesAllowed = context.allowedEvalsPawns.some(
      (allowed) => Math.abs(ev.pawns - allowed) <= EVAL_TOLERANCE_PAWNS + 1e-6,
    );
    if (!matchesAllowed) {
      reasons.push(
        `Field "${fieldName}" mentioned inaccurate evaluation "${ev.raw}".`,
      );
    }
  }

  // 3. Validate mate-in-N references
  const mates = extractMateNumbers(text);
  for (const mateNum of mates) {
    if (!context.allowedMates.includes(mateNum)) {
      reasons.push(
        `Field "${fieldName}" mentioned invalid mate in ${mateNum}.`,
      );
    }
  }

  return reasons;
}

function logRejected(reasons: string[]): void {
  console.debug('[ChessCoach Gemini] Rejected response:', reasons.join(' '));
}

export function validateMoveExplanationResponse(
  rawText: string,
  context: ValidationContext,
): ValidationResult<GeminiExplanationFields> {
  const parsed = parseGeminiJson(rawText);
  if (!parsed) {
    const reasons = ['Malformed or non-object JSON response.'];
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  const record = parsed as Record<string, unknown>;
  const reasons: string[] = [];

  for (const key of EXPLANATION_KEYS) {
    if (typeof record[key] !== 'string') {
      reasons.push(`Missing or non-string field "${key}".`);
    }
  }

  if (reasons.length > 0) {
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  const allowedMoveSet = new Set(
    context.allowedMoves.map((m) => normalizeMoveToken(m)),
  );
  const allowedSquareSet = new Set(
    context.allowedSquares.map((sq) => sq.toLowerCase()),
  );
  const maxLength =
    context.style === 'detailed'
      ? FIELD_MAX_LENGTH_DETAILED
      : FIELD_MAX_LENGTH_SIMPLE;

  const cleaned: GeminiExplanationFields = {
    whatWentWrong: (record.whatWentWrong as string).trim(),
    whyBestMoveIsBetter: (record.whyBestMoveIsBetter as string).trim(),
    whereTheLineLeads: (record.whereTheLineLeads as string).trim(),
    lookForNextTime: (record.lookForNextTime as string).trim(),
    strategyTip: (record.strategyTip as string).trim(),
  };

  for (const key of EXPLANATION_KEYS) {
    const val = cleaned[key];
    if (!val) continue;
    reasons.push(
      ...validateTextField(
        key,
        val,
        context,
        allowedMoveSet,
        allowedSquareSet,
        maxLength,
      ),
    );
  }

  const hasAnyContent = EXPLANATION_KEYS.some((k) => cleaned[k].length > 0);
  if (!hasAnyContent) {
    reasons.push('All explanation fields were empty.');
  }

  if (reasons.length > 0) {
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  return { valid: true, value: cleaned, reasons: [] };
}

export function validateReviewSummaryResponse(
  rawText: string,
  context: ValidationContext,
): ValidationResult<GeminiReviewSummaryFields> {
  const parsed = parseGeminiJson(rawText);
  if (!parsed) {
    const reasons = ['Malformed or non-object JSON review summary response.'];
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  const record = parsed as Record<string, unknown>;
  const reasons: string[] = [];

  for (const key of SUMMARY_KEYS) {
    if (typeof record[key] !== 'string') {
      reasons.push(`Missing or non-string summary field "${key}".`);
    }
  }

  if (reasons.length > 0) {
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  const cleaned: GeminiReviewSummaryFields = {
    overview: (record.overview as string).trim(),
    mainHabits: (record.mainHabits as string).trim(),
  };

  if (!cleaned.overview && !cleaned.mainHabits) {
    reasons.push('Review summary fields were empty.');
  }

  if (cleaned.overview.length + cleaned.mainHabits.length > SUMMARY_TOTAL_MAX_LENGTH) {
    reasons.push('Review summary exceeded total character limit.');
  }

  const emptyMoves = new Set<string>();
  const emptySquares = new Set<string>();

  for (const key of SUMMARY_KEYS) {
    const val = cleaned[key];
    if (!val) continue;
    reasons.push(
      ...validateTextField(
        key,
        val,
        context,
        emptyMoves,
        emptySquares,
        SUMMARY_FIELD_MAX_LENGTH,
      ),
    );
  }

  if (reasons.length > 0) {
    logRejected(reasons);
    return { valid: false, value: null, reasons };
  }

  return { valid: true, value: cleaned, reasons: [] };
}
