import { useState } from 'react';
import { Icon } from './Icons';

export const REVIEW_LEGEND_STORAGE_KEY = 'chess-coach-review-legend-open-v1';

function loadLegendOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(REVIEW_LEGEND_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return true;
  } catch {
    return true;
  }
}

function saveLegendOpen(open: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REVIEW_LEGEND_STORAGE_KEY, String(open));
  } catch {
    // Ignore storage errors
  }
}

export function ReviewArrowLegend() {
  const [open, setOpen] = useState<boolean>(loadLegendOpen);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      saveLegendOpen(next);
      return next;
    });
  };

  return (
    <div
      id="review-arrow-legend"
      className="review-arrow-legend"
      role="region"
      aria-label="Board arrow legend"
    >
      <button
        id="review-legend-toggle-btn"
        type="button"
        className="review-arrow-legend__toggle"
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} />
        <span>Arrows</span>
      </button>

      {open && (
        <div className="review-arrow-legend__items">
          <span className="review-arrow-legend__item">
            <svg
              width={20}
              height={12}
              viewBox="0 0 24 12"
              fill="none"
              aria-hidden="true"
            >
              <line
                x1="2"
                y1="6"
                x2="16"
                y2="6"
                stroke="var(--played-outline)"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <line
                x1="2"
                y1="6"
                x2="16"
                y2="6"
                stroke="var(--played)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <polygon
                points="22,6 15,2 15,10"
                fill="var(--played)"
                stroke="var(--played-outline)"
                strokeWidth="0.9"
                strokeLinejoin="round"
              />
            </svg>
            <span>Played in the game</span>
          </span>

          <span className="review-arrow-legend__item">
            <svg
              width={20}
              height={12}
              viewBox="0 0 24 12"
              fill="none"
              aria-hidden="true"
            >
              <line
                x1="2"
                y1="6"
                x2="16"
                y2="6"
                stroke="var(--class-best)"
                strokeWidth="2.5"
                strokeDasharray="4 2.5"
              />
              <polygon points="22,6 15,2 15,10" fill="var(--class-best)" />
            </svg>
            <span>Coach suggests</span>
          </span>

          <span className="review-arrow-legend__item">
            <svg
              width={20}
              height={12}
              viewBox="0 0 24 12"
              fill="none"
              aria-hidden="true"
            >
              <line
                x1="2"
                y1="6"
                x2="16"
                y2="6"
                stroke="var(--class-blunder)"
                strokeWidth="2.5"
                strokeDasharray="4 2.5"
              />
              <polygon points="22,6 15,2 15,10" fill="var(--class-blunder)" />
            </svg>
            <span>Threat</span>
          </span>
        </div>
      )}
    </div>
  );
}
