import {
  MIN_PUZZLES_FOR_STATS,
  type PuzzleProgress,
  type PuzzleStatsSummary,
} from '../puzzles/progress';
import { getThemeInfo } from '../puzzles/themes';
import { Icon } from './Icons';

interface PuzzleStatsProps {
  progress: PuzzleProgress;
  summary: PuzzleStatsSummary;
  onSelectThemeToPractice?: (themeId: string) => void;
}

function RatingTrendSvg({
  points,
}: {
  points: { index: number; rating: number; delta: number }[];
}) {
  const width = 320;
  const height = 84;
  const padX = 10;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  if (points.length === 0) return null;

  const ratings = points.map((p) => p.rating);
  const minR = Math.min(...ratings) - 25;
  const maxR = Math.max(...ratings) + 25;
  const span = Math.max(60, maxR - minR);
  const denom = Math.max(1, points.length - 1);

  const coords = points.map((pt, i) => ({
    pt,
    x: padX + (i / denom) * innerW,
    y: padY + (1 - (pt.rating - minR) / span) * innerH,
  }));

  const path = coords
    .map(
      (c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`,
    )
    .join(' ');

  return (
    <svg
      className="puzzle-stats-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Puzzle rating trend over the last ${points.length} puzzles, currently ${points[points.length - 1].rating}`}
    >
      <line
        x1={padX}
        y1={height - padY}
        x2={width - padX}
        y2={height - padY}
        stroke="var(--border-subtle)"
        strokeWidth="1"
      />
      <path
        d={path}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {coords.map(({ pt, x, y }) => (
        <circle
          key={pt.index}
          cx={x}
          cy={y}
          r={2.5}
          fill={
            pt.delta > 0
              ? 'var(--class-good)'
              : pt.delta < 0
                ? 'var(--class-blunder)'
                : 'var(--accent)'
          }
        />
      ))}
    </svg>
  );
}

function DailyActivitySvg({
  days,
}: {
  days: { dateKey: string; label: string; count: number }[];
}) {
  const width = 320;
  const height = 68;
  const padX = 6;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxCount = Math.max(1, ...days.map((d) => d.count));
  const barGap = 4;
  const barW = Math.max(6, (innerW - barGap * (days.length - 1)) / days.length);

  return (
    <svg
      className="puzzle-stats-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Puzzles solved per day over the last ${days.length} days`}
    >
      {days.map((d, i) => {
        const h = d.count > 0 ? Math.max(4, (d.count / maxCount) * innerH) : 2;
        const x = padX + i * (barW + barGap);
        const y = height - padY - h;
        return (
          <rect
            key={d.dateKey}
            x={x}
            y={y}
            width={barW}
            height={h}
            rx={1.5}
            fill={d.count > 0 ? 'var(--accent)' : 'var(--border-subtle)'}
          >
            <title>
              {d.label}: {d.count} solved
            </title>
          </rect>
        );
      })}
    </svg>
  );
}

export function PuzzleStats({
  progress,
  summary,
  onSelectThemeToPractice,
}: PuzzleStatsProps) {
  const remaining = Math.max(0, MIN_PUZZLES_FOR_STATS - summary.totalAttempted);

  if (summary.totalAttempted < MIN_PUZZLES_FOR_STATS) {
    return (
      <div
        id="puzzle-stats-empty"
        className="puzzle-stats-empty"
        aria-label="Puzzle statistics"
      >
        <div className="empty-state__icon" aria-hidden="true">
          <Icon name="barChart" size={20} />
        </div>
        <h3 className="empty-state__title">Puzzle Stats</h3>
        <p className="empty-state__text">
          Solve {remaining} more {remaining === 1 ? 'puzzle' : 'puzzles'} to
          unlock your rating trend, level breakdown, and weakest theme report.
        </p>
        <p className="empty-state__progress">
          {summary.totalAttempted} / {MIN_PUZZLES_FOR_STATS} puzzles attempted
        </p>
      </div>
    );
  }

  const weakestTheme = summary.byTheme[0] ?? null;

  return (
    <div
      id="puzzle-stats-panel"
      className="puzzle-stats-panel"
      aria-label="Puzzle statistics"
    >
      {/* Top KPI Row */}
      <div className="puzzle-stats-kpis">
        <div className="puzzle-kpi">
          <span className="puzzle-kpi__label">Rating</span>
          <span className="puzzle-kpi__val">{progress.rating}</span>
        </div>
        <div className="puzzle-kpi">
          <span className="puzzle-kpi__label">Solved</span>
          <span className="puzzle-kpi__val">{summary.totalSolved}</span>
        </div>
        <div className="puzzle-kpi">
          <span className="puzzle-kpi__label">Current streak</span>
          <span className="puzzle-kpi__val">{progress.streak}</span>
        </div>
        <div className="puzzle-kpi">
          <span className="puzzle-kpi__label">Best streak</span>
          <span className="puzzle-kpi__val">{progress.bestStreak}</span>
        </div>
      </div>

      {/* Rating trend (last 30 puzzles) */}
      {summary.ratingTrendLast30.length > 0 && (
        <div className="puzzle-stats-block">
          <div className="puzzle-stats-block__head">
            <h4 className="puzzle-stats-block__title">
              Rating trend (last {summary.ratingTrendLast30.length})
            </h4>
            <span className="puzzle-stats-block__meta">{progress.rating}</span>
          </div>
          <RatingTrendSvg points={summary.ratingTrendLast30} />
        </div>
      )}

      {/* Solved per day (last 14 days) */}
      <div className="puzzle-stats-block">
        <div className="puzzle-stats-block__head">
          <h4 className="puzzle-stats-block__title">
            Solved per day (last 14 days)
          </h4>
          <span className="puzzle-stats-block__meta">
            Today: {summary.todaySolved}
          </span>
        </div>
        <DailyActivitySvg days={summary.solvedPerDayLast14} />
      </div>

      {/* Accuracy by level */}
      <div className="puzzle-stats-block">
        <h4 className="puzzle-stats-block__title">Accuracy by level</h4>
        <div className="puzzle-stats-bars">
          {summary.byLevel.map((row) => (
            <div key={row.level} className="puzzle-bar-row">
              <span className="puzzle-bar-row__label">{row.label}</span>
              <div className="puzzle-bar-row__track">
                <div
                  className="puzzle-bar-row__fill"
                  style={{ width: `${row.accuracyPct ?? 0}%` }}
                />
              </div>
              <span className="puzzle-bar-row__val">
                {row.accuracyPct !== null ? `${row.accuracyPct}%` : '–'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Accuracy & avg time by theme */}
      {summary.byTheme.length > 0 && (
        <div className="puzzle-stats-block">
          <div className="puzzle-stats-block__head">
            <h4 className="puzzle-stats-block__title">Themes</h4>
            {weakestTheme && (
              <span className="puzzle-stats-block__weak">
                Weakest: {getThemeInfo(weakestTheme.theme).name}
              </span>
            )}
          </div>
          <div className="puzzle-stats-bars">
            {summary.byTheme.slice(0, 8).map((row, idx) => {
              const info = getThemeInfo(row.theme);
              const isWeakest = idx === 0 && row.accuracyPct < 80;
              return (
                <div
                  key={row.theme}
                  className={`puzzle-bar-row ${
                    isWeakest ? 'puzzle-bar-row--weak' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="puzzle-bar-row__link"
                    title={`Practice ${info.name} puzzles`}
                    onClick={() => onSelectThemeToPractice?.(row.theme)}
                  >
                    {info.name}
                  </button>
                  <div className="puzzle-bar-row__track">
                    <div
                      className={`puzzle-bar-row__fill ${
                        isWeakest ? 'puzzle-bar-row__fill--weak' : ''
                      }`}
                      style={{ width: `${row.accuracyPct}%` }}
                    />
                  </div>
                  <span className="puzzle-bar-row__val">
                    {row.accuracyPct}% · {row.avgTimeSec}s
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
