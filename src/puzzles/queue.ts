import type { PuzzleLevelId, PuzzleSolveOutcome } from './types';

export const SPACED_STAGE_0_PUZZLES = 3;
export const SPACED_STAGE_1_PUZZLES = 10;
export const SPACED_STAGE_2_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
export const CLEAN_SOLVES_TO_GRADUATE = 2;

export interface FailedPuzzleEntry {
  puzzleId: string;
  level: PuzzleLevelId;
  /** 0 = come back after 3 puzzles, 1 = after 10 puzzles, 2 = after 3 days */
  stage: 0 | 1 | 2;
  /** Total puzzles seen count at which this puzzle becomes due (stages 0 & 1). */
  dueAtPuzzleCount: number;
  /** Epoch ms at which this puzzle becomes due (stage 2, or 0 for puzzle-count stages). */
  dueAtMs: number;
  /** Consecutive clean solves while in the spaced queue; 2 removes the puzzle. */
  cleanSolves: number;
  /** Number of times failed/skipped into this queue. */
  failCount: number;
  addedAtIso: string;
  lastReviewedIso: string;
}

export function isFailedEntryDue(
  entry: FailedPuzzleEntry,
  totalPuzzlesSeen: number,
  nowMs: number = Date.now(),
): boolean {
  if (entry.stage === 2) {
    return nowMs >= entry.dueAtMs;
  }
  return totalPuzzlesSeen >= entry.dueAtPuzzleCount;
}

export function getDueFailedPuzzles(
  queue: FailedPuzzleEntry[],
  totalPuzzlesSeen: number,
  nowMs: number = Date.now(),
): FailedPuzzleEntry[] {
  return queue
    .filter((entry) => isFailedEntryDue(entry, totalPuzzlesSeen, nowMs))
    .sort((a, b) => {
      if (a.stage !== b.stage) return a.stage - b.stage;
      return a.dueAtPuzzleCount - b.dueAtPuzzleCount;
    });
}

/**
 * Updates the spaced review queue after a puzzle result:
 * - Failed or solved-with-help (or repeatedly skipped) enters / resets to stage 0 (due after 3 puzzles).
 * - Solving clean advances the spaced schedule:
 *     stage 0 -> stage 1 (after 10 puzzles)
 *     stage 1 -> stage 2 (after 3 days)
 *   and removes the entry once cleanSolves reaches 2.
 */
export function updateSpacedReviewQueue(params: {
  queue: FailedPuzzleEntry[];
  puzzleId: string;
  level: PuzzleLevelId;
  outcome: PuzzleSolveOutcome;
  totalPuzzlesSeen: number;
  recentSkipCountForPuzzle?: number;
  nowMs?: number;
}): FailedPuzzleEntry[] {
  const {
    queue,
    puzzleId,
    level,
    outcome,
    totalPuzzlesSeen,
    recentSkipCountForPuzzle = 0,
    nowMs = Date.now(),
  } = params;

  const nowIso = new Date(nowMs).toISOString();
  const idx = queue.findIndex((e) => e.puzzleId === puzzleId);
  const existing = idx >= 0 ? queue[idx] : null;

  const shouldAddOrReset =
    outcome === 'failed' ||
    outcome === 'solved-help' ||
    (outcome === 'skipped' && recentSkipCountForPuzzle >= 2);

  if (shouldAddOrReset) {
    const nextEntry: FailedPuzzleEntry = {
      puzzleId,
      level,
      stage: 0,
      dueAtPuzzleCount: totalPuzzlesSeen + SPACED_STAGE_0_PUZZLES,
      dueAtMs: 0,
      cleanSolves: 0,
      failCount: (existing?.failCount ?? 0) + 1,
      addedAtIso: existing?.addedAtIso ?? nowIso,
      lastReviewedIso: nowIso,
    };
    if (idx >= 0) {
      const copy = [...queue];
      copy[idx] = nextEntry;
      return copy;
    }
    return [...queue, nextEntry];
  }

  if (outcome === 'solved-clean' && existing) {
    const nextClean = existing.cleanSolves + 1;
    if (nextClean >= CLEAN_SOLVES_TO_GRADUATE) {
      return queue.filter((e) => e.puzzleId !== puzzleId);
    }

    const nextStage: 0 | 1 | 2 = existing.stage === 0 ? 1 : 2;
    const nextEntry: FailedPuzzleEntry = {
      ...existing,
      stage: nextStage,
      cleanSolves: nextClean,
      dueAtPuzzleCount:
        nextStage === 1
          ? totalPuzzlesSeen + SPACED_STAGE_1_PUZZLES
          : totalPuzzlesSeen,
      dueAtMs: nextStage === 2 ? nowMs + SPACED_STAGE_2_MS : 0,
      lastReviewedIso: nowIso,
    };
    const copy = [...queue];
    copy[idx] = nextEntry;
    return copy;
  }

  return queue;
}
