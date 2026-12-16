import type { MistakesPerGamePoint } from '../computeStats';

interface MistakesBarChartProps {
  points: MistakesPerGamePoint[];
}

export function MistakesBarChart({ points }: MistakesBarChartProps) {
  if (points.length === 0) return null;

  const width = 300;
  const height = 84;
  const padL = 22;
  const padR = 8;
  const padT = 8;
  const padB = 14;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxTotal = Math.max(
    4,
    ...points.map((p) => p.blunders + p.mistakes + p.inaccuracies),
  );

  const slotW = plotW / Math.max(1, points.length);
  const barW = Math.max(4, Math.min(14, slotW * 0.68));

  const totalBlunders = points.reduce((s, p) => s + p.blunders, 0);
  const totalMistakes = points.reduce((s, p) => s + p.mistakes, 0);
  const totalInaccuracies = points.reduce((s, p) => s + p.inaccuracies, 0);
  const summaryText = `Errors over last ${points.length} games: ${totalBlunders} blunders, ${totalMistakes} mistakes, ${totalInaccuracies} inaccuracies.`;

  return (
    <div className="stat-chart-wrap">
      <svg
        className="stat-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={summaryText}
      >
        <title>{summaryText}</title>

        {[0, Math.ceil(maxTotal / 2), maxTotal].map((tick) => {
          const y = padT + plotH - (tick / maxTotal) * plotH;
          return (
            <g key={tick}>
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
                {tick}
              </text>
            </g>
          );
        })}

        {points.map((pt, idx) => {
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const bH = (pt.blunders / maxTotal) * plotH;
          const mH = (pt.mistakes / maxTotal) * plotH;
          const iH = (pt.inaccuracies / maxTotal) * plotH;

          const yBase = padT + plotH;
          const bY = yBase - bH;
          const mY = bY - mH;
          const iY = mY - iH;

          return (
            <g key={pt.gameId}>
              <title>
                {`Game ${idx + 1}: ${pt.blunders} blunders, ${pt.mistakes} mistakes, ${pt.inaccuracies} inaccuracies`}
              </title>
              {bH > 0 && (
                <rect
                  x={x}
                  y={bY}
                  width={barW}
                  height={bH}
                  fill="var(--class-blunder)"
                />
              )}
              {mH > 0 && (
                <rect
                  x={x}
                  y={mY}
                  width={barW}
                  height={mH}
                  fill="var(--class-mistake)"
                />
              )}
              {iH > 0 && (
                <rect
                  x={x}
                  y={iY}
                  width={barW}
                  height={iH}
                  fill="var(--class-inaccuracy)"
                />
              )}
            </g>
          );
        })}
      </svg>

      <div className="stat-legend" aria-hidden="true">
        <span className="stat-legend__item">
          <span
            className="stat-legend__swatch"
            style={{ backgroundColor: 'var(--class-blunder)' }}
          />
          Blunders
        </span>
        <span className="stat-legend__item">
          <span
            className="stat-legend__swatch"
            style={{ backgroundColor: 'var(--class-mistake)' }}
          />
          Mistakes
        </span>
        <span className="stat-legend__item">
          <span
            className="stat-legend__swatch"
            style={{ backgroundColor: 'var(--class-inaccuracy)' }}
          />
          Inaccuracies
        </span>
      </div>
      <p className="sr-only">{summaryText}</p>
    </div>
  );
}
