import { MOVE_CLASS_META, type MoveClass } from '../analysis/types';
import { MoveClassGlyph } from './MoveBadge';

const LEGEND_ORDER: MoveClass[] = [
  'great',
  'best',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
];

export function ClassLegend() {
  return (
    <details className="class-legend">
      <summary className="class-legend__summary">Move rating legend</summary>
      <ul className="class-legend__list">
        {LEGEND_ORDER.map((moveClass) => {
          const meta = MOVE_CLASS_META[moveClass];
          return (
            <li key={moveClass} className="class-legend__item">
              <span
                className="class-legend__badge"
                style={{ backgroundColor: `var(--class-${moveClass})` }}
                aria-hidden="true"
              >
                <MoveClassGlyph moveClass={moveClass} size={10} />
              </span>
              <span className="class-legend__name">{meta.label}</span>
              <span className="class-legend__desc">{meta.description}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
