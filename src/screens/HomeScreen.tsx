import { Icon } from '../components/Icons';
import { ScreenHeader } from '../components/ScreenHeader';
import type { SavedGame } from '../history/storage';
import type { UiTheme } from '../hooks/useAppearance';

export type LastUsedMode = 'play' | 'watch' | 'import' | 'puzzles' | 'editor' | null;

interface HomeScreenProps {
  lastUsedMode: LastUsedMode;
  lastSavedGame: SavedGame | null;
  savedGamesCount: number;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onChoosePlay: () => void;
  onChooseWatch: () => void;
  onChooseImport: () => void;
  onChoosePuzzles: () => void;
  onChooseEditor: () => void;
  onOpenLastReview: () => void;
  onOpenHistory: () => void;
  onOpenStats: () => void;
  onOpenSettings: () => void;
}

export function HomeScreen({
  lastUsedMode,
  lastSavedGame,
  savedGamesCount,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onChoosePlay,
  onChooseWatch,
  onChooseImport,
  onChoosePuzzles,
  onChooseEditor,
  onOpenLastReview,
  onOpenHistory,
  onOpenStats,
  onOpenSettings,
}: HomeScreenProps) {
  return (
    <div className="app-shell app-shell--home">
      <ScreenHeader
        isHome
        onGoHome={() => {}}
        onOpenPuzzles={onChoosePuzzles}
        onOpenEditor={onChooseEditor}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />

      <main className="home-stage" aria-label="Choose a mode">
        <div className="home-container">
          <div className="home-intro">
            <h2 className="home-heading">Choose how you want to study</h2>
            <p className="home-subheading">
              Full-strength Stockfish analysis runs locally in your browser.
            </p>
          </div>

          <div className="home-cards" role="list">
            <button
              id="home-card-play"
              type="button"
              role="listitem"
              className="home-card"
              onClick={onChoosePlay}
            >
              <div className="home-card__head">
                <span className="home-card__icon" aria-hidden="true">
                  <Icon name="coach" size={22} />
                </span>
                {lastUsedMode === 'play' && (
                  <span className="home-card__tag">Last used</span>
                )}
              </div>
              <h3 className="home-card__title">Play a game</h3>
              <p className="home-card__desc">
                You play against Stockfish and the coach guides you.
              </p>
              <span className="home-card__cta">
                <span>Start playing</span>
                <Icon name="chevronRight" size={15} />
              </span>
            </button>

            <button
              id="home-card-watch"
              type="button"
              role="listitem"
              className="home-card"
              onClick={onChooseWatch}
            >
              <div className="home-card__head">
                <span className="home-card__icon" aria-hidden="true">
                  <Icon name="cpu" size={22} />
                </span>
                {lastUsedMode === 'watch' && (
                  <span className="home-card__tag">Last used</span>
                )}
              </div>
              <h3 className="home-card__title">Watch two engines</h3>
              <p className="home-card__desc">
                Two Stockfish bots play each other and the coach explains their
                moves.
              </p>
              <span className="home-card__cta">
                <span>Set up match</span>
                <Icon name="chevronRight" size={15} />
              </span>
            </button>

            <button
              id="home-card-import"
              type="button"
              role="listitem"
              className="home-card"
              onClick={onChooseImport}
            >
              <div className="home-card__head">
                <span className="home-card__icon" aria-hidden="true">
                  <Icon name="upload" size={22} />
                </span>
                {lastUsedMode === 'import' && (
                  <span className="home-card__tag">Last used</span>
                )}
              </div>
              <h3 className="home-card__title">Import a game</h3>
              <p className="home-card__desc">
                Fetch your real games from chess.com or Lichess, or paste PGN to
                review with the coach.
              </p>
              <span className="home-card__cta">
                <span>Import games</span>
                <Icon name="chevronRight" size={15} />
              </span>
            </button>

            <button
              id="home-card-puzzles"
              type="button"
              role="listitem"
              className="home-card"
              onClick={onChoosePuzzles}
            >
              <div className="home-card__head">
                <span className="home-card__icon" aria-hidden="true">
                  <Icon name="target" size={22} />
                </span>
                {lastUsedMode === 'puzzles' && (
                  <span className="home-card__tag">Last used</span>
                )}
              </div>
              <h3 className="home-card__title">Puzzles</h3>
              <p className="home-card__desc">
                Train tactics at your level with progressive hints and coach
                explanations.
              </p>
              <span className="home-card__cta">
                <span>Train tactics</span>
                <Icon name="chevronRight" size={15} />
              </span>
            </button>

            <button
              id="home-card-editor"
              type="button"
              role="listitem"
              className="home-card"
              onClick={onChooseEditor}
            >
              <div className="home-card__head">
                <span className="home-card__icon" aria-hidden="true">
                  <Icon name="edit" size={22} />
                </span>
                {lastUsedMode === 'editor' && (
                  <span className="home-card__tag">Last used</span>
                )}
              </div>
              <h3 className="home-card__title">Set up a position</h3>
              <p className="home-card__desc">
                Place pieces your way, then play or practice.
              </p>
              <span className="home-card__cta">
                <span>Open editor</span>
                <Icon name="chevronRight" size={15} />
              </span>
            </button>
          </div>

          <nav className="home-links" aria-label="Quick links">
            {lastSavedGame && (
              <button
                id="home-link-last-review"
                type="button"
                className="home-link-btn home-link-btn--accent"
                onClick={onOpenLastReview}
              >
                <Icon name="eye" size={14} />
                <span>Open last review</span>
              </button>
            )}

            <button
              id="home-link-history"
              type="button"
              className="home-link-btn"
              onClick={onOpenHistory}
            >
              <Icon name="history" size={14} />
              <span>
                History{savedGamesCount > 0 ? ` (${savedGamesCount})` : ''}
              </span>
            </button>

            <button
              id="home-link-stats"
              type="button"
              className="home-link-btn"
              onClick={onOpenStats}
            >
              <Icon name="barChart" size={14} />
              <span>Stats</span>
            </button>

            <button
              id="home-link-settings"
              type="button"
              className="home-link-btn"
              onClick={onOpenSettings}
            >
              <Icon name="settings" size={14} />
              <span>Settings</span>
            </button>
          </nav>
        </div>
      </main>
    </div>
  );
}
