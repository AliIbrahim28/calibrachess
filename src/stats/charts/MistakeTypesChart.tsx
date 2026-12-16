import type { MistakeTypeStat } from '../computeStats';

interface MistakeTypesChartProps {
  items: MistakeTypeStat[];
}

export function MistakeTypesChart({ items }: MistakeTypesChartProps) {
  const nonZero = items.filter((i) => i.count > 0);
  if (nonZero.length === 0) {
    return (
      <p className="stats-muted">
        No categorized mistakes yet — keep playing clean games.
      </p>
    );
  }

  const maxCount = Math.max(1, ...nonZero.map((i) => i.count));
  const rowH = 20;
  const labelW = 118;
  const valueW = 54;
  const barMaxW = 122;
  const width = labelW + barMaxW + valueW;
  const height = nonZero.length * rowH + 4;

  const summaryText = nonZero
    .slice(0, 4)
    .map((i) => `${i.label}: ${i.count} (${Math.round(i.percent)}%)`)
    .join(', ');

  return (
    <div className="stat-chart-wrap">
      <svg
        className="stat-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Mistake types breakdown: ${summaryText}`}
      >
        <title>{`Mistake types: ${summaryText}`}</title>
        {nonZero.map((item, idx) => {
          const y = idx * rowH + 2;
          const barW = Math.max(4, (item.count / maxCount) * barMaxW);
          return (
            <g key={item.id}>
              <text
                x={labelW - 6}
                y={y + 12}
                textAnchor="end"
                fill="var(--text-secondary)"
                fontSize="9.5"
              >
                {item.label}
              </text>
              <rect
                x={labelW}
                y={y + 4}
                width={barMaxW}
                height={10}
                rx={2}
                fill="var(--bg-surface-2)"
              />
              <rect
                x={labelW}
                y={y + 4}
                width={barW}
                height={10}
                rx={2}
                fill="var(--accent)"
              />
              <text
                x={labelW + barMaxW + 6}
                y={y + 12}
                fill="var(--text-primary)"
                fontSize="9"
                fontFamily="var(--font-sans)"
              >
                {`${item.count} (${Math.round(item.percent)}%)`}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="sr-only">{`Mistake types breakdown: ${summaryText}`}</p>
    </div>
  );
}
