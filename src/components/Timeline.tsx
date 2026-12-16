import { useMemo } from 'react';
import type { ReviewTimelinePoint } from '../review/walkthrough';

const EVAL_CAP_CP = 600;

interface TimelineProps {
  points: ReviewTimelinePoint[];
  activePly: number;
  mistakePlies: number[];
  onJumpToPly: (ply: number) => void;
}

export function Timeline({
  points,
  activePly,
  mistakePlies,
  onJumpToPly,
}: TimelineProps) {
  const width = 320;
  const height = 38;
  const padX = 8;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const denom = Math.max(1, points.length - 1);
    return points.map((pt, idx) => {
      const clamped = Math.max(
        -EVAL_CAP_CP,
        Math.min(EVAL_CAP_CP, pt.perspectiveCp),
      );
      const x = padX + (idx / denom) * innerW;
      const y = midY - (clamped / EVAL_CAP_CP) * (innerH / 2);
      return { pt, x, y };
    });
  }, [innerH, innerW, midY, points]);

  const activeMistakeIdx = mistakePlies.indexOf(activePly);
  const mistakeCount = mistakePlies.length;

  const linePath = useMemo(() => {
    if (coords.length === 0) return '';
    return coords
      .map(
        (c, idx) =>
          `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`,
      )
      .join(' ');
  }, [coords]);

  const playerPoints = useMemo(
    () => points.filter((p) => p.isPlayerMove),
    [points],
  );

  return (
    <div
      id="review-timeline"
      className="review-timeline"
      aria-label="Game move timeline"
    >
      <div className="review-timeline__head">
        <span className="review-timeline__title">Timeline</span>
        <span id="review-mistake-counter" className="review-timeline__counter">
          {mistakeCount === 0
            ? '0 mistakes'
            : activeMistakeIdx >= 0
              ? `Mistake ${activeMistakeIdx + 1} of ${mistakeCount}`
              : `${mistakeCount} ${mistakeCount === 1 ? 'mistake' : 'mistakes'}`}
        </span>
      </div>

      {coords.length > 0 && (
        <svg
          className="review-timeline__svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Thin evaluation curve across the game"
        >
          <line
            x1={padX}
            y1={midY}
            x2={width - padX}
            y2={midY}
            stroke="var(--border-strong)"
            strokeDasharray="2 3"
            strokeWidth="1"
          />
          <path
            d={linePath}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {coords.map(({ pt, x, y }) => {
            const isCurrent = pt.ply === activePly;
            if (!isCurrent && !pt.isTurningPoint) return null;
            return (
              <circle
                key={`eval-${pt.ply}`}
                cx={x}
                cy={y}
                r={isCurrent ? 3.5 : 2.5}
                fill={
                  pt.moveClass
                    ? `var(--class-${pt.moveClass})`
                    : 'var(--accent)'
                }
                stroke="var(--bg-surface)"
                strokeWidth="1"
                style={{ cursor: 'pointer' }}
                onClick={() => onJumpToPly(pt.ply)}
              />
            );
          })}
        </svg>
      )}

      {playerPoints.length > 0 && (
        <div
          className="review-timeline__dots"
          role="list"
          aria-label="Jump to move by classification"
        >
          {playerPoints.map((pt) => {
            const isCurrent = pt.ply === activePly;
            const dotColor = pt.moveClass
              ? `var(--class-${pt.moveClass})`
              : 'var(--border-strong)';
            return (
              <button
                key={pt.ply}
                type="button"
                role="listitem"
                className={`review-timeline__dot-btn ${
                  isCurrent ? 'review-timeline__dot-btn--active' : ''
                } ${pt.isTurningPoint ? 'review-timeline__dot-btn--tp' : ''}`}
                title={`${pt.moveNumber}.${pt.color === 'b' ? '..' : ''} ${pt.san}${pt.moveClass ? ` (${pt.moveClass})` : ''}${pt.isTurningPoint ? ' · Turning point' : ''}`}
                aria-label={`Jump to move ${pt.moveNumber} ${pt.san}`}
                aria-current={isCurrent ? 'step' : undefined}
                onClick={() => onJumpToPly(pt.ply)}
              >
                <span
                  className="review-timeline__dot"
                  style={{ backgroundColor: dotColor }}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
