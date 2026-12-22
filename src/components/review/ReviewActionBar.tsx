import type { ReactNode } from 'react';
import type { ReviewNav, ReviewPlay } from './ReviewPanel';
import { NAV_ICON } from './reviewNavIcons';

interface ReviewActionBarProps {
  nav: Pick<ReviewNav, 'atStart' | 'atEnd' | 'onPrev' | 'onNext'>;
  play: ReviewPlay;
  more: ReactNode;
}

/** Fixed phone action bar for Review: Prev, Play or Pause, Next, More. */
export function ReviewActionBar({ nav, play, more }: ReviewActionBarProps) {
  return (
    <nav className="pbar" aria-label="Review actions">
      <button type="button" className="pbar__btn" disabled={nav.atStart} onClick={nav.onPrev}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={NAV_ICON.prev} />
        </svg>
        <span>Prev</span>
      </button>
      <button
        type="button"
        className={`pbar__btn ${play.playing ? '' : 'pbar__btn--primary'}`}
        disabled={play.disabled}
        aria-pressed={play.playing}
        onClick={play.onToggle}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={play.playing ? NAV_ICON.pause : NAV_ICON.play} />
        </svg>
        <span>{play.playing ? 'Pause' : 'Coach'}</span>
      </button>
      <button type="button" className="pbar__btn" disabled={nav.atEnd} onClick={nav.onNext}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={NAV_ICON.next} />
        </svg>
        <span>Next</span>
      </button>
      {more}
    </nav>
  );
}
