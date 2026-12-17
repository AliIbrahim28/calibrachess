import { useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { GameMenu, MoreDots, type GameMenuItem } from './GameMenu';

export type PanelView = 'coach' | 'moves' | 'stats' | 'history' | 'settings';

const SEG_TABS: Array<{ id: PanelView; label: string }> = [
  { id: 'coach', label: 'Coach' },
  { id: 'moves', label: 'Moves' },
  { id: 'stats', label: 'Stats' },
];

interface PlayPanelProps {
  title: string;
  subtitle: string;
  /** Small fixed slot at the right of the title (accuracy, voice notice). */
  status?: ReactNode;
  /** Small buttons at the right of the title (sound switch). */
  tools?: ReactNode;
  view: PanelView;
  onViewChange: (view: PanelView) => void;
  /** Pane content by view. A pane is mounted the first time it is shown and then kept. */
  panes: Record<PanelView, () => ReactNode>;
  nav: {
    canBack: boolean;
    canForward: boolean;
    onFirst: () => void;
    onPrev: () => void;
    onNext: () => void;
    onLast: () => void;
  };
  hint: { enabled: boolean; onClick: () => void };
  bestMove: { enabled: boolean; onClick: () => void };
  menuItems: GameMenuItem[];
  /** Lesson step controls, shown above the footer on wide screens (Batch 4). */
  dock?: ReactNode;
}

/**
 * The Play side column: a fixed header (title + Coach/Moves/Stats), ONE
 * scrolling body, and a fixed footer (move arrows, Hint, Best move, more).
 * Panes stay mounted once opened and are hidden with the `hidden` attribute,
 * so switching tabs never reloads or re-measures anything.
 */
export function PlayPanel({
  title,
  subtitle,
  status = null,
  tools = null,
  view,
  onViewChange,
  panes,
  nav,
  hint,
  bestMove,
  menuItems,
  dock = null,
}: PlayPanelProps) {
  const [mounted, setMounted] = useState<Set<PanelView>>(() => new Set([view]));

  if (!mounted.has(view)) {
    const next = new Set(mounted);
    next.add(view);
    setMounted(next);
  }

  const views = Object.keys(panes) as PanelView[];

  return (
    <section className="ppanel" aria-label="Coach panel">
      <header className="ppanel__head">
        <div className="ppanel__title">
          <div className="ppanel__title-text">
            <h1>{title}</h1>
            <span>{subtitle}</span>
          </div>
          <div className="ppanel__status">
            {status}
            {tools}
          </div>
        </div>
        <div className="ppanel__seg" role="tablist" aria-label="Panel sections">
          {SEG_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`ppanel-tab-${tab.id}`}
              aria-selected={view === tab.id}
              aria-controls={`ppanel-pane-${tab.id}`}
              onClick={() => onViewChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      <div className="ppanel__body">
        {views.map((id) =>
          mounted.has(id) ? (
            <div
              key={id}
              id={`ppanel-pane-${id}`}
              className={`ppanel__pane ppanel__pane--${id}`}
              role={SEG_TABS.some((tab) => tab.id === id) ? 'tabpanel' : 'region'}
              aria-labelledby={SEG_TABS.some((tab) => tab.id === id) ? `ppanel-tab-${id}` : undefined}
              aria-label={SEG_TABS.some((tab) => tab.id === id) ? undefined : id === 'history' ? 'History' : 'Settings'}
              hidden={view !== id}
              tabIndex={-1}
            >
              {panes[id]()}
            </div>
          ) : null,
        )}
      </div>

      {dock && (
        <div className="ppanel__dock" role="region" aria-label="Coach lesson">
          {dock}
        </div>
      )}

      <footer className="ppanel__foot">
        <div className="ppanel__nav" role="group" aria-label="Move navigation">
          <button type="button" className="tool" aria-label="First move" disabled={!nav.canBack} onClick={nav.onFirst}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6v12M18 6l-7 6 7 6" /></svg>
          </button>
          <button type="button" className="tool" aria-label="Previous move" disabled={!nav.canBack} onClick={nav.onPrev}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
          <button type="button" className="tool" aria-label="Next move" disabled={!nav.canForward} onClick={nav.onNext}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
          <button type="button" className="tool" aria-label="Last move" disabled={!nav.canForward} onClick={nav.onLast}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6v12M6 6l7 6-7 6" /></svg>
          </button>
        </div>
        <div className="ppanel__acts">
          <Button variant="link" kbd="H" disabled={!hint.enabled} onClick={hint.onClick}>
            Hint
          </Button>
          <Button variant="link" kbd="B" disabled={!bestMove.enabled} onClick={bestMove.onClick}>
            Best move
          </Button>
          <GameMenu
            items={menuItems}
            placement="up"
            triggerLabel="Game menu"
            triggerContent={<MoreDots />}
          />
        </div>
      </footer>
    </section>
  );
}
