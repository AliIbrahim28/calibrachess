/** Small display helpers for the Puzzles panel header (Batch 3 P8). */

export type PuzzlePhaseForTitle =
  | 'loading'
  | 'error'
  | 'empty'
  | 'setup-move'
  | 'solving'
  | 'checking'
  | 'opponent-reply'
  | 'finished'
  | 'run-ended';

/** Rush clock as m:ss, rounded up, never negative. */
export function formatRushClock(totalSec: number): string {
  const clamped = Number.isFinite(totalSec) ? Math.max(0, Math.ceil(totalSec)) : 0;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/** The big header word for where the puzzle stands. */
export function puzzleStatusTitle(
  phase: PuzzlePhaseForTitle,
  solver: 'w' | 'b',
  outcome: 'solved-clean' | 'solved-help' | 'failed' | 'skipped' | null,
): string {
  switch (phase) {
    case 'loading':
      return 'Loading';
    case 'error':
      return 'Couldn’t load';
    case 'empty':
      return 'No puzzles';
    case 'setup-move':
    case 'opponent-reply':
      return 'Watch';
    case 'checking':
      return 'Checking';
    case 'run-ended':
      return 'Run over';
    case 'finished':
      if (outcome === 'failed') return 'Solution';
      if (outcome === 'skipped') return 'Skipped';
      return 'Solved';
    default:
      return solver === 'w' ? 'White to move' : 'Black to move';
  }
}
