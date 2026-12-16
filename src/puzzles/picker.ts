import type { PuzzleProgress } from './progress';
import { SECONDARY_META_THEMES } from './themes';
import {
  getPuzzleLevelForRating,
  type PuzzleLevelId,
  type PuzzleRecord,
  type PuzzleSelectableLevel,
} from './types';

export const RECENT_REPEAT_WINDOW = 30;
export const AUTO_RATING_BAND = 100;
export const WEAK_THEME_PREFERENCE_RATE = 0.4;

export interface PickNextPuzzleInput {
  pool: PuzzleRecord[];
  level: PuzzleSelectableLevel;
  myRating: number;
  themeFilter: string;
  progress: PuzzleProgress;
  /** IDs already shown during the current session (also avoided). */
  sessionSeenIds?: string[];
  /** Injectable RNG (0..1) for deterministic unit testing. */
  rng?: () => number;
}

export interface PickNextPuzzleResult {
  puzzle: PuzzleRecord | null;
  reshuffledNotice: string | null;
}

/**
 * Returns the target level file(s) needed to pick puzzles for a given level choice.
 * In Auto mode, loads the level matching `myRating` plus adjacent boundary level
 * when within 120 rating points of a level border.
 */
export function getLevelsNeededForSelection(
  level: PuzzleSelectableLevel,
  myRating: number,
): PuzzleLevelId[] {
  if (level !== 'auto') return [level];

  const primary = getPuzzleLevelForRating(myRating);
  const order: PuzzleLevelId[] = [
    'beginner',
    'easy',
    'medium',
    'hard',
    'expert',
    'master',
  ];
  const idx = order.indexOf(primary);
  const needed = new Set<PuzzleLevelId>([primary]);

  if (idx > 0) {
    const lowBorder =
      primary === 'easy'
        ? 900
        : primary === 'medium'
          ? 1200
          : primary === 'hard'
            ? 1600
            : primary === 'expert'
              ? 2000
              : 2400;
    if (myRating - lowBorder <= 120) {
      needed.add(order[idx - 1]);
    }
  }
  if (idx < order.length - 1) {
    const highBorder =
      primary === 'beginner'
        ? 900
        : primary === 'easy'
          ? 1200
          : primary === 'medium'
            ? 1600
            : primary === 'hard'
              ? 2000
              : 2400;
    if (highBorder - myRating <= 120) {
      needed.add(order[idx + 1]);
    }
  }

  return [...needed];
}

export function getWeakThemesForPicker(progress: PuzzleProgress): string[] {
  return Object.entries(progress.themeStats)
    .filter(([t, st]) => st.attempts >= 2 && !SECONDARY_META_THEMES.has(t))
    .map(([theme, st]) => ({
      theme,
      acc: (st.solvedClean + st.solvedHelp) / st.attempts,
      attempts: st.attempts,
    }))
    .filter((x) => x.acc < 0.78)
    .sort((a, b) => a.acc - b.acc || b.attempts - a.attempts)
    .slice(0, 6)
    .map((x) => x.theme);
}

/**
 * Picks the next puzzle respecting:
 * - Theme filter (if chosen)
 * - Auto mode: rating within ±100 of myRating (widening gracefully if sparse)
 * - Avoids puzzles seen in the last 30 puzzles
 * - Prefers puzzles not previously solved clean when other options exist
 * - In Auto mode (without a manual theme filter), prefers weak themes ~40% of the time
 * - In manual levels, emits "You finished this level, starting over" when the pool resets
 */
export function pickNextPuzzle(
  input: PickNextPuzzleInput,
): PickNextPuzzleResult {
  const {
    pool,
    level,
    myRating,
    themeFilter,
    progress,
    sessionSeenIds = [],
    rng = Math.random,
  } = input;

  if (pool.length === 0) {
    return { puzzle: null, reshuffledNotice: null };
  }

  const trimmedTheme = themeFilter.trim();
  const basePool = trimmedTheme
    ? pool.filter((p) => p.themes.includes(trimmedTheme))
    : pool;

  if (basePool.length === 0) {
    return { puzzle: null, reshuffledNotice: null };
  }

  // Recent window of last 30 puzzle IDs (history + current session)
  const recentIds = new Set<string>([
    ...progress.history.slice(-RECENT_REPEAT_WINDOW).map((h) => h.puzzleId),
    ...sessionSeenIds.slice(-RECENT_REPEAT_WINDOW),
  ]);
  const lastImmediateId =
    sessionSeenIds[sessionSeenIds.length - 1] ??
    progress.history[progress.history.length - 1]?.puzzleId ??
    null;

  const isSolvedClean = (p: PuzzleRecord) =>
    progress.solved[p.id]?.result === 'solved-clean';

  // Narrow by rating window in Auto mode (±100, expanding to ±200, ±400, then all)
  let rangedPool = basePool;
  if (level === 'auto') {
    for (const band of [AUTO_RATING_BAND, 200, 400]) {
      const inBand = basePool.filter(
        (p) => Math.abs(p.rating - myRating) <= band,
      );
      if (inBand.length > 0) {
        rangedPool = inBand;
        break;
      }
    }
  }

  // Step 1: Not seen in last 30 AND not solved clean before
  let candidates = rangedPool.filter(
    (p) => !recentIds.has(p.id) && !isSolvedClean(p),
  );
  let reshuffledNotice: string | null = null;

  // Step 2: Not seen in last 30 (even if previously solved clean)
  if (candidates.length === 0) {
    const unseenRecent = rangedPool.filter((p) => !recentIds.has(p.id));
    if (unseenRecent.length > 0) {
      candidates = unseenRecent;
      if (level !== 'auto' && rangedPool.every(isSolvedClean)) {
        reshuffledNotice = 'You finished this level, starting over.';
      }
    }
  }

  // Step 3: Pool exhausted -> reshuffle (still avoiding immediate back-to-back repeat if > 1 puzzle)
  if (candidates.length === 0) {
    const nonImmediate = rangedPool.filter((p) => p.id !== lastImmediateId);
    candidates = nonImmediate.length > 0 ? nonImmediate : rangedPool;
    if (level !== 'auto') {
      reshuffledNotice = 'You finished this level, starting over.';
    }
  }

  // Step 4: Weak-theme preference (~40% of the time in Auto mode when no manual theme filter is set)
  if (level === 'auto' && !trimmedTheme) {
    const weakThemes = getWeakThemesForPicker(progress);
    if (weakThemes.length > 0 && rng() < WEAK_THEME_PREFERENCE_RATE) {
      const weakSet = new Set(weakThemes);
      const weakCandidates = candidates.filter((p) =>
        p.themes.some((t) => weakSet.has(t)),
      );
      if (weakCandidates.length > 0) {
        candidates = weakCandidates;
      }
    }
  }

  const pickIdx = Math.min(
    candidates.length - 1,
    Math.floor(rng() * candidates.length),
  );
  return {
    puzzle: candidates[pickIdx] ?? null,
    reshuffledNotice,
  };
}
