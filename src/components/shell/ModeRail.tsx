import type { ReactNode } from 'react';

export type RailMode =
  | 'play'
  | 'puzzles'
  | 'review'
  | 'watch'
  | 'editor'
  | 'import'
  | 'settings';

/* Our own line icons, 24px grid, drawn for the rail. */
const ICONS: Record<RailMode, ReactNode> = {
  play: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M12 4v16M4 12h16" />
    </>
  ),
  puzzles: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3.5" />
      <circle cx="12" cy="12" r="0.6" fill="currentColor" />
    </>
  ),
  review: <path d="M4 18l5-6 4 3 7-9M4 21h16" />,
  watch: (
    <>
      <circle cx="8" cy="12" r="4" />
      <circle cx="16" cy="12" r="4" />
    </>
  ),
  editor: <path d="M5 19l1-4 10-10 3 3-10 10-4 1zM14 7l3 3" />,
  import: <path d="M12 4v11M7 10l5 5 5-5M5 19h14" />,
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
};

const LABELS: Record<RailMode, string> = {
  play: 'Play',
  puzzles: 'Puzzles',
  review: 'Review',
  watch: 'Watch',
  editor: 'Editor',
  import: 'Import',
  settings: 'Settings',
};

const MAIN_MODES: RailMode[] = ['play', 'puzzles', 'review', 'watch', 'editor', 'import'];

interface ModeRailProps {
  current: RailMode | null;
  onSelect: (mode: RailMode) => void;
  /** Called on hover or focus, so a screen can start loading early. */
  onPreload?: (mode: RailMode) => void;
  /** The mark at the top goes Home. */
  onHome?: () => void;
  /** Label for the current item when the screen is a variant of its mode (e.g. Sandbox under Editor). */
  currentLabel?: string;
}

/**
 * The 76px mode rail on the left of every wide screen (hidden below 900px,
 * where screens have a back button to Home and the game menu has a ModeRow).
 */
export function ModeRail({ current, onSelect, onPreload, onHome, currentLabel }: ModeRailProps) {
  const item = (mode: RailMode) => (
    <button
      key={mode}
      type="button"
      className="mrail__item"
      aria-current={current === mode ? 'page' : undefined}
      title={current === mode && currentLabel ? `${currentLabel} (${LABELS[mode]})` : undefined}
      onClick={() => onSelect(mode)}
      onMouseEnter={onPreload ? () => onPreload(mode) : undefined}
      onFocus={onPreload ? () => onPreload(mode) : undefined}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {ICONS[mode]}
      </svg>
      <span>{current === mode && currentLabel ? currentLabel : LABELS[mode]}</span>
    </button>
  );

  return (
    <nav className="mrail" aria-label="Modes">
      {onHome ? (
        <button
          type="button"
          className="mrail__mark mrail__mark--btn"
          aria-label="Home"
          title="Home"
          onClick={onHome}
        >
          c
        </button>
      ) : (
        <span className="mrail__mark" aria-hidden="true">
          c
        </span>
      )}
      {MAIN_MODES.map(item)}
      <span className="mrail__spacer" />
      {item('settings')}
    </nav>
  );
}

interface ModeRowProps {
  current: RailMode;
  onSelect: (mode: RailMode) => void;
}

/** The six modes as one row of menu buttons, for phones, which have no rail. */
export function ModeRow({ current, onSelect }: ModeRowProps) {
  return (
    <div className="mrow" role="group" aria-label="Modes">
      {MAIN_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          role="menuitem"
          className="mrow__item"
          aria-current={current === mode ? 'page' : undefined}
          onClick={() => onSelect(mode)}
        >
          <ModeIcon mode={mode} />
          <span>{LABELS[mode]}</span>
        </button>
      ))}
    </div>
  );
}

/** The rail's line icon for a mode, for use outside the rail (e.g. Home). */
export function ModeIcon({ mode, className }: { mode: RailMode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      {ICONS[mode]}
    </svg>
  );
}
