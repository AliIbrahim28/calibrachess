import type { Color } from 'chess.js';
import type { UiTheme } from '../hooks/useAppearance';
import { Icon } from './Icons';

interface ScreenHeaderProps {
  isHome?: boolean;
  activeNav?: 'home' | 'puzzles' | 'editor';
  onGoHome: () => void;
  onOpenPuzzles?: () => void;
  onOpenEditor?: () => void;
  statusMessage?: string;
  statusTone?: 'default' | 'check' | 'gameover' | 'checkmate';
  turn?: Color;
  isGameOver?: boolean;
  engineLoading?: boolean;
  thinkingLabel?: string | null;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
}

export function ScreenHeader({
  isHome = false,
  activeNav,
  onGoHome,
  onOpenPuzzles,
  onOpenEditor,
  statusMessage,
  statusTone = 'default',
  turn = 'w',
  isGameOver = false,
  engineLoading = false,
  thinkingLabel = null,
  theme,
  onToggleTheme,
  onOpenShortcuts,
}: ScreenHeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header__left">
        <button
          id="header-home-btn"
          type="button"
          className={`header-btn header-btn--home ${
            isHome || activeNav === 'home' ? 'header-btn--active' : ''
          }`}
          aria-current={isHome || activeNav === 'home' ? 'page' : undefined}
          onClick={onGoHome}
          title="Home"
        >
          <Icon name="home" size={14} />
          <span className="header-btn__label">Home</span>
        </button>

        {(onOpenPuzzles || activeNav === 'puzzles') && (
          <button
            id="header-puzzles-btn"
            type="button"
            className={`header-btn ${
              activeNav === 'puzzles' ? 'header-btn--active' : ''
            }`}
            aria-current={activeNav === 'puzzles' ? 'page' : undefined}
            onClick={() => onOpenPuzzles?.()}
            title="Puzzles"
          >
            <Icon name="target" size={14} />
            <span className="header-btn__label">Puzzles</span>
          </button>
        )}

        {(onOpenEditor || activeNav === 'editor') && (
          <button
            id="header-editor-btn"
            type="button"
            className={`header-btn ${
              activeNav === 'editor' ? 'header-btn--active' : ''
            }`}
            aria-current={activeNav === 'editor' ? 'page' : undefined}
            onClick={() => onOpenEditor?.()}
            title="Set up a position (Board Editor)"
          >
            <Icon name="edit" size={14} />
            <span className="header-btn__label">Editor</span>
          </button>
        )}

        <h1 className="app-title">calibrachess</h1>

        {statusMessage && (
          <div
            className={`status-chip status-chip--${statusTone}`}
            role="status"
            aria-live="polite"
          >
            {!isGameOver && (
              <span
                className={`turn-dot turn-dot--${turn}`}
                aria-hidden="true"
              />
            )}
            <span className="status-chip__text">{statusMessage}</span>
          </div>
        )}

        {engineLoading && (
          <span className="header-meta-pill" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>Loading engines</span>
          </span>
        )}

        {!engineLoading && thinkingLabel && (
          <span
            className="header-meta-pill header-meta-pill--warn"
            role="status"
          >
            <span className="thinking-dot" aria-hidden="true" />
            <span>{thinkingLabel}</span>
          </span>
        )}
      </div>

      <div className="app-header__right">
        <button
          id="header-shortcuts-btn"
          type="button"
          className="header-icon-btn"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          onClick={onOpenShortcuts}
        >
          <Icon name="help" size={15} />
        </button>

        <button
          type="button"
          className="header-icon-btn"
          aria-label={
            theme === 'dark' ? 'Switch to Day theme (light)' : 'Switch to Hall theme (dark)'
          }
          title={
            theme === 'dark' ? 'Switch to Day theme (light)' : 'Switch to Hall theme (dark)'
          }
          onClick={onToggleTheme}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
        </button>
      </div>
    </header>
  );
}
