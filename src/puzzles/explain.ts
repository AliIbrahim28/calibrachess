import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { sharedGeminiClient } from '../ai/gemini';
import { extractMoveTokens } from '../ai/validate';
import { PIECE_NAMES, PIECE_VALUES } from '../chess/pieces';
import {
  truncateLineAtLimitAndTerminal,
} from '../coach/lineExtend';
import { detectPrimaryPattern, PATTERN_LABELS } from '../coach/patterns';
import type { ExplanationStyle } from '../coach/types';
import { cleanCommentary } from '../voice/cleanCommentary';
import { uciToSanInFen, type AnalyzeFenFn } from './checker';
import {
  getPrimaryTacticalTheme,
  getThemeInfo,
  SECONDARY_META_THEMES,
  type PuzzleThemeMeta,
} from './themes';
import type { PuzzleRecord, PuzzleSolveOutcome } from './types';

export interface PuzzleWrongAttemptInfo {
  /** FEN right before the user's first wrong move. */
  fenBefore: string;
  /** User's wrong move UCI. */
  wrongUci: string;
  /** User's wrong move SAN. */
  wrongSan: string;
  /** Engine refutation UCI after the wrong move (if available). */
  refutationUci: string | null;
  /** Engine refutation SAN after the wrong move (if available). */
  refutationSan: string | null;
  /** Refutation explanation built strictly from engine data. */
  refutationSentence: string;
}

export interface PuzzleLearningExplanation {
  puzzleId: string;
  themes: PuzzleThemeMeta[];
  primaryTheme: PuzzleThemeMeta;
  /** FEN after opponent's setup move (start of player's solution). */
  solutionBaseFen: string;
  solutionUci: string[];
  solutionSan: string[];
  solutionFens: string[];
  whyItWorks: string;
  wrongAttemptText: string | null;
  wrongRefutationArrow: {
    from: Square;
    to: Square;
    san: string;
  } | null;
  nextTimeTip: string;
  /** Full spoken + bubble summary (passed through cleanCommentary). */
  spokenSummary: string;
  /** Set of every chess move token allowed in Gemini rewrites. */
  allowedMoveTokens: string[];
  isGeminiEnhanced?: boolean;
}

const PUZZLE_GEMINI_CACHE_KEY = 'chess-coach-puzzle-gemini-cache-v1';
const MAX_PUZZLE_GEMINI_CACHE = 200;
const memoryCache = new Map<
  string,
  { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string }
>();

function loadPuzzleGeminiCache(
  key: string,
): { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string } | null {
  if (memoryCache.has(key)) return memoryCache.get(key)!;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUZZLE_GEMINI_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<
      string,
      { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string }
    >;
    const hit = parsed[key] ?? null;
    if (hit) memoryCache.set(key, hit);
    return hit;
  } catch {
    return null;
  }
}

function savePuzzleGeminiCache(
  key: string,
  val: { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string },
): void {
  memoryCache.set(key, val);
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(PUZZLE_GEMINI_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<
          string,
          { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string }
        >)
      : {};
    parsed[key] = val;
    const keys = Object.keys(parsed);
    if (keys.length > MAX_PUZZLE_GEMINI_CACHE) {
      delete parsed[keys[0]];
    }
    window.localStorage.setItem(
      PUZZLE_GEMINI_CACHE_KEY,
      JSON.stringify(parsed),
    );
  } catch {
    // Ignore storage errors
  }
}

/**
 * Analyzes the player's first wrong move with the analysis engine (lazily) to
 * build a strictly grounded refutation sentence without inventing any move.
 */
export async function computeWrongMoveRefutation(params: {
  fenBefore: string;
  wrongUci: string;
  wrongSan: string;
  puzzleRequiresMate: boolean;
  analyzeFen: AnalyzeFenFn | null;
}): Promise<PuzzleWrongAttemptInfo> {
  const { fenBefore, wrongUci, wrongSan, puzzleRequiresMate, analyzeFen } =
    params;

  let fenAfterWrong = fenBefore;
  try {
    const chess = new Chess(fenBefore);
    chess.move({
      from: wrongUci.slice(0, 2) as Square,
      to: wrongUci.slice(2, 4) as Square,
      promotion:
        wrongUci.length >= 5 ? (wrongUci[4] as PieceSymbol) : undefined,
    });
    fenAfterWrong = chess.fen();
  } catch {
    return {
      fenBefore,
      wrongUci,
      wrongSan,
      refutationUci: null,
      refutationSan: null,
      refutationSentence: `You tried ${wrongSan}. That misses the winning tactic in this position.`,
    };
  }

  let refutationUci: string | null = null;
  let refutationSan: string | null = null;
  let refutationSentence = puzzleRequiresMate
    ? `You tried ${wrongSan}. That fails because it misses the forced checkmate.`
    : `You tried ${wrongSan}. That fails because it lets your opponent defend the threat.`;

  if (analyzeFen) {
    try {
      const lines = await analyzeFen(fenAfterWrong, {
        depth: 12,
        multiPV: 1,
        timeoutMs: 2500,
      });
      const reply = lines?.[0];
      if (reply && reply.move && reply.move.length >= 4) {
        refutationUci = reply.move;
        refutationSan = uciToSanInFen(fenAfterWrong, reply.move);

        try {
          const afterChess = new Chess(fenAfterWrong);
          const oppMove = afterChess.move({
            from: reply.move.slice(0, 2) as Square,
            to: reply.move.slice(2, 4) as Square,
            promotion:
              reply.move.length >= 5
                ? (reply.move[4] as PieceSymbol)
                : undefined,
          });
          if (reply.mate !== null && reply.mate > 0) {
            refutationSentence = `You tried ${wrongSan}. That fails because your opponent replies ${refutationSan} and forces checkmate in ${reply.mate}.`;
          } else if (oppMove?.captured) {
            refutationSentence = `You tried ${wrongSan}. That fails because your opponent can reply ${refutationSan}, capturing your ${PIECE_NAMES[oppMove.captured]} on ${oppMove.to}.`;
          } else if (puzzleRequiresMate) {
            refutationSentence = `You tried ${wrongSan}. That fails because your opponent escapes with ${refutationSan}, missing the forced checkmate.`;
          } else {
            refutationSentence = `You tried ${wrongSan}. That fails because your opponent answers with ${refutationSan} and stays safe.`;
          }
        } catch {
          refutationSentence = `You tried ${wrongSan}. That fails because your opponent can reply ${refutationSan}.`;
        }
      }
    } catch {
      // Keep fallback sentence
    }
  }

  return {
    fenBefore,
    wrongUci,
    wrongSan,
    refutationUci,
    refutationSan,
    refutationSentence,
  };
}

/**
 * Pure rule-based "What to learn" builder using ONLY moves from the puzzle
 * solution, the player's wrong move, and the engine refutation.
 */
export function buildPuzzleLearningExplanation(params: {
  puzzle: PuzzleRecord;
  outcome: PuzzleSolveOutcome;
  style: ExplanationStyle;
  movesAhead: number;
  wrongAttempt?: PuzzleWrongAttemptInfo | null;
}): PuzzleLearningExplanation {
  const { puzzle, style, movesAhead, wrongAttempt = null } = params;

  // Compute position right after opponent's setup move (moves[0])
  const chess = new Chess(puzzle.fen);
  const setupUci = puzzle.moves[0];
  if (setupUci && setupUci.length >= 4) {
    try {
      chess.move({
        from: setupUci.slice(0, 2) as Square,
        to: setupUci.slice(2, 4) as Square,
        promotion:
          setupUci.length >= 5 ? (setupUci[4] as PieceSymbol) : undefined,
      });
    } catch {
      // Fallback to raw FEN
    }
  }

  const solutionBaseFen = chess.fen();
  const solverColor: Color = chess.turn();
  const solutionMovesUci = puzzle.moves.slice(1);
  const effectiveLimit = Math.max(solutionMovesUci.length, movesAhead);
  const truncated = truncateLineAtLimitAndTerminal(
    solutionBaseFen,
    solutionMovesUci,
    effectiveLimit,
  );

  // Inspect final position and material gain for rule-based "why it works"
  let netMaterialWon = 0;
  let biggestPieceWon: PieceSymbol | null = null;
  let biggestPieceVal = 0;
  let promotedTo: PieceSymbol | null = null;
  let endsInMate = false;
  let finalFen = solutionBaseFen;
  let firstMoveSan = truncated.san[0] ?? '';

  try {
    const sim = new Chess(solutionBaseFen);
    for (let i = 0; i < solutionMovesUci.length; i += 1) {
      const uci = solutionMovesUci[i];
      const moved = sim.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined,
      });
      if (!moved) break;
      if (i === 0) firstMoveSan = moved.san;
      if (moved.color === solverColor && moved.promotion) {
        promotedTo = moved.promotion;
      }
      if (moved.captured) {
        const val = PIECE_VALUES[moved.captured] ?? 0;
        if (moved.color === solverColor) {
          netMaterialWon += val;
          if (val > biggestPieceVal) {
            biggestPieceVal = val;
            biggestPieceWon = moved.captured;
          }
        } else {
          netMaterialWon -= val;
        }
      }
    }
    endsInMate = sim.isCheckmate();
    finalFen = sim.fen();
  } catch {
    // Keep defaults
  }

  // Distinct instructive themes (tactical first, max 4)
  const rawThemes = puzzle.themes.filter(Boolean);
  const tacticalFirst = [
    ...rawThemes.filter((t) => !SECONDARY_META_THEMES.has(t)),
    ...rawThemes.filter((t) => SECONDARY_META_THEMES.has(t)),
  ];
  const uniqueThemes: PuzzleThemeMeta[] = [];
  const seen = new Set<string>();
  for (const tag of tacticalFirst) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    uniqueThemes.push(getThemeInfo(tag));
    if (uniqueThemes.length >= 4) break;
  }
  const primaryTheme = getPrimaryTacticalTheme(puzzle.themes);

  // Detect pattern using existing src/coach/patterns.ts detector
  const opponentColor: Color = solverColor === 'w' ? 'b' : 'w';
  const detectedPattern = detectPrimaryPattern({
    fenAfter: finalFen,
    color: opponentColor,
    opponentReplyUci: solutionMovesUci[0] ?? null,
    flags: {
      allowedMate: endsInMate,
      missedMate: false,
      hungPiece: puzzle.themes.includes('hangingPiece'),
    },
  });

  // Rule-based "why it works" sentence
  let whyItWorks: string;
  if (endsInMate) {
    const mateLead =
      firstMoveSan
        ? `The coach suggests ${firstMoveSan}, which forces checkmate`
        : 'This sequence forces checkmate';
    whyItWorks =
      style === 'detailed'
        ? `${mateLead} because the opponent's king has no safe escape squares. ${primaryTheme.description}`
        : `${mateLead} by trapping the opponent's king.`;
  } else if (promotedTo) {
    whyItWorks = `The coach suggests ${firstMoveSan}, forcing a pawn promotion to a ${PIECE_NAMES[promotedTo]} for a decisive advantage.`;
  } else if (netMaterialWon >= 3 && biggestPieceWon) {
    const patternNote =
      detectedPattern && PATTERN_LABELS[detectedPattern]
        ? ` using a ${PATTERN_LABELS[detectedPattern].toLowerCase()}`
        : '';
    whyItWorks =
      style === 'detailed'
        ? `The coach suggests ${firstMoveSan}, which wins a ${PIECE_NAMES[biggestPieceWon]}${patternNote}. ${primaryTheme.description}`
        : `The coach suggests ${firstMoveSan}, winning a ${PIECE_NAMES[biggestPieceWon]}${patternNote}.`;
  } else if (netMaterialWon >= 1) {
    whyItWorks = `The coach suggests ${firstMoveSan}, winning material cleanly while keeping the initiative.`;
  } else if (detectedPattern && PATTERN_LABELS[detectedPattern]) {
    whyItWorks = `The coach suggests ${firstMoveSan}, exploiting a ${PATTERN_LABELS[detectedPattern].toLowerCase()} to take control.`;
  } else {
    whyItWorks = firstMoveSan
      ? `The coach suggests ${firstMoveSan}. ${primaryTheme.description}`
      : primaryTheme.description;
  }

  const wrongAttemptText = wrongAttempt
    ? cleanCommentary(wrongAttempt.refutationSentence)
    : null;

  const wrongRefutationArrow =
    wrongAttempt?.refutationUci &&
    wrongAttempt.refutationUci.length >= 4 &&
    wrongAttempt.refutationSan
      ? {
          from: wrongAttempt.refutationUci.slice(0, 2) as Square,
          to: wrongAttempt.refutationUci.slice(2, 4) as Square,
          san: wrongAttempt.refutationSan,
        }
      : null;

  const nextTimeTip = primaryTheme.nextTimeTip;

  const allowedSet = new Set<string>();
  for (const s of truncated.san) allowedSet.add(s);
  for (const u of truncated.uci) allowedSet.add(u);
  if (wrongAttempt) {
    allowedSet.add(wrongAttempt.wrongSan);
    allowedSet.add(wrongAttempt.wrongUci);
    if (wrongAttempt.refutationSan) allowedSet.add(wrongAttempt.refutationSan);
    if (wrongAttempt.refutationUci) allowedSet.add(wrongAttempt.refutationUci);
  }

  const spokenParts = [
    `${primaryTheme.name}: ${primaryTheme.description}`,
    whyItWorks,
    wrongAttemptText ?? '',
    `Next time: ${nextTimeTip}`,
  ].filter(Boolean);

  return {
    puzzleId: puzzle.id,
    themes: uniqueThemes,
    primaryTheme,
    solutionBaseFen,
    solutionUci: truncated.uci,
    solutionSan: truncated.san,
    solutionFens: truncated.fens,
    whyItWorks: cleanCommentary(whyItWorks),
    wrongAttemptText,
    wrongRefutationArrow,
    nextTimeTip: cleanCommentary(nextTimeTip),
    spokenSummary: cleanCommentary(spokenParts.join(' ')),
    allowedMoveTokens: [...allowedSet],
    isGeminiEnhanced: false,
  };
}

/**
 * Validates that Gemini's rewritten puzzle explanation contains ONLY allowed
 * chess moves (from the solution, wrong move, and engine refutation).
 */
export function validatePuzzleGeminiFields(
  fields: { whyItWorks?: unknown; wrongAttemptText?: unknown; nextTimeTip?: unknown },
  allowedMoveTokens: string[],
): { whyItWorks: string; wrongAttemptText: string; nextTimeTip: string } | null {
  const allowedNormalized = new Set(
    allowedMoveTokens.map((m) => m.replace(/[+#!?]+$/g, '').trim()),
  );

  const whyItWorks =
    typeof fields.whyItWorks === 'string' ? fields.whyItWorks.trim() : '';
  const wrongAttemptText =
    typeof fields.wrongAttemptText === 'string'
      ? fields.wrongAttemptText.trim()
      : '';
  const nextTimeTip =
    typeof fields.nextTimeTip === 'string' ? fields.nextTimeTip.trim() : '';

  if (!whyItWorks || whyItWorks.length > 420 || nextTimeTip.length > 260) {
    return null;
  }

  const combined = `${whyItWorks} ${wrongAttemptText} ${nextTimeTip}`;
  const tokens = extractMoveTokens(combined);
  for (const tok of tokens) {
    if (tok.isStandaloneSquare && tok.precededByLocationWord) {
      continue;
    }
    const clean = tok.normalized;
    if (!allowedNormalized.has(clean)) {
      console.debug(
        `[ChessCoach Puzzles Gemini] Rejected disallowed move token: ${tok.raw}`,
      );
      return null;
    }
  }

  return {
    whyItWorks: cleanCommentary(whyItWorks),
    wrongAttemptText: cleanCommentary(wrongAttemptText),
    nextTimeTip: cleanCommentary(nextTimeTip),
  };
}

/**
 * Optional non-blocking Gemini rewrite of a puzzle's "What to learn" explanation.
 * Template explanation always displays immediately first; this swaps in only if
 * Gemini is enabled, responds cleanly, and passes strict move-token validation.
 */
export async function rewritePuzzleExplanationWithGemini(
  base: PuzzleLearningExplanation,
  style: ExplanationStyle,
  signal?: AbortSignal,
): Promise<PuzzleLearningExplanation | null> {
  const status = sharedGeminiClient.getStatus();
  if (!status.isActive) return null;

  const cacheKey = `${base.puzzleId}|${style}|${status.config.model}|${base.wrongAttemptText ? 'w' : 'c'}`;
  const cached = loadPuzzleGeminiCache(cacheKey);
  if (cached) {
    return {
      ...base,
      whyItWorks: cached.whyItWorks,
      wrongAttemptText: base.wrongAttemptText
        ? cached.wrongAttemptText || base.wrongAttemptText
        : null,
      nextTimeTip: cached.nextTimeTip || base.nextTimeTip,
      isGeminiEnhanced: true,
    };
  }

  const prompt = [
    'You are a calm, friendly chess coach explaining a completed chess puzzle.',
    'Use ONLY the moves and facts given below. Never invent moves, squares, or pieces.',
    style === 'simple'
      ? 'Simple style: 1-2 short sentences per field.'
      : 'Detailed style: up to 3 short sentences per field.',
    'Reply with JSON only in this exact shape:',
    '{ "whyItWorks": string, "wrongAttemptText": string, "nextTimeTip": string }',
    '',
    `Theme: ${base.primaryTheme.name}. ${base.primaryTheme.description}`,
    `Solution line: ${base.solutionSan.join(' ')}`,
    `Allowed move tokens: ${base.allowedMoveTokens.join(', ')}`,
    `Draft why it works: ${base.whyItWorks}`,
    `Draft wrong move note: ${base.wrongAttemptText ?? '(none)'}`,
    `Draft next time tip: ${base.nextTimeTip}`,
  ].join('\n');

  const res = await sharedGeminiClient.request({
    prompt,
    channel: 'puzzle-explain',
    dedupeKey: cacheKey,
    maxOutputTokens: 360,
  });
  if (signal?.aborted) return null;
  if (!res.ok || !res.text) return null;

  try {
    const parsed = JSON.parse(res.text) as Record<string, unknown>;
    const validated = validatePuzzleGeminiFields(parsed, base.allowedMoveTokens);
    if (!validated) return null;

    savePuzzleGeminiCache(cacheKey, validated);
    return {
      ...base,
      whyItWorks: validated.whyItWorks,
      wrongAttemptText: base.wrongAttemptText
        ? validated.wrongAttemptText || base.wrongAttemptText
        : null,
      nextTimeTip: validated.nextTimeTip || base.nextTimeTip,
      isGeminiEnhanced: true,
    };
  } catch {
    return null;
  }
}
