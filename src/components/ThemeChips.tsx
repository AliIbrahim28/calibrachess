import { useMemo, useState } from 'react';
import { getThemeInfo, SECONDARY_META_THEMES } from '../puzzles/themes';
import { Icon } from './Icons';

interface ThemeChipsProps {
  selectedTheme: string;
  themeCounts: Record<string, number>;
  weakestThemes: string[];
  onSelectTheme: (theme: string) => void;
}

export function ThemeChips({
  selectedTheme,
  themeCounts,
  weakestThemes,
  onSelectTheme,
}: ThemeChipsProps) {
  const [query, setQuery] = useState('');

  const { suggested, others } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const entries = Object.entries(themeCounts)
      .filter(([, count]) => count > 0)
      .map(([id, count]) => ({
        id,
        count,
        meta: getThemeInfo(id),
        isMeta: SECONDARY_META_THEMES.has(id),
      }))
      .filter((item) => {
        if (!q) return true;
        return (
          item.meta.name.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.meta.description.toLowerCase().includes(q)
        );
      });

    const weakSet = new Set(weakestThemes);
    const suggestedList = entries
      .filter((e) => weakSet.has(e.id))
      .sort(
        (a, b) =>
          weakestThemes.indexOf(a.id) - weakestThemes.indexOf(b.id),
      );

    const rest = entries
      .filter((e) => !weakSet.has(e.id))
      .sort((a, b) => {
        if (a.isMeta !== b.isMeta) return a.isMeta ? 1 : -1;
        return b.count - a.count || a.meta.name.localeCompare(b.meta.name);
      });

    return {
      suggested: suggestedList,
      others: rest,
    };
  }, [query, themeCounts, weakestThemes]);

  return (
    <div className="puzzle-themes-box" aria-label="Theme filter">
      <div className="puzzle-themes-box__head">
        <div className="history-search-wrap puzzle-themes-search">
          <Icon name="search" size={13} className="history-search-icon" />
          <input
            id="puzzle-theme-search"
            type="search"
            className="text-input history-search-input"
            placeholder="Filter themes (fork, pin, mate…)"
            aria-label="Search puzzle themes"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {selectedTheme && (
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            onClick={() => onSelectTheme('')}
          >
            Clear
          </button>
        )}
      </div>

      {suggested.length > 0 && (
        <div className="puzzle-themes-group">
          <span className="puzzle-themes-group__label">Suggested for you</span>
          <div className="puzzle-theme-chips" role="list">
            {suggested.map((item) => (
              <button
                key={item.id}
                type="button"
                role="listitem"
                className={`puzzle-theme-chip puzzle-theme-chip--suggested ${
                  selectedTheme === item.id ? 'puzzle-theme-chip--active' : ''
                }`}
                aria-pressed={selectedTheme === item.id}
                title={item.meta.description}
                onClick={() => onSelectTheme(item.id)}
              >
                <span>{item.meta.name}</span>
                <span className="puzzle-theme-chip__count">{item.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="puzzle-theme-chips puzzle-theme-chips--scroll" role="list">
        <button
          id="puzzle-theme-any"
          type="button"
          role="listitem"
          className={`puzzle-theme-chip ${
            selectedTheme === '' ? 'puzzle-theme-chip--active' : ''
          }`}
          aria-pressed={selectedTheme === ''}
          onClick={() => onSelectTheme('')}
        >
          <span>Any theme</span>
        </button>

        {others.map((item) => (
          <button
            key={item.id}
            id={`puzzle-theme-${item.id}`}
            type="button"
            role="listitem"
            className={`puzzle-theme-chip ${
              selectedTheme === item.id ? 'puzzle-theme-chip--active' : ''
            }`}
            aria-pressed={selectedTheme === item.id}
            title={item.meta.description}
            onClick={() => onSelectTheme(item.id)}
          >
            <span>{item.meta.name}</span>
            <span className="puzzle-theme-chip__count">{item.count}</span>
          </button>
        ))}

        {suggested.length === 0 && others.length === 0 && (
          <span className="puzzle-themes-empty">No themes match &ldquo;{query}&rdquo;.</span>
        )}
      </div>
    </div>
  );
}
