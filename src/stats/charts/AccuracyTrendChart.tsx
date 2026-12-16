import type { AccuracyTrendPoint } from '../computeStats';

interface AccuracyTrendChartProps {
  points: AccuracyTrendPoint[];
}

export function AccuracyTrendChart({ points }: AccuracyTrendChartProps) {
  if (points.length === 0) return null;

  const width = 300;
  const height = 88;
  const padL = 24;
  const padR = 8;
  const padT = 10;
  const padB = 16;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : padL + (idx / (points.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, pt.accuracy));
    const y = padT + ((100 - clamped) / 100) * plotH;
    return { x, y, pt };
  });

  const polylinePoints = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');

  const firstAcc = Math.round(points[0].accuracy);
  const lastAcc = Math.round(points[points.length - 1].accuracy);
  const summaryText = `Accuracy trend across your last ${points.length} games, from ${firstAcc}% to ${lastAcc}%.`;

  return (
    <div className="stat-chart-wrap">
      <svg
        className="stat-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={summaryText}
      >
        <title>{summaryText}</title>
        {/* Horizontal reference lines at 0, 50, 100 */}
        {[0, 50, 100].map((val) => {
          const y = padT + ((100 - val) / 100) * plotH;
          return (
            <g key={val}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <text
                x={padL - 4}
                y={y + 3}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="8"
                fontFamily="var(--font-mono)"
              >
                {val}
              </text>
            </g>
          );
        })}

        {coords.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.75"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />
        )}

        {coords.map(({ x, y, pt }) => (
          <circle
            key={pt.gameId}
            cx={x}
            cy={y}
            r="2.6"
            fill={
              pt.result === 'win'
                ? 'var(--success)'
                : pt.result === 'loss'
                  ? 'var(--danger)'
                  : 'var(--accent)'
            }
          >
            <title>
              {`${pt.opening}: ${Math.round(pt.accuracy)}% (${pt.result})`}
            </title>
          </circle>
        ))}
      </svg>
      <p className="sr-only">{summaryText}</p>
    </div>
  );
}
