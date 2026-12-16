import type { PuzzleIndexJson, PuzzleLevelId, PuzzleRecord } from './types';

/**
 * Returns local calendar date key in YYYY-MM-DD format so the daily puzzle
 * stays identical all calendar day offline.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Deterministic 32-bit FNV-1a hash of a string.
 */
export function hashStringDeterministic(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministically chooses which level file holds today's Daily Puzzle
 * (prefers Easy/Medium/Hard when populated so the daily puzzle is approachable,
 * falling back to any non-empty level if running on a small fixture).
 */
export function selectDailyPuzzleLevel(
  index: PuzzleIndexJson,
  dateKey: string = getLocalDateKey(),
): PuzzleLevelId | null {
  const preferred: PuzzleLevelId[] = ['easy', 'medium', 'hard'];
  const nonEmptyPreferred = preferred.filter(
    (id) => (index.levels[id]?.count ?? 0) > 0,
  );
  const pool: PuzzleLevelId[] =
    nonEmptyPreferred.length > 0
      ? nonEmptyPreferred
      : (Object.keys(index.levels) as PuzzleLevelId[]).filter(
          (id) => (index.levels[id]?.count ?? 0) > 0,
        );

  if (pool.length === 0) return null;
  const h = hashStringDeterministic(`daily-level|${dateKey}`);
  return pool[h % pool.length];
}

/**
 * Deterministically picks one puzzle from a level array for the given calendar day.
 */
export function selectDailyPuzzleFromList(
  puzzles: PuzzleRecord[],
  dateKey: string = getLocalDateKey(),
): PuzzleRecord | null {
  if (puzzles.length === 0) return null;
  const sorted = [...puzzles].sort((a, b) => a.id.localeCompare(b.id));
  const h = hashStringDeterministic(`daily-puzzle|${dateKey}`);
  return sorted[h % sorted.length];
}
