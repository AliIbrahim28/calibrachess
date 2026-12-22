import type { ReactNode } from 'react';

interface BarKey {
  enabled: boolean;
  onClick: () => void;
}

interface PuzzleActionBarProps {
  hint: BarKey & { level: number };
  solution: BarKey;
  /** Skip while solving; Next once the puzzle is over. */
  advance: BarKey & { mode: 'skip' | 'next' };
  more: ReactNode;
}

/** Fixed phone action bar for Puzzles: Hint, Solution, Skip or Next, More. */
export function PuzzleActionBar({ hint, solution, advance, more }: PuzzleActionBarProps) {
  return (
    <nav className="pbar" aria-label="Puzzle actions">
      <button type="button" className="pbar__btn" disabled={!hint.enabled} onClick={hint.onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
        </svg>
        <span>{hint.level > 0 ? `Hint ${hint.level}/3` : 'Hint'}</span>
      </button>
      <button type="button" className="pbar__btn" disabled={!solution.enabled} onClick={solution.onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <span>Solution</span>
      </button>
      <button
        type="button"
        className={`pbar__btn ${advance.mode === 'next' && advance.enabled ? 'pbar__btn--primary' : ''}`}
        disabled={!advance.enabled}
        onClick={advance.onClick}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {advance.mode === 'next' ? <path d="M9 6l6 6-6 6" /> : <path d="M5 5l8 7-8 7zM16 5v14" />}
        </svg>
        <span>{advance.mode === 'next' ? 'Next' : 'Skip'}</span>
      </button>
      {more}
    </nav>
  );
}
