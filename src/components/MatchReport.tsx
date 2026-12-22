import { useMemo } from 'react';
import { triggerFileDownload } from '../data/exportImport';
import type { MoveRecord as GameMove } from '../game/types';
import type {
  KeyMomentTourItem,
  WatchEvalPoint,
  WatchMatchReport,
} from '../watch/report';
import { BotComparison } from './BotComparison';
import { MoveClassGlyph } from './MoveBadge';
import { Icon } from './Icons';

interface MatchReportProps {
  report: WatchMatchReport;
  isFinishingAnalysis: boolean;
  analyzedCount: number;
  totalPlies: number;
  selectedMove: GameMove | null;
  displayedFen: string;
  annotatedPgn: string;
  activeTourIndex: number | null;
  isTourActive: boolean;
  onJumpToPly: (ply: number) => void;
  onWhyThisMove: (ply: number) => void;
  onStartTour: () => void;
  onStopTour: () => void;
  onTourPrev: () => void;
  onTourNext: () => void;
  onRematch: () => void;
  onSwapColors: () => void;
  onNewSetup: () => void;
  onGoHome: () => void;
  onPlayFromHere: (fen: string) => void;
  onReviewGame?: () => void;
}

const EVAL_CAP_CP = 600;

function EvalGraph({
  points,
  activePly,
  onJumpToPly,
}: {
  points: WatchEvalPoint[];
  activePly: number | null;
  onJumpToPly: (ply: number) => void;
}) {
  const width = 320;
  const height = 96;
  const padX = 8;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const denom = Math.max(1, points.length - 1);
    return points.map((pt, idx) => {
      const clamped = Math.max(-EVAL_CAP_CP, Math.min(EVAL_CAP_CP, pt.whiteCp));
      const x = padX + (idx / denom) * innerW;
      const y = midY - (clamped / EVAL_CAP_CP) * (innerH / 2);
      return { pt, x, y };
    });
  }, [innerH, innerW, midY, points]);

  if (points.length === 0) {
    return (
      <div className="match-eval-graph match-eval-graph--empty">
        No moves to chart.
      </div>
    );
  }

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${midY.toFixed(1)} L${coords[0].x.toFixed(1)},${midY.toFixed(1)} Z`;

  return (
    <div className="match-eval-graph" aria-label="Evaluation graph from White's perspective">
      <div className="match-eval-graph__head">
        <span className="watch-card-title">Eval graph (White)</span>
        <span className="match-eval-graph__hint">Click any dot to jump</span>
      </div>
      <svg
        className="match-eval-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Game evaluation curve"
      >
        <line
          x1={padX}
          y1={midY}
          x2={width - padX}
          y2={midY}
          stroke="var(--border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <path d={areaPath} fill="var(--accent-subtle)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />

        {coords.map(({ pt, x, y }) => {
          const isActive = activePly === pt.ply;
          if (!pt.isMistake && !isActive) return null;
          const color = pt.moveClass
            ? `var(--class-${pt.moveClass})`
            : 'var(--accent)';
          const stroke = pt.color === 'w' ? 'var(--piece-white-dot)' : 'var(--piece-black-dot)';
          return (
            <g
              key={pt.ply}
              className="match-eval-dot"
              onClick={() => onJumpToPly(pt.ply)}
              role="button"
              tabIndex={0}
              aria-label={`Jump to move ${pt.moveNumber} ${pt.san}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onJumpToPly(pt.ply);
                }
              }}
            >
              {pt.color === 'w' ? (
                <circle
                  cx={x}
                  cy={y}
                  r={isActive ? 4.8 : 3.6}
                  fill={color}
                  stroke={stroke}
                  strokeWidth="1.2"
                />
              ) : (
                <rect
                  x={x - (isActive ? 4 : 3.2)}
                  y={y - (isActive ? 4 : 3.2)}
                  width={isActive ? 8 : 6.4}
                  height={isActive ? 8 : 6.4}
                  fill={color}
                  stroke={stroke}
                  strokeWidth="1.2"
                />
              )}
              <title>
                {pt.moveNumber}.{pt.color === 'b' ? '..' : ''} {pt.san} (
                {pt.color === 'w' ? 'White' : 'Black'})
              </title>
            </g>
          );
        })}
      </svg>
      <div className="match-eval-graph__legend">
        <span>Circle = White mistake</span>
        <span>Square = Black mistake</span>
      </div>
    </div>
  );
}

export function MatchReport({
  report,
  isFinishingAnalysis,
  analyzedCount,
  totalPlies,
  selectedMove,
  displayedFen,
  annotatedPgn,
  activeTourIndex,
  isTourActive,
  onJumpToPly,
  onWhyThisMove,
  onStartTour,
  onStopTour,
  onTourPrev,
  onTourNext,
  onRematch,
  onSwapColors,
  onNewSetup,
  onGoHome,
  onPlayFromHere,
  onReviewGame,
}: MatchReportProps) {
  const progressPct =
    totalPlies > 0 ? Math.min(100, Math.round((analyzedCount / totalPlies) * 100)) : 100;

  const activeMoment: KeyMomentTourItem | null =
    activeTourIndex !== null ? (report.keyMoments[activeTourIndex] ?? null) : null;

  const handleDownloadPgn = () => {
    const datePart = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      annotatedPgn,
      `chess-coach-watch-${datePart}.pgn`,
      'application/x-chess-pgn',
    );
  };

  return (
    <div id="watch-match-report" className="match-report" aria-label="Match report">
      {isFinishingAnalysis && (
        <div className="match-report-progress" role="status">
          <div className="match-report-progress__head">
            <span className="spinner" aria-hidden="true" />
            <span>
              Analyzing remaining moves ({analyzedCount}/{totalPlies})…
            </span>
          </div>
          <div className="match-report-progress__track">
            <div
              className="match-report-progress__fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Header */}
      <section className="match-report-header">
        <div className="match-report-header__top">
          <h3 className="match-report-header__title">{report.resultLabel}</h3>
          <span className="match-report-header__eval">
            {report.finalEvalFormatted}
          </span>
        </div>
        <p className="match-report-header__detail">{report.resultDetail}</p>
        <div className="match-report-header__meta">
          <span>{report.opening}</span>
          <span>{report.totalMoves} moves</span>
          {report.drawReasonLabel && <span>{report.drawReasonLabel}</span>}
        </div>
      </section>

      {/* Side-by-side bot cards */}
      <BotComparison
        white={report.white}
        black={report.black}
        onJumpToPly={onJumpToPly}
      />

      {/* Verdict */}
      <section className="match-report-verdict" aria-label="Match verdict">
        <h4 className="match-report-verdict__title">{report.verdictTitle}</h4>
        <p className="match-report-verdict__text">{report.verdictText}</p>
      </section>

      {/* Eval graph */}
      <EvalGraph
        points={report.evalSeries}
        activePly={selectedMove?.ply ?? null}
        onJumpToPly={onJumpToPly}
      />

      {/* Key Moments Tour */}
      {report.keyMoments.length > 0 && (
        <section className="match-tour-card" aria-label="Key moments tour">
          <div className="match-tour-card__head">
            <h4 className="watch-card-title">
              Key moments ({report.keyMoments.length})
            </h4>
            {!isTourActive ? (
              <button
                id="watch-key-moments-tour-btn"
                type="button"
                className="btn btn--xs btn--accent"
                onClick={onStartTour}
              >
                <Icon name="play" size={12} />
                <span>Key moments tour</span>
              </button>
            ) : (
              <div className="match-tour-card__controls">
                <button
                  type="button"
                  className="btn btn--xs"
                  disabled={activeTourIndex === null || activeTourIndex <= 0}
                  onClick={onTourPrev}
                >
                  Prev
                </button>
                <button
                  type="button"
                  className="btn btn--xs"
                  disabled={
                    activeTourIndex === null ||
                    activeTourIndex >= report.keyMoments.length - 1
                  }
                  onClick={onTourNext}
                >
                  Next
                </button>
                <button
                  type="button"
                  className="btn btn--xs btn--ghost"
                  onClick={onStopTour}
                >
                  Stop
                </button>
              </div>
            )}
          </div>

          {activeMoment && (
            <div className="match-tour-card__active">
              <strong>
                Moment {(activeTourIndex ?? 0) + 1}/{report.keyMoments.length}:
              </strong>{' '}
              {activeMoment.headline}
            </div>
          )}

          <ul className="match-tour-list">
            {report.keyMoments.map((km, idx) => (
              <li key={km.ply}>
                <button
                  type="button"
                  className={`match-tour-item ${
                    activeTourIndex === idx ? 'match-tour-item--active' : ''
                  }`}
                  onClick={() => onWhyThisMove(km.ply)}
                >
                  <span
                    className="move-list__mark"
                    style={{ color: `var(--class-${km.moveClass})` }}
                    aria-hidden="true"
                  >
                    <MoveClassGlyph moveClass={km.moveClass} size={13} />
                  </span>
                  <span className="match-tour-item__label">{km.headline}</span>
                  <span className="match-tour-item__swing">
                    {km.swingWinPct}%
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Selected move "Why this move?" shortcut */}
      {selectedMove && (
        <div className="match-selected-bar">
          <span className="match-selected-bar__text">
            Selected: <strong>{selectedMove.moveNumber}.{selectedMove.color === 'b' ? '..' : ''} {selectedMove.san}</strong>
          </span>
          <button
            id="report-why-move-btn"
            type="button"
            className="btn btn--xs btn--accent"
            onClick={() => onWhyThisMove(selectedMove.ply)}
          >
            <Icon name="lightbulb" size={12} />
            <span>Why this move?</span>
          </button>
        </div>
      )}

      {/* Actions */}
      <div className="match-report-actions">
        {onReviewGame && (
          <button
            id="report-review-game-btn"
            type="button"
            className="btn btn--sm btn--accent"
            onClick={onReviewGame}
          >
            <Icon name="coach" size={13} />
            <span>Review game</span>
          </button>
        )}
        <button
          id="report-rematch-btn"
          type="button"
          className={`btn btn--sm ${onReviewGame ? '' : 'btn--accent'}`}
          onClick={onRematch}
        >
          <Icon name="replay" size={13} />
          <span>Rematch</span>
        </button>
        <button
          id="report-swap-btn"
          type="button"
          className="btn btn--sm"
          onClick={onSwapColors}
        >
          <Icon name="flip" size={13} />
          <span>Swap colors</span>
        </button>
        <button
          id="report-play-from-here-btn"
          type="button"
          className="btn btn--sm"
          onClick={() => onPlayFromHere(displayedFen)}
        >
          <Icon name="play" size={13} />
          <span>Play from here</span>
        </button>
        <button
          id="report-download-pgn-btn"
          type="button"
          className="btn btn--sm"
          onClick={handleDownloadPgn}
        >
          <Icon name="download" size={13} />
          <span>Download PGN</span>
        </button>
        <button
          id="report-new-setup-btn"
          type="button"
          className="btn btn--sm"
          onClick={onNewSetup}
        >
          <Icon name="sliders" size={13} />
          <span>New setup</span>
        </button>
        <button
          id="report-home-btn"
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={onGoHome}
        >
          <Icon name="home" size={13} />
          <span>Home</span>
        </button>
      </div>
    </div>
  );
}
