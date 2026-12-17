import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { loadCoachSettings } from '../coach/types';
import { Icon } from '../components/Icons';
import { ImportGameList } from '../components/ImportGameList';
import { ImportPreview } from '../components/ImportPreview';
import { ImportProgress } from '../components/ImportProgress';
import { ScreenHeader } from '../components/ScreenHeader';
import { WhichSideDialog } from '../components/WhichSideDialog';
import {
  loadSavedGames,
  upsertSavedGame,
  type SavedGame,
} from '../history/storage';
import type { UiTheme } from '../hooks/useAppearance';
import {
  fetchChesscomPlayerGames,
  type ChesscomFetchResult,
} from '../import/chesscom';
import {
  convertParsedToSavedGame,
  isDuplicateImportGame,
} from '../import/convert';
import {
  detectPlayerSideForGame,
  getAllKnownNames,
  loadImportIdentities,
  rememberAnyPlayerName,
  rememberSiteUsername,
  removeRememberedName,
  validateExternalUsername,
  type SavedImportIdentities,
} from '../import/identifyMe';
import {
  fetchLichessPlayerGames,
  type LichessFetchResult,
} from '../import/lichess';
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_GAMES,
  parsePgnBatch,
  type ImportSideChoice,
  type ParsedImportGame,
  type PgnBatchParseResult,
} from '../import/pgnParser';
import { sharedImportQueue } from '../import/queue';

type ImportTabId = 'chesscom' | 'paste' | 'upload' | 'lichess';

interface PendingSideQueue {
  resolved: { parsed: ParsedImportGame; side: ImportSideChoice }[];
  remaining: ParsedImportGame[];
  openReviewIfSingle: boolean;
}

export interface ImportScreenProps {
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenPuzzles?: () => void;
  onOpenEditor?: () => void;
  onOpenHistory: () => void;
  onOpenImportedReview: (game: SavedGame) => void;
  onGamesChanged: () => void;
}

export function ImportScreen({
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onOpenPuzzles,
  onOpenEditor,
  onOpenHistory,
  onOpenImportedReview,
  onGamesChanged,
}: ImportScreenProps) {
  const [activeTab, setActiveTab] = useState<ImportTabId>('chesscom');
  const [identities, setIdentities] = useState<SavedImportIdentities>(() =>
    loadImportIdentities(),
  );
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() =>
    loadSavedGames(),
  );
  const [newIdentityInput, setNewIdentityInput] = useState('');
  const [showIdentityEditor, setShowIdentityEditor] = useState(false);

  // Tab A: chess.com state
  const [chesscomInput, setChesscomInput] = useState(
    () => loadImportIdentities().lastChesscomUsername,
  );
  const [chesscomLoading, setChesscomLoading] = useState(false);
  const [chesscomLoadingOlder, setChesscomLoadingOlder] = useState(false);
  const [chesscomArchiveLimit, setChesscomArchiveLimit] = useState(2);
  const [chesscomResult, setChesscomResult] =
    useState<ChesscomFetchResult | null>(null);
  const [chesscomError, setChesscomError] = useState<{
    message: string;
    suggestPaste: boolean;
  } | null>(null);

  // Tab B: Paste PGN state
  const [pastedText, setPastedText] = useState('');
  const [pastePreview, setPastePreview] = useState<PgnBatchParseResult | null>(
    null,
  );

  // Tab C: Upload file state
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadPreview, setUploadPreview] =
    useState<PgnBatchParseResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab D: Lichess state
  const [lichessInput, setLichessInput] = useState(
    () => loadImportIdentities().lastLichessUsername,
  );
  const [lichessLoading, setLichessLoading] = useState(false);
  const [lichessResult, setLichessResult] =
    useState<LichessFetchResult | null>(null);
  const [lichessError, setLichessError] = useState<{
    message: string;
    suggestPaste: boolean;
  } | null>(null);

  // Import status & Which-side modal
  const [pendingSideQueue, setPendingSideQueue] =
    useState<PendingSideQueue | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'info' | 'warn' | 'error';
    text: string;
    showHistoryBtn?: boolean;
  } | null>(null);

  const fetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
    };
  }, []);

  const knownNames = useMemo(
    () => getAllKnownNames(identities),
    [identities],
  );

  const refreshSaved = useCallback(() => {
    setSavedGames(loadSavedGames());
    onGamesChanged();
  }, [onGamesChanged]);

  // Finalize and enqueue resolved games
  const finalizeImport = useCallback(
    (
      resolved: { parsed: ParsedImportGame; side: ImportSideChoice }[],
      openReviewIfSingle: boolean,
    ) => {
      const currentSaved = loadSavedGames();
      const newlySaved: SavedGame[] = [];
      let skippedDuplicates = 0;
      let trimmedCount = 0;
      let quotaMessage: string | null = null;

      for (const item of resolved) {
        if (
          isDuplicateImportGame(item.parsed, [...currentSaved, ...newlySaved])
        ) {
          skippedDuplicates += 1;
          continue;
        }
        const converted = convertParsedToSavedGame({
          parsed: item.parsed,
          sideChoice: item.side,
        });
        const { result } = upsertSavedGame(converted);
        if (result.quotaExceeded && result.errorMessage) {
          quotaMessage = result.errorMessage;
          break;
        }
        trimmedCount += result.trimmedCount;
        newlySaved.push(converted);
      }

      refreshSaved();

      if (quotaMessage) {
        setStatusNotice({
          tone: 'error',
          text: quotaMessage,
        });
        return;
      }

      if (newlySaved.length === 0) {
        setStatusNotice({
          tone: 'warn',
          text:
            skippedDuplicates > 0
              ? 'All selected games were already imported (duplicates skipped).'
              : 'No new games were imported.',
        });
        return;
      }

      const depth = loadCoachSettings().analysisDepth;
      const isSingleReview = openReviewIfSingle && newlySaved.length === 1;

      sharedImportQueue.enqueue(newlySaved, {
        depth,
        onGameFinished: isSingleReview
          ? (updated) => {
              onGamesChanged();
              onOpenImportedReview(updated);
            }
          : () => {
              refreshSaved();
            },
      });

      const trimSuffix =
        trimmedCount > 0
          ? ` (History limit of 200 reached; removed ${trimmedCount} oldest.)`
          : '';
      const dupSuffix =
        skippedDuplicates > 0
          ? ` Skipped ${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'}.`
          : '';

      if (isSingleReview) {
        setStatusNotice({
          tone: 'info',
          text: `Analyzing "${newlySaved[0].opening}" — review will open automatically when finished.${trimSuffix}`,
        });
      } else {
        setStatusNotice({
          tone: 'info',
          text: `Imported ${newlySaved.length} games. Analyzing one by one in the background.${dupSuffix}${trimSuffix}`,
          showHistoryBtn: true,
        });
      }
    },
    [onGamesChanged, onOpenImportedReview, refreshSaved],
  );

  const startImportFlow = useCallback(
    (games: ParsedImportGame[], forcedUsername?: string) => {
      if (games.length === 0) return;
      setStatusNotice(null);

      const namesToMatch = forcedUsername
        ? [forcedUsername, ...knownNames]
        : knownNames;

      const resolved: { parsed: ParsedImportGame; side: ImportSideChoice }[] = [];
      const unresolved: ParsedImportGame[] = [];

      for (const g of games) {
        const detected = detectPlayerSideForGame(g, namesToMatch);
        if (detected) {
          resolved.push({ parsed: g, side: detected });
        } else {
          unresolved.push(g);
        }
      }

      if (unresolved.length === 0) {
        finalizeImport(resolved, games.length === 1);
      } else {
        setPendingSideQueue({
          resolved,
          remaining: unresolved,
          openReviewIfSingle: games.length === 1,
        });
      }
    },
    [finalizeImport, knownNames],
  );

  const handleChooseSide = (choice: ImportSideChoice, rememberName: boolean) => {
    if (!pendingSideQueue || pendingSideQueue.remaining.length === 0) return;
    const [current, ...rest] = pendingSideQueue.remaining;

    let updatedIdentities = identities;
    if (rememberName && (choice === 'w' || choice === 'b')) {
      const chosenName = choice === 'w' ? current.whiteName : current.blackName;
      const site =
        current.source === 'chess.com' || current.source === 'lichess'
          ? current.source
          : undefined;
      updatedIdentities = rememberAnyPlayerName(chosenName, site);
      setIdentities(updatedIdentities);
    }

    const nextResolved = [
      ...pendingSideQueue.resolved,
      { parsed: current, side: choice },
    ];

    // Auto-resolve any remaining games that now match the newly remembered name
    const nextKnown = getAllKnownNames(updatedIdentities);
    const stillUnresolved: ParsedImportGame[] = [];
    for (const item of rest) {
      const auto = rememberName
        ? detectPlayerSideForGame(item, nextKnown)
        : null;
      if (auto) {
        nextResolved.push({ parsed: item, side: auto });
      } else {
        stillUnresolved.push(item);
      }
    }

    if (stillUnresolved.length === 0) {
      const openSingle = pendingSideQueue.openReviewIfSingle;
      setPendingSideQueue(null);
      finalizeImport(nextResolved, openSingle);
    } else {
      setPendingSideQueue({
        resolved: nextResolved,
        remaining: stillUnresolved,
        openReviewIfSingle: pendingSideQueue.openReviewIfSingle,
      });
    }
  };

  // Tab A: chess.com fetch
  const handleFetchChesscom = async (e?: FormEvent, nextLimit: number = 2) => {
    e?.preventDefault();
    const valid = validateExternalUsername(chesscomInput);
    if (!valid.ok) {
      setChesscomError({ message: valid.error, suggestPaste: false });
      return;
    }

    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setChesscomError(null);
    if (nextLimit > 2) setChesscomLoadingOlder(true);
    else setChesscomLoading(true);

    const updatedId = rememberSiteUsername('chess.com', valid.username);
    setIdentities(updatedId);
    setChesscomArchiveLimit(nextLimit);

    const res = await fetchChesscomPlayerGames({
      username: valid.username,
      archiveLimit: nextLimit,
      signal: controller.signal,
    });

    setChesscomLoading(false);
    setChesscomLoadingOlder(false);

    if (res.ok) {
      setChesscomResult(res);
      setChesscomError(null);
    } else {
      if (nextLimit === 2) setChesscomResult(null);
      setChesscomError({
        message: res.message,
        suggestPaste: res.suggestPaste,
      });
    }
  };

  // Tab D: Lichess fetch
  const handleFetchLichess = async (e?: FormEvent) => {
    e?.preventDefault();
    const valid = validateExternalUsername(lichessInput);
    if (!valid.ok) {
      setLichessError({ message: valid.error, suggestPaste: false });
      return;
    }

    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLichessError(null);
    setLichessLoading(true);

    const updatedId = rememberSiteUsername('lichess', valid.username);
    setIdentities(updatedId);

    const res = await fetchLichessPlayerGames({
      username: valid.username,
      max: 20,
      signal: controller.signal,
    });

    setLichessLoading(false);

    if (res.ok) {
      setLichessResult(res);
      setLichessError(null);
    } else {
      setLichessResult(null);
      setLichessError({
        message: res.message,
        suggestPaste: res.suggestPaste,
      });
    }
  };

  // Tab B: Parse pasted PGN
  const handleParsePasted = () => {
    if (!pastedText.trim()) {
      setPastePreview(null);
      return;
    }
    setPastePreview(parsePgnBatch(pastedText, 'pasted', MAX_UPLOAD_GAMES));
  };

  // Tab C: Handle uploaded file
  const processUploadedFile = async (file: File) => {
    setUploadError(null);
    setUploadPreview(null);
    setUploadedFileName(file.name);

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.pgn') && !lowerName.endsWith('.txt')) {
      setUploadError('Please choose a .pgn or .txt file.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('File is too large (maximum size is 5 MB).');
      return;
    }

    try {
      const text = await file.text();
      if (!text.trim()) {
        setUploadError('The selected file is empty.');
        return;
      }
      setUploadPreview(parsePgnBatch(text, 'file', MAX_UPLOAD_GAMES));
    } catch {
      setUploadError('Could not read the selected file.');
    }
  };

  const handleFileDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processUploadedFile(file);
    }
  };

  const handleAddIdentity = () => {
    const trimmed = newIdentityInput.trim();
    if (!trimmed) return;
    const updated = rememberAnyPlayerName(trimmed);
    setIdentities(updated);
    setNewIdentityInput('');
  };

  const pickReady =
    (activeTab === 'chesscom' && chesscomResult !== null) ||
    (activeTab === 'lichess' && lichessResult !== null) ||
    (activeTab === 'paste' && pastePreview !== null) ||
    (activeTab === 'upload' && uploadPreview !== null);

  return (
    <div className="app-shell app-shell--setup">
      <ScreenHeader
        onGoHome={onGoHome}
        onOpenPuzzles={onOpenPuzzles}
        onOpenEditor={onOpenEditor}
        statusMessage="Import Games"
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />

      <main className="import-stage" aria-label="Import external chess games">
        <div className="import-container">
          <div className="import-top-bar">
            <div>
              <h2 className="setup-heading">Import a game</h2>
              <p className="import-privacy-note" role="note">
                <Icon name="shield" size={13} />
                <span>
                  {activeTab === 'lichess'
                    ? 'Your username is sent only to Lichess to fetch your public games. Nothing is sent to our servers.'
                    : activeTab === 'chesscom'
                      ? 'Your username is sent only to Chess.com to fetch your public games. Nothing is sent to our servers.'
                      : 'Pasted and uploaded games stay on this device.'}
                </span>
              </p>
            </div>

            <div className="import-top-bar__actions">
              <button
                id="import-manage-names-btn"
                type="button"
                className="btn btn--ghost btn--xs"
                aria-expanded={showIdentityEditor}
                onClick={() => setShowIdentityEditor((prev) => !prev)}
              >
                <Icon name="edit" size={12} />
                <span>
                  My names{knownNames.length > 0 ? ` (${knownNames.length})` : ''}
                </span>
              </button>

              <button
                id="import-go-history-btn"
                type="button"
                className="btn btn--xs"
                onClick={onOpenHistory}
              >
                <Icon name="history" size={12} />
                <span>History</span>
              </button>
            </div>
          </div>

          {/* Saved player names drawer */}
          {showIdentityEditor && (
            <div className="import-identity-box">
              <div className="import-identity-box__row">
                <input
                  id="import-add-name-input"
                  type="text"
                  className="text-input"
                  placeholder="Add your username on chess.com / Lichess…"
                  maxLength={40}
                  value={newIdentityInput}
                  onChange={(e) => setNewIdentityInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddIdentity();
                  }}
                />
                <button
                  type="button"
                  className="btn btn--accent btn--xs"
                  onClick={handleAddIdentity}
                >
                  Save name
                </button>
              </div>
              {knownNames.length > 0 ? (
                <div className="import-name-chips">
                  {knownNames.map((n) => (
                    <span key={n} className="import-name-chip">
                      <span>{n}</span>
                      <button
                        type="button"
                        className="import-name-chip__del"
                        aria-label={`Remove ${n}`}
                        onClick={() => setIdentities(removeRememberedName(n))}
                      >
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="import-identity-box__hint">
                  Save your username so pasted or uploaded PGNs automatically
                  know which color you played.
                </p>
              )}
            </div>
          )}

          <ol className="isteps" aria-label="Import steps">
            <li className="istep" data-state="active">
              <div className="istep__head">
                <span className="istep__no" aria-hidden="true">1</span>
                <h3 className="istep__title">Source</h3>
              </div>
              <div className="isource" role="tablist" aria-label="Import source">
                {(
                  [
                    ['chesscom', 'Chess.com'],
                    ['lichess', 'Lichess'],
                    ['paste', 'Paste PGN'],
                    ['upload', 'Upload'],
                  ] as [ImportTabId, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    id={`import-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === id}
                    aria-controls="import-source-panel"
                    className="isource__btn"
                    onClick={() => setActiveTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div id="import-source-panel" className="import-tab-body" role="tabpanel">
                {activeTab === 'chesscom' && (
                  <div className="import-pane">
                    <form
                      className="import-fetch-form"
                      onSubmit={(e) => void handleFetchChesscom(e, 2)}
                    >
                      <label htmlFor="chesscom-username-input" className="setting-row__label">
                        chess.com username
                      </label>
                      <div className="import-fetch-row">
                        <input
                          id="chesscom-username-input"
                          type="text"
                          className="text-input"
                          placeholder="e.g. hikaru or your username"
                          autoComplete="username"
                          value={chesscomInput}
                          onChange={(e) => setChesscomInput(e.target.value)}
                        />
                        <button
                          id="chesscom-fetch-btn"
                          type="submit"
                          className="btn btn--accent btn--sm"
                          disabled={chesscomLoading}
                        >
                          {chesscomLoading ? (
                            <>
                              <span className="spinner" aria-hidden="true" />
                              <span>Fetching…</span>
                            </>
                          ) : (
                            <>
                              <Icon name="search" size={13} />
                              <span>Fetch games</span>
                            </>
                          )}
                        </button>
                      </div>
                    </form>

                    {chesscomError && (
                      <div
                        id="chesscom-error-box"
                        className="import-notice import-notice--error"
                        role="alert"
                      >
                        <div className="import-notice__body">
                          <Icon name="alert" size={14} />
                          <span>{chesscomError.message}</span>
                        </div>
                        {chesscomError.suggestPaste && (
                          <div className="import-notice__actions">
                            <button
                              type="button"
                              className="btn btn--xs"
                              onClick={() => setActiveTab('paste')}
                            >
                              Switch to Paste PGN
                            </button>
                            <button
                              type="button"
                              className="btn btn--xs"
                              onClick={() => setActiveTab('upload')}
                            >
                              Upload file
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'lichess' && (
                  <div className="import-pane">
                    <form
                      className="import-fetch-form"
                      onSubmit={(e) => void handleFetchLichess(e)}
                    >
                      <label htmlFor="lichess-username-input" className="setting-row__label">
                        Lichess username
                      </label>
                      <div className="import-fetch-row">
                        <input
                          id="lichess-username-input"
                          type="text"
                          className="text-input"
                          placeholder="Enter Lichess username"
                          autoComplete="username"
                          value={lichessInput}
                          onChange={(e) => setLichessInput(e.target.value)}
                        />
                        <button
                          id="lichess-fetch-btn"
                          type="submit"
                          className="btn btn--accent btn--sm"
                          disabled={lichessLoading}
                        >
                          {lichessLoading ? (
                            <>
                              <span className="spinner" aria-hidden="true" />
                              <span>Fetching…</span>
                            </>
                          ) : (
                            <>
                              <Icon name="search" size={13} />
                              <span>Fetch games</span>
                            </>
                          )}
                        </button>
                      </div>
                    </form>

                    {lichessError && (
                      <div
                        id="lichess-error-box"
                        className="import-notice import-notice--error"
                        role="alert"
                      >
                        <div className="import-notice__body">
                          <Icon name="alert" size={14} />
                          <span>{lichessError.message}</span>
                        </div>
                        {lichessError.suggestPaste && (
                          <div className="import-notice__actions">
                            <button
                              type="button"
                              className="btn btn--xs"
                              onClick={() => setActiveTab('paste')}
                            >
                              Switch to Paste PGN
                            </button>
                            <button
                              type="button"
                              className="btn btn--xs"
                              onClick={() => setActiveTab('upload')}
                            >
                              Upload file
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'paste' && (
                  <div className="import-pane">
                    <label htmlFor="paste-pgn-textarea" className="setting-row__label">
                      Paste one or more games in PGN format (works offline)
                    </label>
                    <textarea
                      id="paste-pgn-textarea"
                      className="import-pgn-textarea"
                      rows={7}
                      placeholder={`[Event "Live Chess"]\n[White "PlayerA"]\n[Black "PlayerB"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`}
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                    />
                    <div className="import-paste-actions">
                      <button
                        id="paste-pgn-parse-btn"
                        type="button"
                        className="btn btn--accent btn--sm"
                        disabled={!pastedText.trim()}
                        onClick={handleParsePasted}
                      >
                        <Icon name="eye" size={13} />
                        <span>Preview PGN</span>
                      </button>
                      {pastedText && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => {
                            setPastedText('');
                            setPastePreview(null);
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {activeTab === 'upload' && (
                  <div className="import-pane">
                    <div
                      id="upload-pgn-dropzone"
                      className={`import-dropzone ${
                        isDraggingFile ? 'import-dropzone--active' : ''
                      }`}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingFile(true);
                      }}
                      onDragLeave={() => setIsDraggingFile(false)}
                      onDrop={handleFileDrop}
                    >
                      <Icon name="upload" size={20} />
                      <p className="import-dropzone__title">
                        Drop a .pgn or .txt file here
                      </p>
                      <p className="import-dropzone__sub">
                        Up to 5 MB and 200 games · Works completely offline
                      </p>
                      <input
                        ref={fileInputRef}
                        id="upload-pgn-file-input"
                        type="file"
                        accept=".pgn,.txt,text/plain"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void processUploadedFile(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        id="upload-pgn-choose-btn"
                        type="button"
                        className="btn btn--sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Choose file
                      </button>
                      {uploadedFileName && (
                        <span className="import-dropzone__file">
                          Loaded: {uploadedFileName}
                        </span>
                      )}
                    </div>

                    {uploadError && (
                      <div className="import-notice import-notice--error" role="alert">
                        <div className="import-notice__body">
                          <Icon name="alert" size={14} />
                          <span>{uploadError}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>

            <li className="istep" data-state={pickReady ? 'active' : 'waiting'}>
              <div className="istep__head">
                <span className="istep__no" aria-hidden="true">2</span>
                <h3 className="istep__title">Pick games</h3>
              </div>
              {!pickReady && (
                <p className="istep__hint">
                  {activeTab === 'paste'
                    ? 'Paste a PGN above and press Preview PGN to see its games here.'
                    : activeTab === 'upload'
                      ? 'Choose a .pgn file above to see its games here.'
                      : 'Fetch your games above to pick the ones to review.'}
                </p>
              )}
              {activeTab === 'chesscom' && (
                <>
                  {chesscomResult && (
                                    <ImportGameList
                                      username={chesscomResult.username}
                                      games={chesscomResult.games}
                                      existingSavedGames={savedGames}
                                      hiddenVariantsCount={chesscomResult.hiddenVariantsCount}
                                      hasMoreArchives={chesscomResult.hasMoreArchives}
                                      isLoadingMore={chesscomLoadingOlder}
                                      onLoadOlder={() =>
                                        void handleFetchChesscom(
                                          undefined,
                                          chesscomArchiveLimit + 2,
                                        )
                                      }
                                      onImportSelected={(selected) =>
                                        startImportFlow(selected, chesscomResult.username)
                                      }
                                    />
                                  )}
                </>
              )}
              {activeTab === 'lichess' && (
                <>
                  {lichessResult && (
                                    <ImportGameList
                                      username={lichessResult.username}
                                      games={lichessResult.games}
                                      existingSavedGames={savedGames}
                                      hiddenVariantsCount={lichessResult.hiddenVariantsCount}
                                      onImportSelected={(selected) =>
                                        startImportFlow(selected, lichessResult.username)
                                      }
                                    />
                                  )}
                </>
              )}
              {activeTab === 'paste' && (
                <>
                  {pastePreview && (
                                    <ImportPreview
                                      validGames={pastePreview.valid}
                                      skippedGames={pastePreview.skipped}
                                      truncatedByLimit={pastePreview.truncatedByLimit}
                                      existingSavedGames={savedGames}
                                      onImportSelected={(selected) => startImportFlow(selected)}
                                    />
                                  )}
                </>
              )}
              {activeTab === 'upload' && (
                <>
                  {uploadPreview && (
                                    <ImportPreview
                                      validGames={uploadPreview.valid}
                                      skippedGames={uploadPreview.skipped}
                                      truncatedByLimit={uploadPreview.truncatedByLimit}
                                      existingSavedGames={savedGames}
                                      onImportSelected={(selected) => startImportFlow(selected)}
                                    />
                                  )}
                </>
              )}
            </li>

            <li className="istep" data-state={statusNotice ? 'active' : 'waiting'}>
              <div className="istep__head">
                <span className="istep__no" aria-hidden="true">3</span>
                <h3 className="istep__title">Done</h3>
              </div>
              {/* Live background analysis progress */}
              <ImportProgress />

              {/* Status feedback banner */}
              {statusNotice && (
                <div
                  id="import-status-notice"
                  className={`import-notice import-notice--${statusNotice.tone}`}
                  role="status"
                >
                  <div className="import-notice__body">
                    <Icon
                      name={statusNotice.tone === 'error' ? 'alert' : 'check'}
                      size={14}
                    />
                    <span>{statusNotice.text}</span>
                  </div>
                  {statusNotice.showHistoryBtn && (
                    <button
                      type="button"
                      className="btn btn--xs btn--accent"
                      onClick={onOpenHistory}
                    >
                      Open History
                    </button>
                  )}
                </div>
              )}
              {!statusNotice && (
                <p className="istep__hint">
                  Imported games are analyzed in the background, and the review
                  opens when the first one is ready.
                </p>
              )}
            </li>
          </ol>
        </div>
      </main>

      {pendingSideQueue && pendingSideQueue.remaining.length > 0 && (
        <WhichSideDialog
          game={pendingSideQueue.remaining[0]}
          remainingCount={pendingSideQueue.remaining.length}
          onChoose={handleChooseSide}
          onCancel={() => setPendingSideQueue(null)}
        />
      )}
    </div>
  );
}

export default ImportScreen;
