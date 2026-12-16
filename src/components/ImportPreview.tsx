import { useMemo, useState } from 'react';
import type { SavedGame } from '../history/storage';
import { isDuplicateImportGame } from '../import/convert';
import {
  MAX_BATCH_IMPORT,
  type ParsedImportGame,
  type SkippedImportGame,
} from '../import/pgnParser';
import { Icon } from './Icons';

interface ImportPreviewProps {
  validGames: ParsedImportGame[];
  skippedGames: SkippedImportGame[];
  truncatedByLimit?: boolean;
  existingSavedGames: SavedGame[];
  onImportSelected: (games: ParsedImportGame[]) => void;
}

export function ImportPreview({
  validGames,
  skippedGames,
  truncatedByLimit = false,
  existingSavedGames,
  onImportSelected,
}: ImportPreviewProps) {
  const enriched = useMemo(
    () =>
      validGames.map((game) => ({
        game,
        alreadyImported: isDuplicateImportGame(game, existingSavedGames),
      })),
    [existingSavedGames, validGames],
  );

  // Default: pre-select all non-duplicate parsed games up to MAX_BATCH_IMPORT
  const defaultIds = useMemo(
    () =>
      enriched
        .filter((e) => !e.alreadyImported)
        .slice(0, MAX_BATCH_IMPORT)
        .map((e) => e.game.tempId),
    [enriched],
  );

  const [manualSelection, setManualSelection] = useState<{
    signature: string;
    ids: string[];
  } | null>(null);

  const signature = useMemo(
    () => validGames.map((g) => g.tempId).join('|'),
    [validGames],
  );

  const selectedIds =
    manualSelection?.signature === signature ? manualSelection.ids : defaultIds;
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
    const next = selectedSet.has(id)
      ? selectedIds.filter((x) => x !== id)
      : selectedIds.length >= MAX_BATCH_IMPORT
        ? selectedIds
        : [...selectedIds, id];
    setManualSelection({ signature, ids: next });
  };

  if (validGames.length === 0 && skippedGames.length === 0) {
    return null;
  }

  return (
    <div id="import-preview-panel" className="import-preview">
      {truncatedByLimit && (
        <div className="import-notice" role="note">
          <Icon name="alert" size={13} />
          <span>
            Only the first 200 games in the file were parsed.
          </span>
        </div>
      )}

      {skippedGames.length > 0 && (
        <div
          id="import-skipped-report"
          className="import-skipped-box"
          role="status"
        >
          <div className="import-skipped-box__head">
            <Icon name="alert" size={13} />
            <strong>
              Skipped {skippedGames.length}{' '}
              {skippedGames.length === 1 ? 'game' : 'games'}
            </strong>
          </div>
          <ul className="import-skipped-list">
            {skippedGames.slice(0, 12).map((sk) => (
              <li key={`${sk.index}-${sk.label}`}>
                <strong>{sk.label}:</strong> {sk.reason}
              </li>
            ))}
            {skippedGames.length > 12 && (
              <li>…and {skippedGames.length - 12} more skipped games.</li>
            )}
          </ul>
        </div>
      )}

      {enriched.length > 0 && (
        <>
          <div className="import-selection-bar">
            <div className="import-selection-bar__left">
              <button
                type="button"
                className="btn btn--xs"
                onClick={() =>
                  setManualSelection({ signature, ids: defaultIds })
                }
              >
                Select up to {MAX_BATCH_IMPORT}
              </button>
              {selectedGames.length > 0 && (
                <button
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={() => setManualSelection({ signature, ids: [] })}
                >
                  Clear
                </button>
              )}
              <span className="import-selection-bar__note">
                {enriched.length} valid{' '}
                {enriched.length === 1 ? 'game' : 'games'} parsed ·{' '}
                {selectedGames.length} selected (max {MAX_BATCH_IMPORT} per
                batch)
              </span>
            </div>

            <button
              id="import-preview-submit-btn"
              type="button"
              className="btn btn--accent btn--sm"
              disabled={selectedGames.length === 0}
              onClick={() => onImportSelected(selectedGames)}
            >
              <Icon name="download" size={13} />
              <span>
                {selectedGames.length === 1
                  ? 'Import and review'
                  : `Import ${selectedGames.length} games`}
              </span>
            </button>
          </div>

          <ul className="import-game-list" aria-label="Parsed PGN preview">
            {enriched.map(({ game, alreadyImported }) => {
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
                    <div className="import-game-row__main">
                      <div className="import-game-row__top">
                        <strong className="import-game-row__opponent">
                          {game.whiteName}
                          {game.whiteRating ? ` (${game.whiteRating})` : ''} vs{' '}
                          {game.blackName}
                          {game.blackRating ? ` (${game.blackRating})` : ''}
                        </strong>
                        <span className="import-game-row__result">
                          {game.resultTag} · {game.resultReason}
                        </span>
                      </div>
                      <div className="import-game-row__meta">
                        <span>{game.dateDisplay}</span>
                        <span>{game.moveCount} moves</span>
                        <span>{game.opening}</span>
                        {Object.keys(game.clockSecondsByPly).length > 0 && (
                          <span>Clocks</span>
                        )}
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
        </>
      )}
    </div>
  );
}
