import { useMemo, useState } from 'react';
import type { Color } from 'chess.js';
import type { SavedGame } from '../history/storage';
import { isDuplicateImportGame } from '../import/convert';
import {
  MAX_BATCH_IMPORT,
  type ImportTimeClass,
  type ParsedImportGame,
} from '../import/pgnParser';
import { Icon } from './Icons';
import { Select } from './ui/Select';

interface ImportGameListProps {
  username: string;
  games: ParsedImportGame[];
  existingSavedGames: SavedGame[];
  hiddenVariantsCount: number;
  hasMoreArchives?: boolean;
  isLoadingMore?: boolean;
  onLoadOlder?: () => void;
  onImportSelected: (games: ParsedImportGame[]) => void;
}

const TIME_CLASS_LABELS: Record<ImportTimeClass, string> = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  daily: 'Daily',
  unknown: 'Standard',
};

function getPerspectiveForUser(
  game: ParsedImportGame,
  username: string,
): {
  myColor: Color;
  opponentName: string;
  opponentRating: number | null;
  myResult: 'win' | 'loss' | 'draw';
} {
  const lower = username.trim().toLowerCase();
  const isBlack =
    game.blackName.trim().toLowerCase() === lower &&
    game.whiteName.trim().toLowerCase() !== lower;
  const myColor: Color = isBlack ? 'b' : 'w';
  const opponentName = isBlack ? game.whiteName : game.blackName;
  const opponentRating = isBlack ? game.whiteRating : game.blackRating;

  let myResult: 'win' | 'loss' | 'draw' = 'draw';
  if (game.winner !== null) {
    myResult = game.winner === myColor ? 'win' : 'loss';
  }
  return { myColor, opponentName, opponentRating, myResult };
}

export function ImportGameList({
  username,
  games,
  existingSavedGames,
  hiddenVariantsCount,
  hasMoreArchives = false,
  isLoadingMore = false,
  onLoadOlder,
  onImportSelected,
}: ImportGameListProps) {
  const [opponentQuery, setOpponentQuery] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | 'win' | 'loss' | 'draw'>('all');
  const [colorFilter, setColorFilter] = useState<'all' | Color>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | ImportTimeClass>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const enriched = useMemo(
    () =>
      games.map((g) => ({
        game: g,
        ...getPerspectiveForUser(g, username),
        alreadyImported: isDuplicateImportGame(g, existingSavedGames),
      })),
    [existingSavedGames, games, username],
  );

  const visible = useMemo(() => {
    const q = opponentQuery.trim().toLowerCase();
    return enriched.filter((item) => {
      if (resultFilter !== 'all' && item.myResult !== resultFilter) return false;
      if (colorFilter !== 'all' && item.myColor !== colorFilter) return false;
      if (timeFilter !== 'all' && item.game.timeClass !== timeFilter) return false;
      if (q && !item.opponentName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [colorFilter, enriched, opponentQuery, resultFilter, timeFilter]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedGames = useMemo(
    () =>
      enriched
        .filter((e) => selectedSet.has(e.game.tempId) && !e.alreadyImported)
        .map((e) => e.game),
    [enriched, selectedSet],
  );

  const toggleOne = (id: string, disabled: boolean) => {
    if (disabled) return;
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= MAX_BATCH_IMPORT) return prev;
      return [...prev, id];
    });
  };

  const handleSelectVisible = () => {
    const importableVisible = visible
      .filter((v) => !v.alreadyImported)
      .slice(0, MAX_BATCH_IMPORT)
      .map((v) => v.game.tempId);
    setSelectedIds(importableVisible);
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  return (
    <div className="import-list-wrap">
      {hiddenVariantsCount > 0 && (
        <div id="import-variants-notice" className="import-notice" role="note">
          <Icon name="alert" size={13} />
          <span>
            {hiddenVariantsCount} non-standard variant{' '}
            {hiddenVariantsCount === 1 ? 'game was' : 'games were'} hidden
            (Chess960, Crazyhouse, etc. cannot be reviewed).
          </span>
        </div>
      )}

      {/* Filter bar */}
      <div className="import-filter-bar" aria-label="Filter fetched games">
        <div className="history-search-box">
          <Icon name="search" size={13} />
          <input
            id="import-opponent-search"
            type="search"
            className="history-search-input"
            placeholder="Search by opponent…"
            aria-label="Search by opponent"
            value={opponentQuery}
            onChange={(e) => setOpponentQuery(e.target.value)}
          />
        </div>

        <Select
          id="import-filter-result"
          className="select-input"
          aria-label="Filter by result"
          value={resultFilter}
          onChange={(e) =>
            setResultFilter(
              e.target.value as 'all' | 'win' | 'loss' | 'draw',
            )
          }
        >
          <option value="all">All results</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
          <option value="draw">Draws</option>
        </Select>

        <Select
          id="import-filter-color"
          className="select-input"
          aria-label="Filter by color"
          value={colorFilter}
          onChange={(e) => setColorFilter(e.target.value as 'all' | Color)}
        >
          <option value="all">Both colors</option>
          <option value="w">White</option>
          <option value="b">Black</option>
        </Select>

        <Select
          id="import-filter-time"
          className="select-input"
          aria-label="Filter by time class"
          value={timeFilter}
          onChange={(e) =>
            setTimeFilter(e.target.value as 'all' | ImportTimeClass)
          }
        >
          <option value="all">All speeds</option>
          <option value="bullet">Bullet</option>
          <option value="blitz">Blitz</option>
          <option value="rapid">Rapid</option>
          <option value="daily">Daily</option>
        </Select>
      </div>

      {/* Batch selection toolbar */}
      <div className="import-selection-bar">
        <div className="import-selection-bar__left">
          <button
            id="import-select-visible-btn"
            type="button"
            className="btn btn--xs"
            onClick={handleSelectVisible}
          >
            Select visible
          </button>
          {selectedGames.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={handleClearSelection}
            >
              Clear ({selectedGames.length})
            </button>
          )}
          <span className="import-selection-bar__note">
            Up to {MAX_BATCH_IMPORT} games per batch · Showing {visible.length}{' '}
            of {games.length}
          </span>
        </div>

        <button
          id="import-selected-btn"
          type="button"
          className="btn btn--accent btn--sm"
          disabled={selectedGames.length === 0}
          onClick={() => onImportSelected(selectedGames)}
        >
          <Icon name="download" size={13} />
          <span>
            {selectedGames.length === 1
              ? 'Import and review'
              : selectedGames.length > 1
                ? `Import ${selectedGames.length} games`
                : 'Import and review'}
          </span>
        </button>
      </div>

      {/* Scrollable games list */}
      {visible.length === 0 ? (
        <div className="import-empty-list">
          No standard chess games match the current filters.
        </div>
      ) : (
        <ul className="import-game-list" aria-label="Fetched games">
          {visible.map(({ game, myColor, opponentName, opponentRating, myResult, alreadyImported }) => {
            const checked = selectedSet.has(game.tempId) && !alreadyImported;
            const atCap =
              !checked && selectedGames.length >= MAX_BATCH_IMPORT;
            return (
              <li
                key={game.tempId}
                className={`import-game-row ${
                  checked ? 'import-game-row--selected' : ''
                } ${alreadyImported ? 'import-game-row--imported' : ''}`}
              >
                <label className="import-game-row__label">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={alreadyImported || atCap}
                    onChange={() =>
                      toggleOne(game.tempId, alreadyImported || atCap)
                    }
                  />

                  <span
                    className={`result-marker result-marker--${myResult}`}
                    aria-hidden="true"
                  />

                  <div className="import-game-row__main">
                    <div className="import-game-row__top">
                      <strong className="import-game-row__opponent">
                        vs {opponentName}
                        {opponentRating ? ` (${opponentRating})` : ''}
                      </strong>
                      <span className="import-game-row__result">
                        {myResult === 'win'
                          ? 'Win'
                          : myResult === 'loss'
                            ? 'Loss'
                            : 'Draw'}{' '}
                        · {game.resultReason}
                      </span>
                    </div>
                    <div className="import-game-row__meta">
                      <span>{game.dateDisplay}</span>
                      <span>{myColor === 'w' ? 'White' : 'Black'}</span>
                      <span>{TIME_CLASS_LABELS[game.timeClass]}</span>
                      <span>{game.moveCount} moves</span>
                      <span>{game.opening}</span>
                    </div>
                  </div>

                  {alreadyImported && (
                    <span className="import-imported-tag">Imported</span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {hasMoreArchives && onLoadOlder && (
        <div className="import-load-more">
          <button
            id="import-load-older-btn"
            type="button"
            className="btn btn--sm"
            disabled={isLoadingMore}
            onClick={onLoadOlder}
          >
            {isLoadingMore ? (
              <>
                <span className="spinner" aria-hidden="true" />
                <span>Loading older games…</span>
              </>
            ) : (
              <span>Load older games</span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
