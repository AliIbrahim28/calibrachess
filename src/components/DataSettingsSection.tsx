import { useRef, useState } from 'react';
import {
  applyBackupImport,
  exportAllDataToFile,
  exportGamesAsPgnFile,
  gamesLostByMerging,
  resetAllUserSettings,
  validateBackupText,
  type ChessCoachBackup,
} from '../data/exportImport';
import {
  formatBytes,
  MAX_SAVED_GAMES,
  type SavedGame,
  type StorageUsageInfo,
} from '../history/storage';
import { Icon } from './Icons';

interface DataSettingsSectionProps {
  games: SavedGame[];
  storageUsage: StorageUsageInfo;
  cacheCount: number;
  offlineReady: boolean;
  onClearCache: () => void;
  onAfterImport: (mode: 'merge' | 'replace') => void;
  onAfterResetSettings: () => void;
  onShowIntroAgain: () => void;
}

export function DataSettingsSection({
  games,
  storageUsage,
  cacheCount,
  offlineReady,
  onClearCache,
  onAfterImport,
  onAfterResetSettings,
  onShowIntroAgain,
}: DataSettingsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingBackup, setPendingBackup] = useState<ChessCoachBackup | null>(
    null,
  );
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const usagePercent = Math.round(storageUsage.ratio * 100);

  const handleExportAll = () => {
    exportAllDataToFile();
    setImportMessage({
      tone: 'ok',
      text: `Exported ${games.length} ${games.length === 1 ? 'game' : 'games'} and settings (API keys excluded).`,
    });
  };

  const handleExportPgn = () => {
    exportGamesAsPgnFile(games);
    setImportMessage({
      tone: 'ok',
      text: `Downloaded PGN for ${games.length} ${games.length === 1 ? 'game' : 'games'}.`,
    });
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setImportMessage(null);
    setPendingBackup(null);
    setConfirmReplace(false);

    try {
      const text = await file.text();
      const validated = validateBackupText(text, file.size);
      if (!validated.ok) {
        setImportMessage({ tone: 'error', text: validated.error });
        return;
      }
      setPendingBackup(validated.data);
    } catch {
      setImportMessage({
        tone: 'error',
        text: 'Unable to read the selected file.',
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleApplyImport = (mode: 'merge' | 'replace') => {
    if (!pendingBackup) return;
    const summary = applyBackupImport(pendingBackup, mode);
    setPendingBackup(null);
    setConfirmReplace(false);

    if (summary.quotaError) {
      setImportMessage({ tone: 'error', text: summary.quotaError });
    } else if (mode === 'merge') {
      setImportMessage({
        tone: 'ok',
        text:
          `Imported ${summary.importedGames} ${summary.importedGames === 1 ? 'game' : 'games'}, skipped ${summary.skippedDuplicates} ${summary.skippedDuplicates === 1 ? 'duplicate' : 'duplicates'}.` +
          (summary.trimmedOldest > 0
            ? ` The ${summary.trimmedOldest} oldest went over the limit and were removed.`
            : ''),
      });
    } else {
      setImportMessage({
        tone: 'ok',
        text: `Replaced data with ${summary.importedGames} ${summary.importedGames === 1 ? 'game' : 'games'}.`,
      });
    }
    onAfterImport(mode);
  };

  const handleConfirmReset = () => {
    resetAllUserSettings();
    setConfirmResetOpen(false);
    onAfterResetSettings();
  };

  const lostByMerging = pendingBackup ? gamesLostByMerging(pendingBackup, games) : 0;

  return (
    <div className="settings-section" aria-label="Data export and import">
      <div className="coach-section__header">
        <h3 className="settings-section__title">Data</h3>
        {offlineReady && (
          <span className="offline-ready-pill" role="status">
            Offline ready
          </span>
        )}
      </div>

      {/* Storage usage */}
      <div className="storage-meter">
        <div className="setting-row__slider-head">
          <span className="setting-row__label">Approximate storage used</span>
          <span className="setting-row__val">
            {formatBytes(storageUsage.usedBytes)} / ~5 MB ({usagePercent}%)
          </span>
        </div>
        <div className="review-batch-progress" aria-hidden="true">
          <div
            className={`review-batch-progress__fill ${
              storageUsage.nearQuota ? 'review-batch-progress__fill--warn' : ''
            }`}
            style={{ width: `${Math.max(2, Math.min(100, usagePercent))}%` }}
          />
        </div>
      </div>

      {/* Export / Import buttons */}
      <div className="data-actions-grid">
        <button
          id="data-export-all-btn"
          type="button"
          className="btn btn--xs"
          onClick={handleExportAll}
        >
          <Icon name="download" size={12} />
          <span>Export all data</span>
        </button>

        <button
          id="data-import-btn"
          type="button"
          className="btn btn--xs"
          onClick={() => fileInputRef.current?.click()}
        >
          <Icon name="upload" size={12} />
          <span>Import data</span>
        </button>

        <button
          id="data-export-pgn-btn"
          type="button"
          className="btn btn--xs"
          disabled={games.length === 0}
          onClick={handleExportPgn}
        >
          <Icon name="book" size={12} />
          <span>Export history as PGN</span>
        </button>

        <button
          id="data-clear-cache-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          disabled={cacheCount === 0}
          onClick={onClearCache}
        >
          <span>
            Clear cached explanations{cacheCount > 0 ? ` (${cacheCount})` : ''}
          </span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        id="data-import-file-input"
        type="file"
        accept="application/json,.json"
        className="sr-only"
        aria-label="Select calibrachess backup JSON file"
        onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
      />

      {/* Import merge / replace chooser */}
      {pendingBackup && (
        <div className="data-import-prompt" role="region" aria-label="Import options">
          <p className="data-import-prompt__text">
            Backup ready: <strong>{pendingBackup.games.length}</strong>{' '}
            {pendingBackup.games.length === 1 ? 'game' : 'games'}. Choose how to
            import:
          </p>
          {lostByMerging > 0 && (
            <p className="data-import-prompt__text">
              History holds {MAX_SAVED_GAMES} games. Merging removes the{' '}
              <strong>{lostByMerging}</strong> oldest, so export your data first if you want to
              keep them.
            </p>
          )}

          {!confirmReplace ? (
            <div className="gemini-actions-row">
              <button
                id="data-import-merge-btn"
                type="button"
                className="btn btn--accent btn--xs"
                onClick={() => handleApplyImport('merge')}
              >
                Merge with existing
              </button>
              <button
                id="data-import-replace-btn"
                type="button"
                className="btn btn--xs"
                onClick={() => setConfirmReplace(true)}
              >
                Replace everything
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => setPendingBackup(null)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="history-confirm-row" role="alert">
              <span>Replace all saved games and settings?</span>
              <div className="history-confirm-row__btns">
                <button
                  id="data-import-replace-confirm"
                  type="button"
                  className="btn btn--danger btn--xs"
                  onClick={() => handleApplyImport('replace')}
                >
                  Confirm replace
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={() => setConfirmReplace(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {importMessage && (
        <div
          id="data-import-status"
          className={`gemini-test-result ${
            importMessage.tone === 'ok'
              ? 'gemini-test-result--ok'
              : 'gemini-test-result--error'
          }`}
          role="status"
        >
          <Icon
            name={importMessage.tone === 'ok' ? 'check' : 'alert'}
            size={13}
          />
          <span>{importMessage.text}</span>
        </div>
      )}

      {/* Reset settings & Show intro again */}
      <div className="gemini-actions-row">
        <button
          id="settings-show-intro-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onShowIntroAgain}
        >
          <span>Show intro again</span>
        </button>

        {!confirmResetOpen ? (
          <button
            id="data-reset-settings-btn"
            type="button"
            className="btn btn--ghost btn--xs"
            onClick={() => setConfirmResetOpen(true)}
          >
            <span>Reset all settings</span>
          </button>
        ) : (
          <div className="history-confirm-row" role="alert">
            <span>Reset all settings to defaults?</span>
            <div className="history-confirm-row__btns">
              <button
                id="data-reset-settings-confirm"
                type="button"
                className="btn btn--danger btn--xs"
                onClick={handleConfirmReset}
              >
                Confirm reset
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => setConfirmResetOpen(false)}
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
