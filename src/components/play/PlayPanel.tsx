import { useEffect, useRef, useState, type ReactNode } from 'react';

export type PanelView = 'coach' | 'moves' | 'stats' | 'history' | 'settings';

const SEG_TABS: Array<{ id: PanelView; label: string }> = [
  { id: 'coach', label: 'Coach' },
  { id: 'moves', label: 'Moves' },
  { id: 'stats', label: 'Stats' },
];

export interface PanelMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}

interface PlayPanelProps {
  title: string;
  subtitle: string;
  /** Small fixed slot at the right of the title (accuracy, voice notice). */
  status?: ReactNode;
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
  menuItems: PanelMenuItem[];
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
  view,
  onViewChange,
  panes,
  nav,
  hint,
  bestMove,
  menuItems,
}: PlayPanelProps) {
  const [mounted, setMounted] = useState<Set<PanelView>>(() => new Set([view]));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  if (!mounted.has(view)) {
    const next = new Set(mounted);
    next.add(view);
    setMounted(next);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === 'Escape') setMenuOpen(false);
        return;
      }
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menuOpen]);

  const views = Object.keys(panes) as PanelView[];

  return (
    <section className="ppanel" aria-label="Coach panel">
      <header className="ppanel__head">
        <div className="ppanel__title">
          <div className="ppanel__title-text">
            <h1>{title}</h1>
            <span>{subtitle}</span>
          </div>
          <div className="ppanel__status">{status}</div>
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
          <button type="button" className="pbtn pbtn--link" disabled={!hint.enabled} onClick={hint.onClick}>
            Hint <kbd>H</kbd>
          </button>
          <button type="button" className="pbtn pbtn--link" disabled={!bestMove.enabled} onClick={bestMove.onClick}>
            Best move <kbd>B</kbd>
          </button>
          <div className="ppanel__menu" ref={menuRef}>
            <button
              type="button"
              className="tool"
              aria-label="More"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="6" cy="12" r="1.4" fill="currentColor" />
                <circle cx="12" cy="12" r="1.4" fill="currentColor" />
                <circle cx="18" cy="12" r="1.4" fill="currentColor" />
              </svg>
            </button>
            {menuOpen && (
              <div className="ppanel__menu-list" role="menu">
                {menuItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setMenuOpen(false);
                      item.onSelect();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
}
