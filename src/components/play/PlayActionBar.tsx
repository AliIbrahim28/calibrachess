import type { ReactNode } from 'react';

interface BarAction {
  enabled: boolean;
  onClick: () => void;
}

interface PlayActionBarProps {
  hint: BarAction;
  takeBack: BarAction;
  bestMove: BarAction;
  /** The game menu, opened from the last slot. */
  more: ReactNode;
}

/** Fixed phone action bar: Hint, Take back, Best move, More. */
export function PlayActionBar({ hint, takeBack, bestMove, more }: PlayActionBarProps) {
  return (
    <nav className="pbar" aria-label="Game actions">
      <button type="button" className="pbar__btn" disabled={!hint.enabled} onClick={hint.onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
        </svg>
        <span>Hint</span>
      </button>
      <button type="button" className="pbar__btn" disabled={!takeBack.enabled} onClick={takeBack.onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5v5h5M4.6 14a8 8 0 1 0 1.9-8.3L4 10" />
        </svg>
        <span>Take back</span>
      </button>
      <button type="button" className="pbar__btn" disabled={!bestMove.enabled} onClick={bestMove.onClick}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />
        </svg>
        <span>Best move</span>
      </button>
      {more}
    </nav>
  );
}
