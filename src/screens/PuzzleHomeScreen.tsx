import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icons';
import { LevelRow } from '../components/puzzle/LevelRow';
import { ThemeFamilies } from '../components/puzzle/ThemeFamilies';
import { PuzzleStats } from '../components/PuzzleStats';
import { ScreenHeader } from '../components/ScreenHeader';
import type { UiTheme } from '../hooks/useAppearance';
import { getLocalDateKey } from '../puzzles/daily';
import { loadPuzzleIndex } from '../puzzles/loader';
import {
  computePuzzleStatsSummary,
  loadPuzzleProgress,
  loadPuzzleSessionPrefs,
  loadPuzzleSettings,
  savePuzzleSessionPrefs,
  savePuzzleSettings,
  type PuzzleProgress,
} from '../puzzles/progress';
import { getDueFailedPuzzles } from '../puzzles/queue';
import type {
  PuzzleIndexJson,
  PuzzleMode,
  PuzzlePracticeLength,
  PuzzleRushMinutes,
  PuzzleSelectableLevel,
  PuzzleSessionConfig,
  PuzzleSettings,
} from '../puzzles/types';

interface PuzzleHomeScreenProps {
  initialTheme?: string | null;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenEditor?: () => void;
  onStartSession: (config: PuzzleSessionConfig) => void;
}

const PRACTICE_SET_OPTIONS: { value: PuzzlePracticeLength; label: string }[] =
  [
    { value: 5, label: '5' },
    { value: 10, label: '10' },
    { value: 20, label: '20' },
    { value: 'endless', label: 'Endless' },
  ];

const RUSH_MINUTES_OPTIONS: { value: PuzzleRushMinutes; label: string }[] = [
  { value: 3, label: '3 min' },
  { value: 5, label: '5 min' },
];

export default function PuzzleHomeScreen({
  initialTheme = null,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onOpenEditor,
  onStartSession,
}: PuzzleHomeScreenProps) {
  const [index, setIndex] = useState<PuzzleIndexJson | null>(null);
  const [indexError, setIndexError] = useState<string | null>(null);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [progress] = useState<PuzzleProgress>(() => loadPuzzleProgress());
  const [puzzleSettings, setPuzzleSettings] = useState<PuzzleSettings>(() =>
    loadPuzzleSettings(),
  );
  const [config, setConfig] = useState<PuzzleSessionConfig>(() => {
    const saved = loadPuzzleSessionPrefs();
    return {
      ...saved,
      special: null,
      theme: initialTheme ?? saved.theme,
    };
  });
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() =>
    String(loadPuzzleSettings().dailyGoal),
  );
  const [activeMobileSection, setActiveMobileSection] = useState<
    'setup' | 'stats'
  >('setup');

  useEffect(() => {
    let cancelled = false;
    loadPuzzleIndex()
      .then((data) => {
        if (cancelled) return;
        setIndex(data);
        setIndexError(null);
        setLoadingIndex(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setIndexError(
          err instanceof Error ? err.message : 'Failed to load puzzle library.',
        );
        setLoadingIndex(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadNonce]);

  const handleRetryLoad = useCallback(() => {
    setLoadingIndex(true);
    setIndexError(null);
    setReloadNonce((n) => n + 1);
  }, []);

  const updateConfig = useCallback((patch: Partial<PuzzleSessionConfig>) => {
    setConfig((prev) => {
      const next: PuzzleSessionConfig = {
        ...prev,
        ...patch,
        special: null,
      };
      savePuzzleSessionPrefs(next);
      return next;
    });
  }, []);

  const summary = useMemo(
    () => computePuzzleStatsSummary(progress),
    [progress],
  );

  const todayKey = useMemo(() => getLocalDateKey(), []);
  const todaySolved = summary.todaySolved;
  const dailyGoal = Math.max(1, puzzleSettings.dailyGoal);
  const goalPct = Math.min(100, Math.round((todaySolved / dailyGoal) * 100));
  const dailyDoneToday = Boolean(progress.dailyDone[todayKey]);

  const dueMistakes = useMemo(
    () => getDueFailedPuzzles(progress.failedQueue, progress.totalPuzzlesSeen),
    [progress.failedQueue, progress.totalPuzzlesSeen],
  );
  const totalMistakesCount = progress.failedQueue.length;

  // Compute recent rating trend over last up to 10 rated puzzles
  const recentRatingTrend = useMemo(() => {
    const rated = progress.history
      .filter((h) => h.delta !== 0)
      .slice(-10);
    if (rated.length === 0) return 0;
    return rated.reduce((acc, h) => acc + h.delta, 0);
  }, [progress.history]);

  const weakestThemeIds = summary.weakestThemes;

  const handleCommitGoal = () => {
    const parsed = Number.parseInt(goalDraft, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.max(1, Math.min(100, parsed))
      : puzzleSettings.dailyGoal;
    const next: PuzzleSettings = { ...puzzleSettings, dailyGoal: clamped };
    setPuzzleSettings(next);
    savePuzzleSettings(next);
    setGoalDraft(String(clamped));
    setEditingGoal(false);
  };

  const handleStartConfigured = () => {
    savePuzzleSessionPrefs(config);
    onStartSession({ ...config, special: null });
  };

  const handleStartDaily = () => {
    onStartSession({
      ...config,
      mode: 'practice',
      practiceLength: 5,
      special: 'daily',
    });
  };

  const handleStartMistakes = () => {
    onStartSession({
      ...config,
      mode: 'practice',
      practiceLength: 'endless',
      special: 'mistakes',
    });
  };

  const handlePracticeThemeFromStats = useCallback(
    (themeId: string) => {
      const next: PuzzleSessionConfig = {
        ...config,
        theme: themeId,
        mode: 'practice',
        special: null,
      };
      setConfig(next);
      savePuzzleSessionPrefs(next);
      onStartSession(next);
    },
    [config, onStartSession],
  );

  const setLevel = (level: PuzzleSelectableLevel) => updateConfig({ level });
  const setMode = (mode: PuzzleMode) => updateConfig({ mode });

  return (
    <div className="app-shell app-shell--puzzles-home">
      <ScreenHeader
        onGoHome={onGoHome}
        onOpenEditor={onOpenEditor}
        statusMessage="Puzzles"
        isGameOver
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
        activeNav="puzzles"
      />

      <main className="puzzle-home-stage" aria-label="Puzzle training setup">
        <div className="puzzle-home-container">
          {index?.isTestData && (
            <div className="puzzle-test-banner" role="status">
              <Icon name="alert" size={14} />
              <span>
                TEST DATA: running with the tiny sample fixture. Place the
                Lichess database file in{' '}
                <code>scripts/data/lichess_db_puzzle.csv.zst</code> and run{' '}
                <code>npm run build:puzzles</code>.
              </span>
            </div>
          )}

          {/* Top KPI & Daily Goal Summary Bar */}
          <section
            className="puzzle-summary-bar"
            aria-label="Your puzzle progress"
          >
            <div className="puzzle-kpi">
              <span className="puzzle-kpi__label">Puzzle rating</span>
              <div className="puzzle-kpi__val-row">
                <strong id="puzzle-home-rating" className="puzzle-kpi__val">
                  {progress.rating}
                </strong>
                {recentRatingTrend !== 0 && (
                  <span
                    className={`puzzle-kpi__trend ${
                      recentRatingTrend > 0
                        ? 'puzzle-kpi__trend--up'
                        : 'puzzle-kpi__trend--down'
                    }`}
                  >
                    {recentRatingTrend > 0
                      ? `+${recentRatingTrend}`
                      : recentRatingTrend}
                  </span>
                )}
              </div>
            </div>

            <div className="puzzle-kpi">
              <span className="puzzle-kpi__label">Solved</span>
              <strong id="puzzle-home-solved" className="puzzle-kpi__val">
                {summary.totalSolved}
              </strong>
            </div>

            <div className="puzzle-kpi">
              <span className="puzzle-kpi__label">Streak</span>
              <strong id="puzzle-home-streak" className="puzzle-kpi__val">
                {progress.streak}
                <span className="puzzle-kpi__sub">
                  {' '}
                  / best {progress.bestStreak}
                </span>
              </strong>
            </div>

            <div className="puzzle-kpi puzzle-kpi--goal">
              <div className="puzzle-goal__head">
                <span className="puzzle-kpi__label">Today&rsquo;s goal</span>
                {editingGoal ? (
                  <div className="puzzle-goal__edit">
                    <input
                      id="puzzle-daily-goal-input"
                      type="number"
                      className="text-input text-input--xs puzzle-goal__input"
                      min={1}
                      max={100}
                      value={goalDraft}
                      aria-label="Daily puzzle goal"
                      onChange={(e) => setGoalDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleCommitGoal();
                        if (e.key === 'Escape') {
                          setGoalDraft(String(puzzleSettings.dailyGoal));
                          setEditingGoal(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn--accent btn--xs"
                      onClick={handleCommitGoal}
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <button
                    id="puzzle-edit-goal-btn"
                    type="button"
                    className="puzzle-goal__count-btn"
                    title="Edit today's puzzle goal"
                    onClick={() => {
                      setGoalDraft(String(puzzleSettings.dailyGoal));
                      setEditingGoal(true);
                    }}
                  >
                    <span className="puzzle-goal__count">
                      {todaySolved} / {dailyGoal}
                    </span>
                    <Icon name="edit" size={11} />
                  </button>
                )}
              </div>
              <div
                className="puzzle-goal__track"
                role="progressbar"
                aria-valuenow={Math.min(todaySolved, dailyGoal)}
                aria-valuemin={0}
                aria-valuemax={dailyGoal}
                aria-label={`Daily goal: ${todaySolved} of ${dailyGoal} puzzles solved`}
              >
                <span
                  className="puzzle-goal__fill"
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            </div>
          </section>

          {/* Compact mobile section switcher */}
          <div className="puzzle-home-mobile-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeMobileSection === 'setup'}
              className={`tab-bar__btn ${
                activeMobileSection === 'setup' ? 'tab-bar__btn--active' : ''
              }`}
              onClick={() => setActiveMobileSection('setup')}
            >
              <Icon name="sliders" size={14} />
              <span>Setup</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMobileSection === 'stats'}
              className={`tab-bar__btn ${
                activeMobileSection === 'stats' ? 'tab-bar__btn--active' : ''
              }`}
              onClick={() => setActiveMobileSection('stats')}
            >
              <Icon name="barChart" size={14} />
              <span>Stats</span>
            </button>
          </div>

          {loadingIndex ? (
            <div
              className="puzzle-skeleton-grid"
              role="status"
              aria-label="Loading puzzle library"
            >
              <div className="puzzle-skeleton-block" />
              <div className="puzzle-skeleton-block" />
            </div>
          ) : indexError ? (
            <div className="puzzle-error-panel" role="alert">
              <Icon name="alert" size={18} />
              <div className="puzzle-error-panel__body">
                <strong>Could not load puzzles</strong>
                <p>{indexError}</p>
              </div>
              <button
                id="puzzle-index-retry-btn"
                type="button"
                className="btn btn--accent btn--sm"
                onClick={handleRetryLoad}
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="puzzle-home-columns">
              {/* Left Column: Level, Mode, Theme, Start */}
              <div
                className={`puzzle-home-setup ${
                  activeMobileSection === 'setup'
                    ? 'puzzle-home-pane--active'
                    : ''
                }`}
              >
                <div className="puzzle-home-block">
                  <div className="puzzle-home-block__head">
                    <h2 className="puzzle-home-block__title">Level</h2>
                    <span className="puzzle-home-block__meta">
                      {index?.totalCount.toLocaleString() ?? 0} puzzles offline
                    </span>
                  </div>
                  <LevelRow
                    selectedLevel={config.level}
                    myRating={progress.rating}
                    index={index}
                    solvedByLevel={summary.solvedCountByLevel}
                    totalSolved={summary.totalSolved}
                    onSelectLevel={setLevel}
                  />
                </div>

                <div className="puzzle-home-block">
                  <div className="puzzle-home-block__head">
                    <h2 className="puzzle-home-block__title">Mode</h2>
                  </div>

                  <div
                    className="segmented segmented--three"
                    role="radiogroup"
                    aria-label="Puzzle mode"
                  >
                    <button
                      id="puzzle-mode-practice"
                      type="button"
                      role="radio"
                      aria-checked={config.mode === 'practice'}
                      className={`segmented__btn ${
                        config.mode === 'practice'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      onClick={() => setMode('practice')}
                    >
                      Practice
                    </button>
                    <button
                      id="puzzle-mode-streak"
                      type="button"
                      role="radio"
                      aria-checked={config.mode === 'streak'}
                      className={`segmented__btn ${
                        config.mode === 'streak' ? 'segmented__btn--active' : ''
                      }`}
                      onClick={() => setMode('streak')}
                    >
                      Streak
                    </button>
                    <button
                      id="puzzle-mode-rush"
                      type="button"
                      role="radio"
                      aria-checked={config.mode === 'rush'}
                      className={`segmented__btn ${
                        config.mode === 'rush' ? 'segmented__btn--active' : ''
                      }`}
                      onClick={() => setMode('rush')}
                    >
                      Timed rush
                    </button>
                  </div>

                  {config.mode === 'practice' && (
                    <div className="puzzle-mode-subrow">
                      <span className="puzzle-mode-subrow__label">
                        Set size (untimed)
                      </span>
                      <div className="segmented segmented--four">
                        {PRACTICE_SET_OPTIONS.map((opt) => (
                          <button
                            key={String(opt.value)}
                            type="button"
                            className={`segmented__btn ${
                              config.practiceLength === opt.value
                                ? 'segmented__btn--active'
                                : ''
                            }`}
                            aria-pressed={config.practiceLength === opt.value}
                            onClick={() =>
                              updateConfig({ practiceLength: opt.value })
                            }
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {config.mode === 'streak' && (
                    <p className="puzzle-mode-note">
                      Continue until your first mistake. Best streak:{' '}
                      <strong>{progress.bestStreak}</strong>.
                    </p>
                  )}

                  {config.mode === 'rush' && (
                    <div className="puzzle-mode-subrow">
                      <span className="puzzle-mode-subrow__label">
                        Duration (-10s per mistake · best{' '}
                        {config.rushMinutes === 3
                          ? progress.bestRush[3]
                          : progress.bestRush[5]}
                        )
                      </span>
                      <div className="segmented">
                        {RUSH_MINUTES_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={`segmented__btn ${
                              config.rushMinutes === opt.value
                                ? 'segmented__btn--active'
                                : ''
                            }`}
                            aria-pressed={config.rushMinutes === opt.value}
                            onClick={() =>
                              updateConfig({ rushMinutes: opt.value })
                            }
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="puzzle-home-block">
                  <div className="puzzle-home-block__head">
                    <h2 className="puzzle-home-block__title">Theme</h2>
                  </div>
                  <ThemeFamilies
                    selectedTheme={config.theme}
                    themeCounts={index?.themes ?? {}}
                    weakestThemes={weakestThemeIds}
                    onSelectTheme={(themeId) =>
                      updateConfig({ theme: themeId })
                    }
                  />
                </div>

                <div className="puzzle-home-start-row">
                  <button
                    id="puzzle-start-btn"
                    type="button"
                    className="btn btn--accent puzzle-start-btn"
                    onClick={handleStartConfigured}
                  >
                    <Icon name="play" size={15} />
                    <span>
                      {config.mode === 'rush'
                        ? `Start ${config.rushMinutes}-minute rush`
                        : config.mode === 'streak'
                          ? 'Start streak run'
                          : 'Start puzzles'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Right Column: Puzzle Stats */}
              <aside
                className={`puzzle-home-stats ${
                  activeMobileSection === 'stats'
                    ? 'puzzle-home-pane--active'
                    : ''
                }`}
                aria-label="Puzzle statistics"
              >
              {/* Quick-launch cards: Daily puzzle + My mistakes */}
              <section
                className="puzzle-quick-row"
                aria-label="Daily puzzle and mistake review"
              >
                <button
                  id="puzzle-daily-btn"
                  type="button"
                  className={`puzzle-quick-card ${
                    dailyDoneToday ? 'puzzle-quick-card--done' : ''
                  }`}
                  disabled={loadingIndex || Boolean(indexError)}
                  onClick={handleStartDaily}
                >
                  <div className="puzzle-quick-card__icon" aria-hidden="true">
                    <Icon name={dailyDoneToday ? 'check' : 'star'} size={18} />
                  </div>
                  <div className="puzzle-quick-card__body">
                    <div className="puzzle-quick-card__top">
                      <span className="puzzle-quick-card__title">Daily puzzle</span>
                      {dailyDoneToday ? (
                        <span className="puzzle-quick-card__badge puzzle-quick-card__badge--done">
                          Done today
                        </span>
                      ) : (
                        <span className="puzzle-quick-card__badge">{todayKey}</span>
                      )}
                    </div>
                    <p className="puzzle-quick-card__desc">
                      One curated puzzle per day, available offline.
                    </p>
                  </div>
                  <Icon name="chevronRight" size={16} />
                </button>

                <button
                  id="puzzle-mistakes-btn"
                  type="button"
                  className="puzzle-quick-card"
                  disabled={
                    loadingIndex ||
                    Boolean(indexError) ||
                    totalMistakesCount === 0
                  }
                  onClick={handleStartMistakes}
                >
                  <div className="puzzle-quick-card__icon" aria-hidden="true">
                    <Icon name="replay" size={18} />
                  </div>
                  <div className="puzzle-quick-card__body">
                    <div className="puzzle-quick-card__top">
                      <span className="puzzle-quick-card__title">My mistakes</span>
                      <span
                        id="puzzle-mistakes-due-badge"
                        className={`puzzle-quick-card__badge ${
                          dueMistakes.length > 0
                            ? 'puzzle-quick-card__badge--due'
                            : ''
                        }`}
                      >
                        {dueMistakes.length > 0
                          ? `${dueMistakes.length} due`
                          : totalMistakesCount > 0
                            ? `${totalMistakesCount} queued`
                            : 'None yet'}
                      </span>
                    </div>
                    <p className="puzzle-quick-card__desc">
                      Spaced repetition for puzzles you missed or solved with help.
                    </p>
                  </div>
                  <Icon name="chevronRight" size={16} />
                </button>
              </section>
                <div className="puzzle-home-block__head">
                  <h2 className="puzzle-home-block__title">Your progress</h2>
                </div>
                <PuzzleStats
                  progress={progress}
                  summary={summary}
                  onSelectThemeToPractice={handlePracticeThemeFromStats}
                />
              </aside>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
