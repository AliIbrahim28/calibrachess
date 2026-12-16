import type { PuzzleSolveOutcome } from './types';

export const DEFAULT_PUZZLE_RATING = 800;
export const MIN_PUZZLE_RATING = 400;
export const INITIAL_K_FACTOR = 40;
export const STANDARD_K_FACTOR = 24;
export const INITIAL_K_PUZZLE_COUNT = 20;

export interface PuzzleRatingUpdateInput {
  myRating: number;
  puzzleRating: number;
  outcome: PuzzleSolveOutcome;
  /** Number of hints used (0..3). Each hint reduces solve score by 0.1, floored at 0.3 for a solve. */
  hintsUsed: number;
  /** Number of previously rated puzzles completed (determines K = 40 vs 24). */
  ratedCountBefore: number;
}

export interface PuzzleRatingUpdateResult {
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  expectedScore: number;
  actualScore: number;
  kFactor: number;
}

export function computeExpectedPuzzleScore(
  myRating: number,
  puzzleRating: number,
): number {
  return 1 / (1 + 10 ** ((puzzleRating - myRating) / 400));
}

export function computeActualPuzzleScore(
  outcome: PuzzleSolveOutcome,
  hintsUsed: number,
): number | null {
  if (outcome === 'skipped') return null;
  if (outcome === 'failed') return 0;

  const base = outcome === 'solved-clean' ? 1.0 : 0.5;
  const penalty = Math.max(0, Math.floor(hintsUsed)) * 0.1;
  return Math.max(0.3, Number((base - penalty).toFixed(2)));
}

/**
 * Elo-style puzzle rating update:
 * - expected = 1 / (1 + 10^((puzzleRating - myRating) / 400))
 * - K = 40 for first 20 rated puzzles, then 24
 * - solved clean = 1.0, solved with help = 0.5, failed = 0, skipped = no change
 * - each hint reduces solve score by 0.1 (floored at 0.3 for any solve)
 * - rating never drops below 400
 */
export function computePuzzleRatingUpdate(
  input: PuzzleRatingUpdateInput,
): PuzzleRatingUpdateResult {
  const ratingBefore = Math.max(
    MIN_PUZZLE_RATING,
    Math.round(input.myRating || DEFAULT_PUZZLE_RATING),
  );
  const kFactor =
    input.ratedCountBefore < INITIAL_K_PUZZLE_COUNT
      ? INITIAL_K_FACTOR
      : STANDARD_K_FACTOR;
  const expectedScore = computeExpectedPuzzleScore(
    ratingBefore,
    input.puzzleRating,
  );
  const actualScore = computeActualPuzzleScore(input.outcome, input.hintsUsed);

  if (actualScore === null) {
    return {
      ratingBefore,
      ratingAfter: ratingBefore,
      delta: 0,
      expectedScore,
      actualScore: 0,
      kFactor,
    };
  }

  const rawNext = Math.round(ratingBefore + kFactor * (actualScore - expectedScore));
  const ratingAfter = Math.max(MIN_PUZZLE_RATING, rawNext);

  return {
    ratingBefore,
    ratingAfter,
    delta: ratingAfter - ratingBefore,
    expectedScore,
    actualScore,
    kFactor,
  };
}
