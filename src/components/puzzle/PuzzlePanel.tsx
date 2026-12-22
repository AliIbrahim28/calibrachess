import { useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { GameMenu, MoreDots, type GameMenuItem } from '../play/GameMenu';

export type PuzzlePanelView = 'coach' | 'settings';

const TABS: Array<{ id: PuzzlePanelView; label: string }> = [
  { id: 'coach', label: 'Coach' },
  { id: 'settings', label: 'Settings' },
];

interface PanelKey {
  enabled: boolean;
  onClick: () => void;
}

interface PuzzlePanelProps {
  kicker: string;
  title: string;
  subtitle: string;
  /** Big LCD window in the header (rush clock or streak count). */
  lcd: { value: string; label: string; warn?: boolean } | null;
  /** Bumps on each rush time penalty; shows a short "-10s" mark. */
  penaltyNonce?: number;
  tools: ReactNode;
  view: PuzzlePanelView;
  onViewChange: (view: PuzzlePanelView) => void;
  panes: Record<PuzzlePanelView, () => ReactNode>;
  hint: PanelKey & { level: number };
  solution: PanelKey;
  skip: PanelKey;
  next: PanelKey & { primary: boolean };
  menuItems: GameMenuItem[];
}

/**
 * The Puzzles side column, built like the Play panel: a fixed header,
 * one scrolling body and a fixed footer of keys. Panes stay mounted once
 * opened, so switching tabs never re-measures the page.
 */
export function PuzzlePanel({
  kicker,
  title,
  subtitle,
  lcd,
  penaltyNonce = 0,
  tools,
  view,
  onViewChange,
  panes,
  hint,
  solution,
  skip,
  next,
  menuItems,
}: PuzzlePanelProps) {
  const [mounted, setMounted] = useState<Set<PuzzlePanelView>>(() => new Set([view]));
  if (!mounted.has(view)) {
    const nextSet = new Set(mounted);
    nextSet.add(view);
    setMounted(nextSet);
  }

  return (
    <section className="ppanel ppanel--puzzle" aria-label="Puzzle coach panel">
      <header className="ppanel__head">
        <div className="ppanel__title">
          <div className="ppanel__title-text">
            <span className="ppanel__kicker">{kicker}</span>
            <h1>{title}</h1>
            <span>{subtitle}</span>
          </div>
          <div className="ppanel__status">
            {lcd && (
              <span
                className={`lcd ppanel__clock ${lcd.warn ? 'ppanel__clock--warn' : ''}`}
                role="timer"
                aria-label={lcd.label}
              >
                {lcd.value}
                {penaltyNonce > 0 && (
                  <span key={penaltyNonce} className="ppanel__penalty" aria-hidden="true">
                    −10s
                  </span>
                )}
              </span>
            )}
            {tools}
          </div>
        </div>
        <div className="ppanel__seg ppanel__seg--two" role="tablist" aria-label="Panel sections">
          {TABS.map((tab) => (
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
        {TABS.map(({ id }) =>
          mounted.has(id) ? (
            <div
              key={id}
              id={`ppanel-pane-${id}`}
              className={`ppanel__pane ppanel__pane--${id}`}
              role="tabpanel"
              aria-labelledby={`ppanel-tab-${id}`}
              hidden={view !== id}
              tabIndex={-1}
            >
              {panes[id]()}
            </div>
          ) : null,
        )}
      </div>

      <footer className="ppanel__foot ppanel__foot--puzzle">
        <div className="ppanel__acts ppanel__acts--puzzle">
          <Button id="puzzle-hint-btn" variant="link" kbd="H" disabled={!hint.enabled} onClick={hint.onClick}>
            {hint.level > 0 ? `Hint ${hint.level}/3` : 'Hint'}
          </Button>
          <Button id="puzzle-solution-btn" variant="link" kbd="S" disabled={!solution.enabled} onClick={solution.onClick}>
            Solution
          </Button>
          <Button id="puzzle-skip-btn" variant="link" disabled={!skip.enabled} onClick={skip.onClick}>
            Skip
          </Button>
          <Button
            id="puzzle-next-btn"
            variant={next.primary ? 'primary' : 'link'}
            size="sm"
            kbd="N"
            disabled={!next.enabled}
            onClick={next.onClick}
          >
            Next
          </Button>
          <GameMenu items={menuItems} placement="up" triggerLabel="Puzzle menu" triggerContent={<MoreDots />} />
        </div>
      </footer>
    </section>
  );
}
