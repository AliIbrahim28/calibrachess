import type { LiveGameSummary } from '../app/liveGame';
import { describeOpponent } from '../game/opponentRating';
import { describeLiveGame } from '../app/liveGame';
import { isDailyDone, playerSideWords, reviewEntryDetail } from '../components/home/homeModel';
import { Icon } from '../components/Icons';
import { ScreenHeader } from '../components/ScreenHeader';
import { ModeIcon, type RailMode } from '../components/shell/ModeRail';
import { Button } from '../components/ui/Button';
import type { SavedGame } from '../history/storage';
import type { UiTheme } from '../hooks/useAppearance';
import { getLocalDateKey } from '../puzzles/daily';
import { loadPuzzleProgress } from '../puzzles/progress';

export type LastUsedMode = 'play' | 'watch' | 'import' | 'puzzles' | 'editor' | null;

interface HomeScreenProps {
  lastUsedMode: LastUsedMode;
  lastSavedGame: SavedGame | null;
  savedGamesCount: number;
  /** A Play game still in progress, for the "Continue game" card. */
  liveGame: LiveGameSummary | null;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onContinueGame: () => void;
  onChoosePlay: () => void;
  onChooseWatch: () => void;
  onChooseImport: () => void;
  onChoosePuzzles: () => void;
  onStartDailyPuzzle: () => void;
  onChooseEditor: () => void;
  onOpenReview: () => void;
  onOpenHistory: () => void;
  onOpenStats: () => void;
  onOpenSettings: () => void;
}

interface ModeEntry {
  id: string;
  mode: RailMode;
  title: string;
  detail: string;
  last?: boolean;
  onClick: () => void;
}

/** Home (Batch 3 P11): what's in progress today, then every mode. */
export function HomeScreen({
  lastUsedMode,
  lastSavedGame,
  savedGamesCount,
  liveGame,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onContinueGame,
  onChoosePlay,
  onChooseWatch,
  onChooseImport,
  onChoosePuzzles,
  onStartDailyPuzzle,
  onChooseEditor,
  onOpenReview,
  onOpenHistory,
  onOpenStats,
  onOpenSettings,
}: HomeScreenProps) {
  const dailyDone = isDailyDone(loadPuzzleProgress().dailyDone, getLocalDateKey());

  const modes: ModeEntry[] = [
    {
      id: 'home-card-play',
      mode: 'play',
      title: liveGame ? 'New game' : 'Play',
      detail: 'Play the Coach bot at your level while the coach watches every move.',
      last: lastUsedMode === 'play',
      onClick: onChoosePlay,
    },
    {
      id: 'home-card-puzzles',
      mode: 'puzzles',
      title: 'Puzzles',
      detail: 'Tactics at your level, with hints, streaks and timed rush.',
      last: lastUsedMode === 'puzzles',
      onClick: onChoosePuzzles,
    },
    {
      id: 'home-card-review',
      mode: 'review',
      title: 'Review last game',
      detail: reviewEntryDetail(lastSavedGame),
      onClick: onOpenReview,
    },
    {
      id: 'home-card-watch',
      mode: 'watch',
      title: 'Watch',
      detail: 'Two engines play each other and the coach comments.',
      last: lastUsedMode === 'watch',
      onClick: onChooseWatch,
    },
    {
      id: 'home-card-editor',
      mode: 'editor',
      title: 'Editor',
      detail: 'Set up any position, then analyze or play it.',
      last: lastUsedMode === 'editor',
      onClick: onChooseEditor,
    },
    {
      id: 'home-card-import',
      mode: 'import',
      title: 'Import',
      detail: 'Bring in games from Chess.com, Lichess or a PGN.',
      last: lastUsedMode === 'import',
      onClick: onChooseImport,
    },
  ];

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

      <main className="home-stage home2" aria-label="Home">
        <div className="home2__wrap">
          <div className="home2__intro">
            <h2 className="home2__title">Choose how to study</h2>
            <p className="home2__sub">Stockfish runs in your browser, at full strength.</p>
          </div>

          <section className="home2__today" aria-label="Today">
            {liveGame && (
              <article className="hcard hcard--live">
                <p className="hcard__kicker">
                  <span className="hcard__lamp" aria-hidden="true" />
                  Game in progress
                </p>
                <h3 className="hcard__title">vs Coach bot, {describeOpponent(liveGame.botRating)}</h3>
                <p className="hcard__detail">
                  {describeLiveGame(liveGame)}, {playerSideWords(liveGame.playerColor)}
                </p>
                <div className="hcard__actions">
                  <Button id="home-continue-btn" variant="primary" onClick={onContinueGame}>
                    Continue game
                  </Button>
                </div>
              </article>
            )}

            <article className={`hcard${dailyDone ? ' hcard--done' : ''}`}>
              <p className="hcard__kicker">Daily puzzle</p>
              <h3 className="hcard__title">{dailyDone ? 'Solved today' : "Today's puzzle"}</h3>
              <p className="hcard__detail">
                {dailyDone
                  ? 'A new one is ready tomorrow. Practice more in Puzzles.'
                  : 'One puzzle a day, chosen for today, works offline.'}
              </p>
              <div className="hcard__actions">
                <Button
                  id="home-daily-btn"
                  variant={liveGame || dailyDone ? 'secondary' : 'primary'}
                  onClick={dailyDone ? onChoosePuzzles : onStartDailyPuzzle}
                >
                  {dailyDone ? 'Open puzzles' : 'Solve it'}
                </Button>
              </div>
            </article>
          </section>

          <nav className="home2__modes" aria-label="Modes">
            {modes.map((entry) => (
              <button
                key={entry.id}
                id={entry.id}
                type="button"
                className="hmode"
                onClick={entry.onClick}
              >
                <span className="hmode__icon">
                  <ModeIcon mode={entry.mode} />
                </span>
                <span className="hmode__text">
                  <span className="hmode__title">
                    {entry.title}
                    {entry.last && <span className="hmode__tag">Last used</span>}
                  </span>
                  <span className="hmode__detail">{entry.detail}</span>
                </span>
                <span className="hmode__chev" aria-hidden="true">
                  <Icon name="chevronRight" size={16} />
                </span>
              </button>
            ))}
          </nav>

          <nav className="home2__links" aria-label="Quick links">
            <Button id="home-link-history" variant="link" size="sm" onClick={onOpenHistory}>
              <Icon name="history" size={14} />
              History{savedGamesCount > 0 ? ` (${savedGamesCount})` : ''}
            </Button>
            <Button id="home-link-stats" variant="link" size="sm" onClick={onOpenStats}>
              <Icon name="barChart" size={14} />
              Stats
            </Button>
            <Button id="home-link-settings" variant="link" size="sm" onClick={onOpenSettings}>
              <Icon name="settings" size={14} />
              Settings
            </Button>
          </nav>
        </div>
      </main>
    </div>
  );
}
