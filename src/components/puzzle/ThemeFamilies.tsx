import { useMemo, useState } from 'react';
import { getThemeInfo } from '../../puzzles/themes';
import {
  groupThemesByFamily,
  themeFamilyOf,
  type ThemeFamilyId,
} from '../../puzzles/themeFamilies';
import { Icon } from '../Icons';

interface ThemeFamiliesProps {
  selectedTheme: string;
  themeCounts: Record<string, number>;
  weakestThemes: string[];
  onSelectTheme: (theme: string) => void;
}

/**
 * Theme picker: search, one row of families, then only the chosen family's
 * themes. Searching shows matches from every family instead.
 */
export function ThemeFamilies({
  selectedTheme,
  themeCounts,
  weakestThemes,
  onSelectTheme,
}: ThemeFamiliesProps) {
  const groups = useMemo(() => groupThemesByFamily(themeCounts), [themeCounts]);
  const [family, setFamily] = useState<ThemeFamilyId>(() =>
    selectedTheme ? themeFamilyOf(selectedTheme) : weakestThemes[0] ? themeFamilyOf(weakestThemes[0]) : 'tactics',
  );
  const [query, setQuery] = useState('');
  const weak = useMemo(() => new Set(weakestThemes), [weakestThemes]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    if (q) {
      return groups
        .flatMap((g) => g.themes)
        .filter(({ id }) => {
          const meta = getThemeInfo(id);
          return meta.name.toLowerCase().includes(q) || id.toLowerCase().includes(q);
        })
        .slice(0, 24);
    }
    return groups.find((g) => g.family.id === family)?.themes ?? groups[0]?.themes ?? [];
  }, [family, groups, q]);

  const selectedName = selectedTheme ? getThemeInfo(selectedTheme).name : '';

  return (
    <div className="pthemes">
      <div className="pthemes__top">
        <label className="pthemes__search">
          <Icon name="search" size={13} />
          <input
            id="puzzle-theme-search"
            type="search"
            placeholder="Search themes"
            aria-label="Search puzzle themes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          id="puzzle-theme-any"
          type="button"
          className={`pthemes__chip ${selectedTheme === '' ? 'pthemes__chip--on' : ''}`}
          aria-pressed={selectedTheme === ''}
          onClick={() => onSelectTheme('')}
        >
          Any theme
        </button>
        {selectedTheme && (
          <span className="pthemes__picked" aria-live="polite">
            Picked: {selectedName}
          </span>
        )}
      </div>

      {!q && (
        <div className="pthemes__families" role="tablist" aria-label="Theme families">
          {groups.map((g) => (
            <button
              key={g.family.id}
              id={`puzzle-family-${g.family.id}`}
              type="button"
              role="tab"
              aria-selected={family === g.family.id}
              className="pthemes__family"
              onClick={() => setFamily(g.family.id)}
            >
              {g.family.label}
              {selectedTheme && themeFamilyOf(selectedTheme) === g.family.id && (
                <span className="pthemes__dot" aria-label="(has your pick)" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="pthemes__chips" role="list" aria-label={q ? 'Matching themes' : 'Themes'}>
        {shown.length === 0 && <p className="pthemes__empty">No theme matches “{query}”.</p>}
        {shown.map(({ id, count }) => {
          const meta = getThemeInfo(id);
          return (
            <button
              key={id}
              id={`puzzle-theme-${id}`}
              type="button"
              role="listitem"
              className={`pthemes__chip ${selectedTheme === id ? 'pthemes__chip--on' : ''}`}
              aria-pressed={selectedTheme === id}
              title={meta.description}
              onClick={() => onSelectTheme(id)}
            >
              {weak.has(id) && <span className="pthemes__weak">Weak spot</span>}
              <span>{meta.name}</span>
              <span className="pthemes__count">{count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
