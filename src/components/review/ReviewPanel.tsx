import { useState, type ReactNode } from 'react';
import { describeLcdEval } from '../play/evalLabel';
import { GameMenu, MoreDots, type GameMenuItem } from '../play/GameMenu';
import { NAV_ICON } from './reviewNavIcons';

export type ReviewPanelView = 'moments' | 'moves' | 'settings';

const TABS: Array<{ id: ReviewPanelView; label: string }> = [
  { id: 'moments', label: 'Moments' },
  { id: 'moves', label: 'Moves' },
  { id: 'settings', label: 'Settings' },
];

export interface ReviewNav {
  atStart: boolean;
  atEnd: boolean;
  canPrevMistake: boolean;
  canNextMistake: boolean;
  onStart: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEnd: () => void;
  onPrevMistake: () => void;
  onNextMistake: () => void;
}

export interface ReviewPlay {
  playing: boolean;
  disabled: boolean;
  label: string;
  onToggle: () => void;
}

interface ReviewPanelProps {
  kicker: string;
  title: string;
  subtitle: string;
  /** LCD eval reading for the move on the board, from White's side. */
  evalLabel: string | null;
  tools: ReactNode;
  view: ReviewPanelView;
  onViewChange: (view: ReviewPanelView) => void;
  panes: Record<ReviewPanelView, () => ReactNode>;
  nav: ReviewNav;
  play: ReviewPlay;
  menuItems: GameMenuItem[];
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}


/**
 * The Review side column, built like the Play and Puzzles panels: a fixed
 * header (game, opening, result and the LCD eval), one scrolling body with
 * Moments, Moves and Settings, and a fixed footer of move keys.
 */
export function ReviewPanel({
  kicker,
  title,
  subtitle,
  evalLabel,
  tools,
  view,
  onViewChange,
  panes,
  nav,
  play,
  menuItems,
}: ReviewPanelProps) {
  const [mounted, setMounted] = useState<Set<ReviewPanelView>>(() => new Set([view]));
  if (!mounted.has(view)) {
    const nextSet = new Set(mounted);
    nextSet.add(view);
    setMounted(nextSet);
  }

  return (
    <section className="ppanel ppanel--review" aria-label="Game review panel">
      <header className="ppanel__head">
        <div className="ppanel__title">
          <div className="ppanel__title-text">
            <span className="ppanel__kicker">{kicker}</span>
            <h1>{title}</h1>
            <span>{subtitle}</span>
          </div>
          <div className="ppanel__status">
            {evalLabel !== null && (
              <span className="lcd ppanel__clock" role="img" aria-label={`Evaluation: ${describeLcdEval(evalLabel)}`}>
                {evalLabel}
              </span>
            )}
            {tools}
          </div>
        </div>
        <div className="ppanel__seg" role="tablist" aria-label="Review sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`review-section-tab-${tab.id}`}
              aria-selected={view === tab.id}
              aria-controls={`review-pane-${tab.id}`}
              onClick={() => onViewChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <div className="ppanel__body">
        {TABS.map(({ id }) =>
          mounted.has(id) ? (
            <div
              key={id}
              id={`review-pane-${id}`}
              className={`ppanel__pane ppanel__pane--${id}`}
              role="tabpanel"
              aria-labelledby={`review-section-tab-${id}`}
              hidden={view !== id}
              tabIndex={-1}
            >
              {panes[id]()}
            </div>
          ) : null,
        )}
      </div>

      <footer className="ppanel__foot ppanel__foot--review">
        <div className="rnav" role="group" aria-label="Move through the game">
          <button id="review-start-btn" type="button" className="tool rnav__edge" aria-label="First move (Home)" title="First move (Home)" disabled={nav.atStart} onClick={nav.onStart}>
            <NavIcon d={NAV_ICON.start} />
          </button>
          <button id="review-prev-btn" type="button" className="tool" aria-label="Previous move (Left arrow)" title="Previous move (←)" disabled={nav.atStart} onClick={nav.onPrev}>
            <NavIcon d={NAV_ICON.prev} />
          </button>
          <button
            id="review-play-pause-btn"
            type="button"
            className="tool rnav__play"
            aria-label={play.label}
            title={`${play.label} (Space)`}
            aria-pressed={play.playing}
            disabled={play.disabled}
            onClick={play.onToggle}
          >
            <NavIcon d={play.playing ? NAV_ICON.pause : NAV_ICON.play} />
          </button>
          <button id="review-next-btn" type="button" className="tool" aria-label="Next move (Right arrow)" title="Next move (→)" disabled={nav.atEnd} onClick={nav.onNext}>
            <NavIcon d={NAV_ICON.next} />
          </button>
          <button id="review-end-btn" type="button" className="tool rnav__edge" aria-label="Last move (End)" title="Last move (End)" disabled={nav.atEnd} onClick={nav.onEnd}>
            <NavIcon d={NAV_ICON.end} />
          </button>
        </div>
        <div className="rnav rnav--mistakes">
          <div className="rnav__jump" role="group" aria-label="Jump between mistakes">
            <button id="review-prev-mistake-btn" type="button" className="tool" aria-label="Previous mistake (P)" title="Previous mistake (P)" disabled={!nav.canPrevMistake} onClick={nav.onPrevMistake}>
              <NavIcon d={NAV_ICON.prev} />
            </button>
            <span className="rnav__jump-label" aria-hidden="true">Mistakes</span>
            <button id="review-next-mistake-btn" type="button" className="tool" aria-label="Next mistake (N)" title="Next mistake (N)" disabled={!nav.canNextMistake} onClick={nav.onNextMistake}>
              <NavIcon d={NAV_ICON.next} />
            </button>
          </div>
          <GameMenu items={menuItems} placement="up" triggerLabel="Review menu" triggerContent={<MoreDots />} />
        </div>
      </footer>
    </section>
  );
}
