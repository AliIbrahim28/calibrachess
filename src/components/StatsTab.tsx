import { formatApproxRating } from '../engine/strength';
import { useMemo, useState } from 'react';
import type { SavedGame } from '../history/storage';
import { AccuracyTrendChart } from '../stats/charts/AccuracyTrendChart';
import { MistakesBarChart } from '../stats/charts/MistakesBarChart';
import { MistakeTypesChart } from '../stats/charts/MistakeTypesChart';
import {
  computePlayerStats,
  MIN_GAMES_FOR_STATS,
  type StatsSourceFilter,
} from '../stats/computeStats';
import {
  computeFocusAreas,
  generateTrainingPlanWithGemini,
  getCachedTrainingPlan,
} from '../stats/focusAreas';
import {
  buildPracticeQueue,
  type PracticePosition,
  type SolvedPracticeMap,
} from '../stats/practiceQueue';
import {
  getThemeInfo,
  mapWeaknessKeyToPuzzleTheme,
} from '../puzzles/themes';
import { Icon } from './Icons';

export interface StatsTabProps {
  games: SavedGame[];
  solvedPractice: SolvedPracticeMap;
  geminiEnabled: boolean;
  geminiModel: string;
  onStartPractice: (positions: PracticePosition[]) => void;
  onStartNewGame: () => void;
  onPracticeTheme?: (themeId: string) => void;
}

const STATS_INCLUDE_IMPORTED_KEY = 'chess-coach-stats-include-imported-v1';
const STATS_INCLUDE_CUSTOM_KEY = 'chess-coach-stats-include-custom-v1';

function loadIncludeImportedPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STATS_INCLUDE_IMPORTED_KEY);
    return raw === 'false' ? false : true;
  } catch {
    return true;
  }
}

function loadIncludeCustomPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(STATS_INCLUDE_CUSTOM_KEY);
    return raw === 'true';
  } catch {
    return false;
  }
}

export function StatsTab({
  games,
  solvedPractice,
  geminiEnabled,
  geminiModel,
  onStartPractice,
  onStartNewGame,
  onPracticeTheme,
}: StatsTabProps) {
  const [includeImported, setIncludeImported] = useState<boolean>(() =>
    loadIncludeImportedPref(),
  );
  const [includeCustom, setIncludeCustom] = useState<boolean>(() =>
    loadIncludeCustomPref(),
  );
  const [sourceFilter, setSourceFilter] = useState<StatsSourceFilter>('all');

  const handleToggleIncludeCustom = () => {
    setIncludeCustom((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          STATS_INCLUDE_CUSTOM_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleToggleIncludeImported = () => {
    setIncludeImported((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          STATS_INCLUDE_IMPORTED_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors
      }
      if (!next && sourceFilter === 'imported') {
        setSourceFilter('all');
      }
      return next;
    });
  };

  const filterOptions = useMemo(
    () => ({
      includeImported,
      includeCustom,
      sourceFilter: includeImported ? sourceFilter : ('played' as const),
    }),
    [includeCustom, includeImported, sourceFilter],
  );

  const stats = useMemo(
    () => computePlayerStats(games, filterOptions),
    [filterOptions, games],
  );
  const focusAreas = useMemo(() => computeFocusAreas(stats), [stats]);
  const topWeakPuzzleTheme = useMemo(() => {
    for (const item of stats.mistakeTypes) {
      if (item.count <= 0) continue;
      const mapped = mapWeaknessKeyToPuzzleTheme(item.id);
      if (mapped) {
        return {
          themeId: mapped.themeId,
          themeName: getThemeInfo(mapped.themeId).name,
          sourceLabel: item.label,
        };
      }
    }
    return null;
  }, [stats.mistakeTypes]);
  const practiceQueue = useMemo(
    () => buildPracticeQueue(games, solvedPractice, undefined, filterOptions),
    [filterOptions, games, solvedPractice],
  );

  const solvedCount = useMemo(
    () => practiceQueue.filter((p) => p.solved).length,
    [practiceQueue],
  );

  const cachedPlan = useMemo(
    () => getCachedTrainingPlan(stats.statsSignature, geminiModel),
    [geminiModel, stats.statsSignature],
  );

  const [generatedPlan, setGeneratedPlan] = useState<{
    signature: string;
    text: string;
  } | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const displayedPlan =
    generatedPlan?.signature === stats.statsSignature
      ? generatedPlan.text
      : cachedPlan;

  const handleWriteTrainingPlan = async () => {
    setPlanLoading(true);
    setPlanError(null);
    const result = await generateTrainingPlanWithGemini(stats);
    setPlanLoading(false);
    if (result.ok && result.plan) {
      setGeneratedPlan({ signature: stats.statsSignature, text: result.plan });
    } else {
      setPlanError(result.message ?? 'Could not generate a training plan.');
    }
  };

  const filterControls = (
    <div className="stats-filter-bar" aria-label="Stats source filters">
      <div className="setting-row">
        <label
          htmlFor="stats-include-imported-switch"
          className="setting-row__label"
        >
          Include imported games
        </label>
        <button
          id="stats-include-imported-switch"
          type="button"
          role="switch"
          aria-checked={includeImported}
          className={`toggle-switch ${
            includeImported ? 'toggle-switch--on' : ''
          }`}
          onClick={handleToggleIncludeImported}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor="stats-include-custom-switch"
          className="setting-row__label"
        >
          Include custom-position games
        </label>
        <button
          id="stats-include-custom-switch"
          type="button"
          role="switch"
          aria-checked={includeCustom}
          className={`toggle-switch ${includeCustom ? 'toggle-switch--on' : ''}`}
          onClick={handleToggleIncludeCustom}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <span className="setting-row__label">Source</span>
        <div className="segmented segmented--three">
          {(
            [
              ['all', 'All'],
              ['played', 'Played here'],
              ['imported', 'Imported'],
            ] as [StatsSourceFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              id={`stats-source-${val}`}
              type="button"
              disabled={!includeImported && val === 'imported'}
              className={`segmented__btn ${
                (includeImported ? sourceFilter : 'played') === val
                  ? 'segmented__btn--active'
                  : ''
              }`}
              aria-pressed={
                (includeImported ? sourceFilter : 'played') === val
              }
              onClick={() => setSourceFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  if (!stats.hasEnoughData) {
    const remaining = stats.gamesNeeded;
    return (
      <div className="stats-panel" aria-label="My weaknesses statistics">
        {filterControls}
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">
            <Icon name="barChart" size={20} />
          </div>
          <h3 className="empty-state__title">My Weaknesses</h3>
          <p className="empty-state__text">
            Play {remaining} more {remaining === 1 ? 'game' : 'games'} to unlock
            your trends, mistake patterns, and practice queue.
          </p>
          <p className="empty-state__progress">
            {stats.gamesWithRecords} of {MIN_GAMES_FOR_STATS} analyzed games
            saved
          </p>
          <button
            type="button"
            className="btn btn--accent btn--sm"
            onClick={onStartNewGame}
          >
            <Icon name="plus" size={14} />
            <span>Start a game</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="stats-panel" aria-label="My weaknesses statistics">
      {filterControls}

      {/* H) Practice my mistakes CTA */}
      <div className="stats-section stats-section--practice">
        <div className="coach-section__header">
          <div className="coach-section__title-row">
            <Icon name="target" size={14} />
            <h3 className="coach-section__title">Practice My Mistakes</h3>
          </div>
          <span className="stats-mono-badge">
            {practiceQueue.length} positions
          </span>
        </div>
        <p className="stats-muted">
          Retry your worst blunders and mistakes one by one. Find a Best or Good
          move to mark each position solved
          {solvedCount > 0 ? ` (${solvedCount} solved)` : ''}.
        </p>
        <button
          id="practice-mistakes-btn"
          type="button"
          className="btn btn--accent btn--xs"
          disabled={practiceQueue.length === 0}
          onClick={() => onStartPractice(practiceQueue)}
        >
          <Icon name="play" size={12} />
          <span>
            {practiceQueue.length > 0
              ? `Practice my mistakes (${practiceQueue.length})`
              : 'No mistakes to practice yet'}
          </span>
        </button>
      </div>

      {/* A) Overview & Accuracy Trend */}
      <div className="stats-section">
        <div className="coach-section__header">
          <h3 className="coach-section__title">Overview</h3>
          <span className="stats-mono-badge">
            Last {stats.accuracyTrend.length} games
          </span>
        </div>

        <div className="stats-kpi-grid">
          <div className="summary-stat">
            <span className="summary-stat__label">Games</span>
            <span className="summary-stat__value">{stats.gamesWithRecords}</span>
          </div>
          <div className="summary-stat">
            <span className="summary-stat__label">W / D / L</span>
            <span className="summary-stat__value">
              {stats.wins}/{stats.draws}/{stats.losses}
            </span>
          </div>
          <div className="summary-stat">
            <span className="summary-stat__label">Avg Accuracy</span>
            <span className="summary-stat__value">
              {stats.averageAccuracy !== null
                ? `${Math.round(stats.averageAccuracy)}%`
                : '–'}
            </span>
          </div>
        </div>

        {(stats.avgLocalBotRating !== null ||
          stats.avgImportedOpponentRating !== null) && (
          <div className="stats-opponent-strip">
            {stats.avgLocalBotRating !== null && (
              <span className="stats-mono-badge">
                Played here ({stats.localGamesCount}): Avg bot{' '}
                {formatApproxRating(stats.avgLocalBotRating)}
              </span>
            )}
            {stats.avgImportedOpponentRating !== null && (
              <span className="stats-mono-badge">
                Imported ({stats.importedGamesCount}): Avg opp{' '}
                {stats.avgImportedOpponentRating}
              </span>
            )}
          </div>
        )}

        <AccuracyTrendChart points={stats.accuracyTrend} />
      </div>

      {/* B) Mistakes per game */}
      <div className="stats-section">
        <div className="coach-section__header">
          <h3 className="coach-section__title">Errors per Game</h3>
          <span className="stats-mono-badge">
            Last {stats.mistakesPerGame.length}
          </span>
        </div>
        <MistakesBarChart points={stats.mistakesPerGame} />
      </div>

      {/* C) Where I lose points (by phase) */}
      <div className="stats-section">
        <h3 className="coach-section__title">Where I Lose Points</h3>
        <div className="stats-phase-grid">
          {stats.phases.map((p) => {
            const isWeakest = stats.weakestPhase?.phase === p.phase;
            return (
              <div
                key={p.phase}
                className={`phase-stat-card ${
                  isWeakest ? 'phase-stat-card--weakest' : ''
                }`}
              >
                <span className="phase-stat-card__name">{p.label}</span>
                <strong className="phase-stat-card__acc">
                  {p.averageAccuracy !== null
                    ? `${Math.round(p.averageAccuracy)}%`
                    : '–'}
                </strong>
                <span className="phase-stat-card__meta">
                  {p.moveCount > 0
                    ? `${p.blundersPer100.toFixed(1)} bl/100`
                    : 'No moves'}
                </span>
              </div>
            );
          })}
        </div>
        {stats.weakestPhase && (
          <p className="stats-highlight-note">
            Weakest phase: <strong>{stats.weakestPhase.label}</strong> (
            {stats.weakestPhase.averageAccuracy !== null
              ? `${Math.round(stats.weakestPhase.averageAccuracy)}% accuracy, `
              : ''}
            {stats.weakestPhase.blundersPer100.toFixed(1)} blunders per 100
            moves).
          </p>
        )}
      </div>

      {/* D) Mistake types */}
      <div className="stats-section">
        <div className="coach-section__header">
          <h3 className="coach-section__title">Mistake Types</h3>
          {onPracticeTheme && topWeakPuzzleTheme && (
            <button
              id="stats-practice-theme-btn"
              type="button"
              className="btn btn--accent btn--xs"
              title={`Open puzzles filtered to ${topWeakPuzzleTheme.themeName}`}
              onClick={() => onPracticeTheme(topWeakPuzzleTheme.themeId)}
            >
              <Icon name="target" size={12} />
              <span>Practice this theme ({topWeakPuzzleTheme.themeName})</span>
            </button>
          )}
        </div>
        <MistakeTypesChart items={stats.mistakeTypes} />
      </div>

      {/* E) Time of damage & F) Color split */}
      <div className="stats-section">
        <h3 className="coach-section__title">Time of Damage &amp; Color Split</h3>
        <div className="stats-two-col">
          <div className="summary-stat">
            <span className="summary-stat__label">First mistake</span>
            <span className="summary-stat__value">
              {stats.avgFirstMistakeMove !== null
                ? `Move ${stats.avgFirstMistakeMove.toFixed(1)}`
                : '–'}
            </span>
          </div>
          <div className="summary-stat">
            <span className="summary-stat__label">Biggest swing</span>
            <span className="summary-stat__value">
              {stats.avgBiggestSwingMove !== null
                ? `Move ${stats.avgBiggestSwingMove.toFixed(1)}`
                : '–'}
            </span>
          </div>
          <div className="summary-stat">
            <span className="summary-stat__label">
              As White ({stats.colorSplit.white.games})
            </span>
            <span className="summary-stat__value">
              {stats.colorSplit.white.averageAccuracy !== null
                ? `${Math.round(stats.colorSplit.white.averageAccuracy)}%`
                : '–'}
            </span>
          </div>
          <div className="summary-stat">
            <span className="summary-stat__label">
              As Black ({stats.colorSplit.black.games})
            </span>
            <span className="summary-stat__value">
              {stats.colorSplit.black.averageAccuracy !== null
                ? `${Math.round(stats.colorSplit.black.averageAccuracy)}%`
                : '–'}
            </span>
          </div>
        </div>
      </div>

      {/* G) Focus areas & optional Gemini training plan */}
      <div className="stats-section">
        <div className="coach-section__header">
          <h3 className="coach-section__title">Focus Areas</h3>
          {geminiEnabled && (
            <button
              id="write-training-plan-btn"
              type="button"
              className="btn btn--xs"
              disabled={planLoading}
              onClick={() => void handleWriteTrainingPlan()}
            >
              {planLoading ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Writing…</span>
                </>
              ) : (
                <span>Write my training plan</span>
              )}
            </button>
          )}
        </div>

        <ol className="focus-areas-list">
          {focusAreas.map((area) => (
            <li key={area.id} className="focus-areas-list__item">
              <strong className="focus-areas-list__title">{area.title}</strong>
              <p className="focus-areas-list__tip">{area.tip}</p>
            </li>
          ))}
        </ol>

        {displayedPlan && (
          <div className="training-plan-box gemini-text-fade" role="status">
            <strong className="training-plan-box__label">Training Plan</strong>
            <p className="training-plan-box__text">{displayedPlan}</p>
          </div>
        )}

        {planError && (
          <p className="stats-error-note" role="status">
            {planError}
          </p>
        )}
      </div>
    </div>
  );
}

export default StatsTab;
