import { useMemo, useState } from 'react';
import { downloadSingleGamePgn } from '../data/exportImport';
import { formatApproxRating } from '../engine/strength';
import {
  DEFAULT_HISTORY_FILTERS,
  filterAndSortGames,
  type HistoryFilterState,
  type HistorySortOption,
} from '../history/filters';
import {
  formatBytes,
  MAX_SAVED_GAMES,
  type SavedGame,
  type StorageUsageInfo,
} from '../history/storage';
import { Icon } from './Icons';
import { ImportProgress } from './ImportProgress';
import { MiniBoardPreview } from './PiecePalette';
import { Select } from './ui/Select';

export interface HistoryTabProps {
  games: SavedGame[];
  activeReviewGameId: string | null;
  trimmedNotice: string | null;
  quotaError: string | null;
  storageUsage: StorageUsageInfo;
  onDismissNotices: () => void;
  onOpenReview: (game: SavedGame) => void;
  onAnalyzeGame: (game: SavedGame) => void;
  onReanalyzeGame?: (game: SavedGame) => void;
  onOpenImport?: () => void;
  onEditPosition?: (fen: string) => void;
  onRenameGame: (id: string, title: string) => void;
  onDeleteGame: (id: string) => void;
  onDeleteAllGames: () => void;
  onStartNewGame: () => void;
}

function formatDateShort(dateIso: string): string {
  const ts = Date.parse(dateIso);
  if (Number.isNaN(ts)) return dateIso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(ts));
  } catch {
    return dateIso.slice(0, 10);
  }
}

export function HistoryTab({
  games,
  activeReviewGameId,
  trimmedNotice,
  quotaError,
  storageUsage,
  onDismissNotices,
  onOpenReview,
  onAnalyzeGame,
  onReanalyzeGame,
  onOpenImport,
  onEditPosition,
  onRenameGame,
  onDeleteGame,
  onDeleteAllGames,
  onStartNewGame,
}: HistoryTabProps) {
  const [filters, setFilters] = useState<HistoryFilterState>(
    DEFAULT_HISTORY_FILTERS,
  );
  const [showFilters, setShowFilters] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [deleteAllPhrase, setDeleteAllPhrase] = useState('');

  const visibleGames = useMemo(
    () => filterAndSortGames(games, filters),
    [filters, games],
  );

  const hasActiveFilter =
    filters.query.trim().length > 0 ||
    filters.result !== 'all' ||
    filters.color !== 'all' ||
    filters.mode !== 'all' ||
    filters.minStrength !== 0 ||
    filters.maxStrength !== 20;

  const beginRename = (game: SavedGame) => {
    setRenamingId(game.id);
    setRenameDraft(game.title);
    setConfirmDeleteId(null);
  };

  const commitRename = (id: string) => {
    onRenameGame(id, renameDraft);
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleConfirmDeleteAll = () => {
    if (deleteAllPhrase.trim() !== 'DELETE') return;
    onDeleteAllGames();
    setConfirmDeleteAllOpen(false);
    setDeleteAllPhrase('');
  };

  if (games.length === 0) {
    return (
      <div className="history-panel" aria-label="Game history">
        <ImportProgress compact />
        {quotaError && (
          <div className="history-notice history-notice--error" role="alert">
            <Icon name="alert" size={14} />
            <span>{quotaError}</span>
          </div>
        )}
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">
            <Icon name="history" size={20} />
          </div>
          <h3 className="empty-state__title">No saved games yet</h3>
          <p className="empty-state__text">
            Finish a game against Stockfish or import games from chess.com or
            Lichess and they will appear here ready to review anytime.
          </p>
          <div className="empty-state__actions">
            <button
              type="button"
              className="btn btn--accent btn--sm"
              onClick={onStartNewGame}
            >
              <Icon name="plus" size={14} />
              <span>Start a game</span>
            </button>
            {onOpenImport && (
              <button
                id="history-empty-import-btn"
                type="button"
                className="btn btn--sm"
                onClick={onOpenImport}
              >
                <Icon name="upload" size={14} />
                <span>Import</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="history-panel" aria-label="Game history">
      <ImportProgress compact />
      {/* Storage notices */}
      {quotaError && (
        <div className="history-notice history-notice--error" role="alert">
          <Icon name="alert" size={14} />
          <span>{quotaError}</span>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Dismiss storage error"
            onClick={onDismissNotices}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      )}

      {!quotaError && storageUsage.nearQuota && (
        <div className="history-notice history-notice--warn" role="status">
          <Icon name="alert" size={14} />
          <span>
            Storage is {Math.round(storageUsage.ratio * 100)}% full (
            {formatBytes(storageUsage.usedBytes)}). Consider exporting your data
            in Settings → Data.
          </span>
        </div>
      )}

      {trimmedNotice && (
        <div className="history-notice" role="status">
          <Icon name="history" size={13} />
          <span>{trimmedNotice}</span>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Dismiss limit notice"
            onClick={onDismissNotices}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      )}

      {/* Search, Sort & Filter toolbar */}
      <div className="history-toolbar">
        <div className="history-search-wrap">
          <Icon name="search" size={13} className="history-search-icon" />
          <input
            id="history-search-input"
            type="search"
            className="text-input history-search-input"
            placeholder="Search opening or title…"
            aria-label="Search games by opening name"
            value={filters.query}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, query: e.target.value }))
            }
          />
        </div>

        <div className="history-toolbar__row">
          <Select
            id="history-sort-select"
            className="select-input history-sort-select"
            aria-label="Sort games"
            value={filters.sortBy}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                sortBy: e.target.value as HistorySortOption,
              }))
            }
          >
            <option value="date-desc">Newest first</option>
            <option value="date-asc">Oldest first</option>
            <option value="accuracy-desc">Highest accuracy</option>
            <option value="accuracy-asc">Lowest accuracy</option>
            <option value="blunders-desc">Most blunders</option>
            <option value="blunders-asc">Fewest blunders</option>
          </Select>

          <button
            id="history-filter-toggle"
            type="button"
            className={`btn btn--xs ${
              showFilters || hasActiveFilter ? 'btn--accent' : ''
            }`}
            aria-expanded={showFilters}
            onClick={() => setShowFilters((v) => !v)}
          >
            <Icon name="sliders" size={12} />
            <span>Filters</span>
          </button>

          {onOpenImport && (
            <button
              id="history-import-btn"
              type="button"
              className="btn btn--xs btn--accent"
              onClick={onOpenImport}
              title="Import games from chess.com, Lichess, or PGN"
            >
              <Icon name="upload" size={12} />
              <span>Import</span>
            </button>
          )}
        </div>

        {showFilters && (
          <div className="history-filters" aria-label="Game filters">
            <div className="history-filter-row">
              <label htmlFor="history-filter-result" className="setting-row__label">
                Result
              </label>
              <Select
                id="history-filter-result"
                className="select-input"
                value={filters.result}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    result: e.target.value as HistoryFilterState['result'],
                  }))
                }
              >
                <option value="all">All results</option>
                <option value="win">Wins</option>
                <option value="loss">Losses</option>
                <option value="draw">Draws</option>
              </Select>
            </div>

            <div className="history-filter-row">
              <label htmlFor="history-filter-color" className="setting-row__label">
                Color
              </label>
              <Select
                id="history-filter-color"
                className="select-input"
                value={filters.color}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    color: e.target.value as HistoryFilterState['color'],
                  }))
                }
              >
                <option value="all">Both sides</option>
                <option value="w">White</option>
                <option value="b">Black</option>
              </Select>
            </div>

            <div className="history-filter-row">
              <label htmlFor="history-filter-mode" className="setting-row__label">
                Mode
              </label>
              <Select
                id="history-filter-mode"
                className="select-input"
                value={filters.mode}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    mode: e.target.value as HistoryFilterState['mode'],
                  }))
                }
              >
                <option value="all">All modes</option>
                <option value="coach">Coach</option>
                <option value="review">Review</option>
                <option value="watch">Watch</option>
                <option value="imported">Imported</option>
                <option value="custom">Custom</option>
              </Select>
            </div>

            <div className="history-filter-row">
              <span className="setting-row__label">Strength</span>
              <div className="history-strength-range">
                <input
                  id="history-filter-min-lvl"
                  type="number"
                  className="text-input text-input--mono history-lvl-input"
                  min={0}
                  max={20}
                  aria-label="Minimum Stockfish level"
                  value={filters.minStrength}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      minStrength: Math.max(
                        0,
                        Math.min(20, Number(e.target.value) || 0),
                      ),
                    }))
                  }
                />
                <span className="history-range-sep">to</span>
                <input
                  id="history-filter-max-lvl"
                  type="number"
                  className="text-input text-input--mono history-lvl-input"
                  min={0}
                  max={20}
                  aria-label="Maximum Stockfish level"
                  value={filters.maxStrength}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      maxStrength: Math.max(
                        0,
                        Math.min(20, Number(e.target.value) || 0),
                      ),
                    }))
                  }
                />
              </div>
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Count line */}
      <div className="history-meta-line">
        <span>
          Showing {visibleGames.length} of {games.length}{' '}
          {games.length === 1 ? 'game' : 'games'} (max {MAX_SAVED_GAMES})
        </span>
      </div>

      {/* Game list */}
      {visibleGames.length === 0 ? (
        <div className="history-empty-filter">
          <p>No games match your current search or filters.</p>
          <button
            type="button"
            className="btn btn--xs"
            onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <ul className="history-list">
          {visibleGames.map((game) => {
            const isSelected = activeReviewGameId === game.id;
            const hasAnalysis = game.moveRecords.length > 0;
            const isWatch = game.mode === 'watch';
            const isImported = game.mode === 'imported';
            const impMeta = game.importMeta;
            const importMatchupLabel =
              isImported && impMeta
                ? impMeta.sideChoice === 'neither'
                  ? `${impMeta.whiteName} vs ${impMeta.blackName}`
                  : `vs ${impMeta.opponentName || 'Opponent'}${impMeta.opponentRating ? ` (${impMeta.opponentRating})` : ''}`
                : null;
            const importSourceLabel =
              impMeta?.source === 'chess.com'
                ? 'chess.com'
                : impMeta?.source === 'lichess'
                  ? 'Lichess'
                  : impMeta?.source === 'file'
                    ? 'File'
                    : impMeta?.source === 'pasted'
                      ? 'Pasted'
                      : 'Imported';
            const importTimeLabel =
              impMeta && impMeta.timeClass !== 'unknown'
                ? impMeta.timeClass[0].toUpperCase() + impMeta.timeClass.slice(1)
                : null;
            const watchMatchupLabel =
              isWatch && game.watchMeta
                ? game.watchMeta.whiteName || game.watchMeta.blackName
                  ? `Watch: ${game.watchMeta.whiteName ?? 'White'} ${formatApproxRating(game.watchMeta.whiteRating)} vs ${game.watchMeta.blackName ?? 'Black'} ${formatApproxRating(game.watchMeta.blackRating)}`
                  : `Watch: ${formatApproxRating(game.watchMeta.whiteRating)} vs ${formatApproxRating(game.watchMeta.blackRating)}`
                : null;
            const isCustom =
              game.mode === 'custom-bot' || game.mode === 'custom-both';
            const isCustomBoth = game.mode === 'custom-both';
            const resultLabel = isWatch
              ? game.watchMeta?.winner === 'w'
                ? 'White won'
                : game.watchMeta?.winner === 'b'
                  ? 'Black won'
                  : game.drawReasonLabel
                    ? `Draw: ${game.drawReasonLabel.toLowerCase()}`
                    : 'Draw'
              : isCustomBoth
                ? 'Both sides'
                : game.result === 'win'
                  ? 'Win'
                  : game.result === 'loss'
                    ? 'Loss'
                    : 'Draw';

            return (
              <li
                key={game.id}
                className={`history-card ${
                  isSelected ? 'history-card--active' : ''
                }`}
                data-game-id={game.id}
                data-result={game.result}
                data-mode={game.mode}
              >
                <button
                  type="button"
                  className="history-card__main"
                  onClick={() => onOpenReview(game)}
                >
                  <div className="history-card__top">
                    <span className="history-card__result-group">
                      {isCustom && game.startFen && (
                        <MiniBoardPreview fen={game.startFen} size={34} />
                      )}
                      <span
                        className={`result-marker result-marker--${game.result}`}
                        aria-hidden="true"
                      />
                      <strong className="history-card__result">
                        {resultLabel}
                      </strong>
                      <span className="history-card__opening">
                        {game.title ||
                          watchMatchupLabel ||
                          importMatchupLabel ||
                          game.opening}
                      </span>
                    </span>
                    <span className="history-card__date">
                      {formatDateShort(game.dateIso)}
                    </span>
                  </div>

                  {(game.title || watchMatchupLabel || importMatchupLabel) && (
                    <div className="history-card__sub-opening">
                      {(watchMatchupLabel || importMatchupLabel) && game.title
                        ? `${watchMatchupLabel || importMatchupLabel} · ${game.opening}`
                        : game.opening}
                    </div>
                  )}

                  <div className="history-card__stats">
                    {isWatch ? (
                      <>
                        <span>Watch</span>
                        <span>{game.moveCount} moves</span>
                        {game.drawReasonLabel && (
                          <span>Draw: {game.drawReasonLabel}</span>
                        )}
                      </>
                    ) : isImported && impMeta ? (
                      <>
                        <span className="history-source-tag">
                          {importSourceLabel}
                        </span>
                        <span>
                          {impMeta.sideChoice === 'neither'
                            ? 'Study'
                            : game.playerColor === 'w'
                              ? 'White'
                              : 'Black'}
                        </span>
                        {importTimeLabel && <span>{importTimeLabel}</span>}
                        <span>{game.moveCount} moves</span>
                      </>
                    ) : isCustom ? (
                      <>
                        <span className="history-source-tag">
                          Custom position
                        </span>
                        <span>
                          {isCustomBoth
                            ? 'Both sides'
                            : game.playerColor === 'w'
                              ? 'White'
                              : 'Black'}
                        </span>
                        {!isCustomBoth && (
                          <span>
                            {game.customBotRating
                              ? `Stockfish ~${game.customBotRating}`
                              : `Stockfish Lvl ${game.skillLevel}`}
                          </span>
                        )}
                        <span>{game.moveCount} moves</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {game.playerColor === 'w' ? 'White' : 'Black'}
                        </span>
                        <span>Stockfish Lvl {game.skillLevel}</span>
                        <span>
                          {game.mode === 'coach' ? 'Coach' : 'Review'}
                        </span>
                        <span>{game.moveCount} moves</span>
                      </>
                    )}
                  </div>

                  <div className="history-card__metrics">
                    {isWatch && game.watchMeta?.report ? (
                      <>
                        <span className="history-metric">
                          W{' '}
                          <strong>
                            {game.watchMeta.report.white.accuracy !== null
                              ? `${Math.round(game.watchMeta.report.white.accuracy)}%`
                              : '—'}
                          </strong>
                        </span>
                        <span className="history-metric">
                          B{' '}
                          <strong>
                            {game.watchMeta.report.black.accuracy !== null
                              ? `${Math.round(game.watchMeta.report.black.accuracy)}%`
                              : '—'}
                          </strong>
                        </span>
                        <span className="history-metric history-metric--blunder">
                          Blunders <strong>{game.blunders}</strong>
                        </span>
                      </>
                    ) : isCustomBoth ? (
                      <span className="history-metric">
                        Both sides · no accuracy tracked
                      </span>
                    ) : (
                      <>
                        <span className="history-metric">
                          Acc{' '}
                          <strong>
                            {game.accuracy !== null
                              ? `${Math.round(game.accuracy)}%`
                              : '—'}
                          </strong>
                        </span>
                        <span className="history-metric history-metric--blunder">
                          Blunders <strong>{game.blunders}</strong>
                        </span>
                        <span className="history-metric history-metric--mistake">
                          Mistakes <strong>{game.mistakes}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </button>

                {/* Inline Rename editor */}
                {renamingId === game.id && (
                  <div className="history-inline-form">
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Optional title or note…"
                      aria-label="Game title or note"
                      value={renameDraft}
                      maxLength={80}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(game.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn--accent btn--xs"
                      onClick={() => commitRename(game.id)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={() => setRenamingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Inline Delete confirm */}
                {confirmDeleteId === game.id && (
                  <div className="history-confirm-row" role="alert">
                    <span>Delete this game?</span>
                    <div className="history-confirm-row__btns">
                      <button
                        type="button"
                        className="btn btn--danger btn--xs"
                        onClick={() => {
                          onDeleteGame(game.id);
                          setConfirmDeleteId(null);
                        }}
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Row actions */}
                <div className="history-card__actions">
                  <button
                    type="button"
                    className="btn btn--xs"
                    onClick={() => onOpenReview(game)}
                  >
                    <Icon name="eye" size={12} />
                    <span>Review</span>
                  </button>

                  {!hasAnalysis ? (
                    <button
                      type="button"
                      className="btn btn--accent btn--xs"
                      onClick={() => onAnalyzeGame(game)}
                    >
                      <span>Analyze now</span>
                    </button>
                  ) : (
                    onReanalyzeGame && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        title="Re-run analysis at current depth setting"
                        onClick={() => onReanalyzeGame(game)}
                      >
                        <Icon name="replay" size={12} />
                        <span>Re-analyze</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    aria-label={`Rename game ${game.title || game.opening}`}
                    title="Rename"
                    onClick={() => beginRename(game)}
                  >
                    <Icon name="edit" size={12} />
                    <span>Rename</span>
                  </button>

                  {onEditPosition && (game.startFen || game.finalFen) && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      title={
                        game.startFen
                          ? 'Edit start position in Board Editor'
                          : 'Edit final position in Board Editor'
                      }
                      onClick={() =>
                        onEditPosition(game.startFen || game.finalFen)
                      }
                    >
                      <Icon name="sliders" size={12} />
                      <span>
                        {game.startFen ? 'Edit start' : 'Edit pos'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    aria-label={`Download PGN for ${game.title || game.opening}`}
                    title="Download PGN"
                    onClick={() => downloadSingleGamePgn(game)}
                  >
                    <Icon name="download" size={12} />
                    <span>PGN</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    aria-label={`Delete game ${game.title || game.opening}`}
                    title="Delete"
                    onClick={() => {
                      setRenamingId(null);
                      setConfirmDeleteId((curr) =>
                        curr === game.id ? null : game.id,
                      );
                    }}
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Delete all history with typed DELETE confirmation */}
      <div className="history-footer">
        {!confirmDeleteAllOpen ? (
          <button
            id="history-delete-all-btn"
            type="button"
            className="btn btn--ghost btn--xs"
            onClick={() => setConfirmDeleteAllOpen(true)}
          >
            <Icon name="trash" size={12} />
            <span>Delete all history</span>
          </button>
        ) : (
          <div className="history-danger-box" role="alert">
            <p className="history-danger-box__text">
              This removes all {games.length} saved games. Type{' '}
              <strong>DELETE</strong> to confirm:
            </p>
            <div className="history-inline-form">
              <input
                id="history-delete-all-input"
                type="text"
                className="text-input text-input--mono"
                placeholder="Type DELETE"
                aria-label="Type DELETE to confirm deleting all history"
                value={deleteAllPhrase}
                onChange={(e) => setDeleteAllPhrase(e.target.value)}
              />
              <button
                id="history-delete-all-confirm"
                type="button"
                className="btn btn--danger btn--xs"
                disabled={deleteAllPhrase.trim() !== 'DELETE'}
                onClick={handleConfirmDeleteAll}
              >
                Delete all
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => {
                  setConfirmDeleteAllOpen(false);
                  setDeleteAllPhrase('');
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default HistoryTab;
