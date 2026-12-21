import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { loadCoachSettings } from './coach/types';
import type { CustomBotGameSetup } from './components/BotSetupDialog';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { WelcomeDialog } from './components/WelcomeDialog';
import { loadSavedGames, type SavedGame } from './history/storage';
import { useAppearance } from './hooks/useAppearance';
import { hasSeenWelcome } from './hooks/welcomeState';
import { sharedImportQueue } from './import/queue';
import { HomeScreen, type LastUsedMode } from './screens/HomeScreen';
import { ModeRail, type RailMode } from './components/shell/ModeRail';
import { railModeForScreen } from './components/shell/railModeForScreen';
import { ScreenLoading } from './components/shell/ScreenLoading';
import { PlayScreen } from './screens/PlayScreen';
import { lazyScreen } from './app/lazyScreen';
import { loadPuzzleSessionPrefs } from './puzzles/progress';
import { summarizeStoredGame, type LiveGameSummary } from './app/liveGame';
import {
  resolveScreen,
  screenBeforeRefresh,
  useScreenHistory,
  type AppScreen,
} from './app/screenHistory';
import { ScreenBoundary } from './components/shell/ScreenBoundary';
import { loadLiveGame } from './game/liveGameStorage';
import { createPreloader } from './app/preload';
import { screenLoaders } from './app/screenLoaders';
import type { PracticePosition } from './stats/practiceQueue';

const LazyReviewScreen = lazyScreen('review', (m) => m.default);
const LazyImportScreen = lazyScreen('import', (m) => m.default);
const LazyPuzzleHomeScreen = lazyScreen('puzzleHome', (m) => m.default);
const LazySettingsScreen = lazyScreen('settings', (m) => m.default);
const LazyReviewEmptyScreen = lazyScreen('reviewEmpty', (m) => m.default);
const LazyPuzzleScreen = lazyScreen('puzzle', (m) => m.default);
const LazyEditorScreen = lazyScreen('editor', (m) => m.default);
const LazySandboxScreen = lazyScreen('sandbox', (m) => m.default);
const LazyWatchScreen = lazyScreen('watch', (m) => m.WatchScreen);
const LazyWatchSetupScreen = lazyScreen('watchSetup', (m) => m.WatchSetupScreen);
const screenPreloader = createPreloader(screenLoaders);
import type { PuzzleSessionConfig } from './puzzles/types';
import {
  loadWatchCommentarySettings,
  saveWatchCommentarySettings,
  type WatchCommentarySettings,
} from './watch/commentary';
import {
  loadWatchDrawRules,
  saveWatchDrawRules,
  type WatchDrawRulesSettings,
} from './watch/drawRules';
import {
  loadWatchAnalysisDepth,
  loadWatchConfig,
  saveWatchAnalysisDepth,
  type WatchMatchConfig,
} from './watch/openings';

const LAST_MODE_STORAGE_KEY = 'chess-coach-last-mode-v1';

type PlayInitialTab = 'coach' | 'history' | 'stats' | 'settings';

interface ReviewSessionContext {
  game: SavedGame;
  autoAnalyze: boolean;
  returnTo: 'home' | 'play' | 'watch' | 'import';
}

function loadLastUsedMode(): LastUsedMode {
  try {
    const raw = window.localStorage.getItem(LAST_MODE_STORAGE_KEY);
    return raw === 'play' ||
      raw === 'watch' ||
      raw === 'import' ||
      raw === 'puzzles' ||
      raw === 'editor'
      ? raw
      : null;
  } catch {
    return null;
  }
}

function saveLastUsedMode(
  mode: 'play' | 'watch' | 'import' | 'puzzles' | 'editor',
): void {
  try {
    window.localStorage.setItem(LAST_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

interface PlayScreenRequest {
  tab?: PlayInitialTab;
  reviewGame?: SavedGame | null;
  fromFen?: string | null;
  customBotSetup?: CustomBotGameSetup | null;
  practicePositions?: PracticePosition[] | null;
  skipDialog?: boolean;
  recordLastUsed?: boolean;
}

export default function App() {
  const appearance = useAppearance();
  /** A Play game saved before a refresh; the first Play screen carries on with it. */
  const [restoredGame, setRestoredGame] = useState(loadLiveGame);
  const [screen, setScreen] = useState<AppScreen>(() => {
    const before = screenBeforeRefresh();
    return before === null
      ? 'home'
      : resolveScreen(before, { play: restoredGame !== null, review: false, sandbox: false });
  });
  /** A Play game still being played; Play stays mounted (hidden) for it. */
  const [liveGame, setLiveGame] = useState<LiveGameSummary | null>(() =>
    summarizeStoredGame(restoredGame),
  );
  const [lastUsedMode, setLastUsedMode] = useState<LastUsedMode>(() =>
    loadLastUsedMode(),
  );
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() =>
    loadSavedGames(),
  );
  const [watchConfig, setWatchConfig] = useState<WatchMatchConfig>(() =>
    loadWatchConfig(),
  );
  const [watchAnalysisDepth, setWatchAnalysisDepth] = useState<number>(() =>
    loadWatchAnalysisDepth(),
  );
  const [watchDrawRules, setWatchDrawRules] = useState<WatchDrawRulesSettings>(
    () => loadWatchDrawRules(),
  );
  const [watchCommentarySettings, setWatchCommentarySettings] =
    useState<WatchCommentarySettings>(() => loadWatchCommentarySettings());
  const [watchSavedGame, setWatchSavedGame] = useState<SavedGame | null>(null);
  const [watchWorkerError, setWatchWorkerError] = useState<string | null>(null);
  const [playInitialTab, setPlayInitialTab] = useState<PlayInitialTab>('coach');
  const [playInitialReviewGame, setPlayInitialReviewGame] =
    useState<SavedGame | null>(null);
  const [playInitialFromFen, setPlayInitialFromFen] = useState<string | null>(
    null,
  );
  const [playInitialCustomBotSetup, setPlayInitialCustomBotSetup] =
    useState<CustomBotGameSetup | null>(null);
  const [playInitialPracticePositions, setPlayInitialPracticePositions] =
    useState<PracticePosition[] | null>(null);
  const [playSkipNewGameDialog, setPlaySkipNewGameDialog] = useState(false);
  const [playSessionKey, setPlaySessionKey] = useState(0);
  const [watchSessionKey, setWatchSessionKey] = useState(0);
  const [reviewSessionKey, setReviewSessionKey] = useState(0);
  const [puzzleInitialTheme, setPuzzleInitialTheme] = useState<string | null>(
    null,
  );
  const [puzzleSessionConfig, setPuzzleSessionConfig] =
    useState<PuzzleSessionConfig | null>(null);
  const [puzzleSessionKey, setPuzzleSessionKey] = useState(0);
  const [editorInitialFen, setEditorInitialFen] = useState<string | null>(null);
  const [editorSessionKey, setEditorSessionKey] = useState(0);
  const [sandboxStartFen, setSandboxStartFen] = useState<string | null>(null);
  const [sandboxSessionKey, setSandboxSessionKey] = useState(0);
  const [reviewContext, setReviewContext] =
    useState<ReviewSessionContext | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () => !hasSeenWelcome(),
  );
  const [showShortcuts, setShowShortcuts] = useState(false);

  const refreshSavedGames = useCallback(() => {
    setSavedGames(loadSavedGames());
  }, []);

  useEffect(() => {
    sharedImportQueue.setHistoryUpdatedCallback(refreshSavedGames);
    return () => {
      sharedImportQueue.setHistoryUpdatedCallback(null);
    };
  }, [refreshSavedGames]);

  const handleWatchAnalysisDepthChange = useCallback((depth: number) => {
    setWatchAnalysisDepth(depth);
    saveWatchAnalysisDepth(depth);
  }, []);

  const handleWatchDrawRulesChange = useCallback(
    (next: WatchDrawRulesSettings) => {
      setWatchDrawRules(next);
      saveWatchDrawRules(next);
    },
    [],
  );

  const handleUpdateWatchCommentarySettings = useCallback(
    (patch: Partial<WatchCommentarySettings>) => {
      setWatchCommentarySettings((prev) => {
        const next: WatchCommentarySettings = { ...prev, ...patch };
        if (
          patch.mode &&
          patch.mode !== 'silent' &&
          prev.mode === 'silent' &&
          patch.waitForCoach === undefined
        ) {
          next.waitForCoach = true;
        }
        saveWatchCommentarySettings(next);
        return next;
      });
    },
    [],
  );

  // Global '?' shortcut to open/close ShortcutsDialog
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormInput || showWelcome) return;

      if (event.key === '?') {
        event.preventDefault();
        setShowShortcuts((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showWelcome]);

  const navigateHome = useCallback(() => {
    refreshSavedGames();
    setScreen('home');
  }, [refreshSavedGames]);

  const startPlayScreen = useCallback(
    (options?: PlayScreenRequest) => {
      if (options?.recordLastUsed !== false) {
        saveLastUsedMode('play');
        setLastUsedMode('play');
      }
      setPlayInitialTab(options?.tab ?? 'coach');
      setPlayInitialReviewGame(options?.reviewGame ?? null);
      setPlayInitialFromFen(options?.fromFen ?? null);
      setPlayInitialCustomBotSetup(options?.customBotSetup ?? null);
      setPlayInitialPracticePositions(options?.practicePositions ?? null);
      setPlaySkipNewGameDialog(Boolean(options?.skipDialog));
      setRestoredGame(null);
      setPlaySessionKey((prev) => prev + 1);
      setScreen('play');
    },
    [],
  );

  // Opening Play starts a fresh session, which would drop a game still being
  // played. Ask first (Batch 4); the person can go back to their game instead.
  const liveGameRef = useRef(liveGame);
  useEffect(() => {
    liveGameRef.current = liveGame;
  }, [liveGame]);
  const [pendingPlay, setPendingPlay] = useState<PlayScreenRequest | null>(null);
  const openPlayScreen = useCallback(
    (options?: PlayScreenRequest) => {
      if (liveGameRef.current) setPendingPlay(options ?? {});
      else startPlayScreen(options);
    },
    [startPlayScreen],
  );

  const handleBackOrForward = useCallback(
    (target: AppScreen): AppScreen => {
      setShowShortcuts(false);
      setPendingPlay(null);
      if (target === 'play' && !liveGame) {
        // Play keeps nothing once its game is over: coming back from the
        // review shows the finished games, anything else a new game.
        const fromReview = screen === 'review';
        startPlayScreen({
          tab: fromReview ? 'history' : 'coach',
          skipDialog: fromReview,
          recordLastUsed: false,
        });
        return 'play';
      }
      const next = resolveScreen(target, {
        play: true,
        review: reviewContext !== null,
        sandbox: sandboxStartFen !== null,
      });
      if (next === 'home') refreshSavedGames();
      setScreen(next);
      return next;
    },
    [liveGame, refreshSavedGames, reviewContext, sandboxStartFen, screen, startPlayScreen],
  );
  useScreenHistory(screen, handleBackOrForward);

  const openInteractiveReview = useCallback(
    (
      game: SavedGame,
      options?: {
        autoAnalyze?: boolean;
        returnTo?: 'home' | 'play' | 'watch' | 'import';
      },
    ) => {
      setReviewContext({
        game,
        autoAnalyze: Boolean(options?.autoAnalyze),
        returnTo: options?.returnTo ?? 'home',
      });
      setReviewSessionKey((prev) => prev + 1);
      setScreen('review');
    },
    [],
  );

  const openImportScreen = useCallback(() => {
    saveLastUsedMode('import');
    setLastUsedMode('import');
    refreshSavedGames();
    setScreen('import');
  }, [refreshSavedGames]);

  const openPuzzleHome = useCallback((initialTheme?: string | null) => {
    saveLastUsedMode('puzzles');
    setLastUsedMode('puzzles');
    setPuzzleInitialTheme(initialTheme ?? null);
    setScreen('puzzle-home');
  }, []);

  const startPuzzleSession = useCallback((config: PuzzleSessionConfig) => {
    saveLastUsedMode('puzzles');
    setLastUsedMode('puzzles');
    setPuzzleSessionConfig(config);
    setPuzzleSessionKey((prev) => prev + 1);
    setScreen('puzzle');
  }, []);

  /** Home's daily puzzle entry: the same session Puzzles home starts. */
  const startDailyPuzzle = useCallback(() => {
    startPuzzleSession({
      ...loadPuzzleSessionPrefs(),
      mode: 'practice',
      practiceLength: 5,
      special: 'daily',
    });
  }, [startPuzzleSession]);

  const openEditorScreen = useCallback((initialFen?: string | null) => {
    saveLastUsedMode('editor');
    setLastUsedMode('editor');
    setEditorInitialFen(initialFen ?? null);
    setEditorSessionKey((prev) => prev + 1);
    setScreen('editor');
  }, []);

  const openSandboxScreen = useCallback((fen: string) => {
    setSandboxStartFen(fen);
    setSandboxSessionKey((prev) => prev + 1);
    setScreen('sandbox');
  }, []);

  const startCustomBotGame = useCallback(
    (setup: CustomBotGameSetup) => {
      openPlayScreen({
        tab: 'coach',
        customBotSetup: setup,
        skipDialog: true,
        recordLastUsed: true,
      });
    },
    [openPlayScreen],
  );

  const openWatchSetupWithFen = useCallback((fen: string) => {
    const base = loadWatchConfig();
    setWatchConfig({
      ...base,
      openingMode: 'custom-fen',
      customFen: fen,
    });
    setWatchSavedGame(null);
    setWatchWorkerError(null);
    setScreen('watch-setup');
  }, []);

  const handleReanalyzeGame = useCallback(
    (saved: SavedGame) => {
      const depth = loadCoachSettings().analysisDepth;
      sharedImportQueue.enqueue([saved], {
        depth,
        forceReanalyze: true,
        onGameFinished: () => {
          refreshSavedGames();
        },
      });
    },
    [refreshSavedGames],
  );

  const openWatchSetup = useCallback((workerError?: string) => {
    setWatchConfig(loadWatchConfig());
    setWatchSavedGame(null);
    setWatchWorkerError(workerError ?? null);
    setScreen('watch-setup');
  }, []);

  const startWatchMatch = useCallback((config: WatchMatchConfig) => {
    saveLastUsedMode('watch');
    setLastUsedMode('watch');
    setWatchConfig(config);
    setWatchSavedGame(null);
    setWatchWorkerError(null);
    setWatchSessionKey((prev) => prev + 1);
    setScreen('watch');
  }, []);

  const openSavedWatchMatch = useCallback((saved: SavedGame) => {
    setWatchSavedGame(saved);
    setWatchWorkerError(null);
    setWatchSessionKey((prev) => prev + 1);
    setScreen('watch');
  }, []);

  const lastSavedGame = savedGames[0] ?? null;

  const openSettingsScreen = useCallback(() => {
    setScreen('settings');
  }, []);

  /** Mode rail (Batch 3 P5/P6): one click per mode from every screen. */
  const openRailMode = useCallback(
    (mode: RailMode) => {
      if (mode === 'play' && liveGame) setScreen('play');
      else if (mode === 'play') openPlayScreen({ tab: 'coach', skipDialog: false });
      else if (mode === 'puzzles') openPuzzleHome();
      else if (mode === 'review') {
        if (lastSavedGame) openInteractiveReview(lastSavedGame, { returnTo: 'home' });
        else setScreen('review-empty');
      } else if (mode === 'watch') openWatchSetup();
      else if (mode === 'editor') openEditorScreen();
      else if (mode === 'import') openImportScreen();
      else if (mode === 'settings') openSettingsScreen();
    },
    [
      lastSavedGame,
      liveGame,
      openEditorScreen,
      openImportScreen,
      openInteractiveReview,
      openPlayScreen,
      openPuzzleHome,
      openSettingsScreen,
      openWatchSetup,
    ],
  );

  // Fetch the other screens' code while the browser is idle, so switching
  // modes later doesn't wait on the network.
  useEffect(() => screenPreloader.preloadWhenIdle(window), []);

  const railCurrent = railModeForScreen(screen);

  // Background import analysis pauses for a live game only while Play is in
  // front; a game kept for "Continue game" shouldn't hold imports back.
  // Play and Watch set it themselves while they are in front.
  useEffect(() => {
    if (screen === 'watch') return;
    if (screen === 'play') {
      if (liveGame) sharedImportQueue.setLiveGameInProgress(true);
      return;
    }
    if (liveGame) sharedImportQueue.setLiveGameInProgress(false);
  }, [screen, liveGame]);

  return (
    <>
      {(screen === 'play' || liveGame !== null) && (
        // Play stays mounted while a game is in progress, so Home can offer
        // "Continue game". Hidden, it ignores keys (it treats itself as covered).
        <div className="play-keep" hidden={screen !== 'play'}>
        <PlayScreen
          key={playSessionKey}
          initialSideTab={playInitialTab}
          initialLiveGame={restoredGame}
          initialReviewGame={playInitialReviewGame}
          initialPlayFromFen={playInitialFromFen}
          initialCustomBotSetup={playInitialCustomBotSetup}
          initialPracticePositions={playInitialPracticePositions}
          skipInitialNewGameDialog={playSkipNewGameDialog}
          theme={appearance.theme}
          boardTheme={appearance.boardTheme}
          onToggleTheme={appearance.toggleTheme}
          onUpdateAppearance={appearance.updateAppearance}
          watchAnalysisDepth={watchAnalysisDepth}
          onWatchAnalysisDepthChange={handleWatchAnalysisDepthChange}
          watchDrawRules={watchDrawRules}
          onWatchDrawRulesChange={handleWatchDrawRulesChange}
          watchCommentarySettings={watchCommentarySettings}
          onUpdateWatchCommentarySettings={handleUpdateWatchCommentarySettings}
          showWelcome={showWelcome}
          showShortcuts={showShortcuts || screen !== 'play'}
          onShowWelcome={() => setShowWelcome(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onGoHome={navigateHome}
          onOpenImport={openImportScreen}
          onOpenPuzzles={openPuzzleHome}
          onOpenEditor={openEditorScreen}
          onReanalyzeGame={handleReanalyzeGame}
          onOpenWatchReview={openSavedWatchMatch}
          onOpenInteractiveReview={(saved, opts) =>
            openInteractiveReview(saved, {
              autoAnalyze: opts?.autoAnalyze,
              returnTo: 'play',
            })
          }
          onGamesChanged={refreshSavedGames}
          onOpenMode={openRailMode}
          onPreloadMode={screenPreloader.preloadMode}
          onLiveGameChange={setLiveGame}
          inFront={screen === 'play'}
        />
        </div>
      )}

      {screen !== 'play' && (
        <div className="app-frame">
          <ModeRail
            current={railCurrent}
            onSelect={openRailMode}
            onPreload={screenPreloader.preloadMode}
            onHome={navigateHome}
            currentLabel={screen === 'sandbox' ? 'Sandbox' : undefined}
          />
          <div className="app-frame__main">
          <ScreenBoundary key={screen} onGoHome={navigateHome}>
      {screen === 'home' && (
        <HomeScreen
          lastUsedMode={lastUsedMode}
          lastSavedGame={lastSavedGame}
          savedGamesCount={savedGames.length}
          liveGame={liveGame}
          theme={appearance.theme}
          onToggleTheme={appearance.toggleTheme}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onContinueGame={() => setScreen('play')}
          onChoosePlay={() => openPlayScreen({ tab: 'coach', skipDialog: false })}
          onChooseWatch={() => openWatchSetup()}
          onChooseImport={openImportScreen}
          onChoosePuzzles={() => openPuzzleHome()}
          onStartDailyPuzzle={startDailyPuzzle}
          onChooseEditor={() => openEditorScreen()}
          onOpenReview={() => openRailMode('review')}
          onOpenHistory={() =>
            openPlayScreen({
              tab: 'history',
              skipDialog: true,
              recordLastUsed: false,
            })
          }
          onOpenStats={() =>
            openPlayScreen({
              tab: 'stats',
              skipDialog: true,
              recordLastUsed: false,
            })
          }
          onOpenSettings={openSettingsScreen}
        />
      )}


      {screen === 'watch-setup' && (
        <Suspense fallback={<ScreenLoading label="Loading Watch…" />}>
        <LazyWatchSetupScreen
          initialConfig={watchConfig}
          drawRules={watchDrawRules}
          onDrawRulesChange={handleWatchDrawRulesChange}
          workerError={watchWorkerError}
          onDismissWorkerError={() => setWatchWorkerError(null)}
          theme={appearance.theme}
          onToggleTheme={appearance.toggleTheme}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onGoHome={navigateHome}
          onOpenPuzzles={() => openPuzzleHome()}
          onOpenEditor={() => openEditorScreen()}
          onStartMatch={startWatchMatch}
        />
        </Suspense>
      )}

      {screen === 'watch' && (
        <Suspense fallback={<ScreenLoading label="Loading Watch…" />}>
        <LazyWatchScreen
          key={watchSessionKey}
          initialConfig={watchConfig}
          savedWatchGame={watchSavedGame}
          watchAnalysisDepth={watchAnalysisDepth}
          onWatchAnalysisDepthChange={handleWatchAnalysisDepthChange}
          watchDrawRules={watchDrawRules}
          onWatchDrawRulesChange={handleWatchDrawRulesChange}
          watchCommentarySettings={watchCommentarySettings}
          onUpdateWatchCommentarySettings={handleUpdateWatchCommentarySettings}
          theme={appearance.theme}
          boardTheme={appearance.boardTheme}
          onToggleTheme={appearance.toggleTheme}
          onUpdateAppearance={appearance.updateAppearance}
          showShortcuts={showShortcuts}
          onShowWelcome={() => setShowWelcome(true)}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onGoHome={navigateHome}
          onOpenImport={openImportScreen}
          onOpenPuzzles={openPuzzleHome}
          onOpenEditor={openEditorScreen}
          onReanalyzeGame={handleReanalyzeGame}
          onOpenSetup={openWatchSetup}
          onOpenInteractiveReview={(saved, opts) =>
            openInteractiveReview(saved, {
              autoAnalyze: opts?.autoAnalyze,
              returnTo: 'watch',
            })
          }
          onOpenSavedWatch={openSavedWatchMatch}
          onPlayFromHere={(fen) =>
            openPlayScreen({
              tab: 'coach',
              fromFen: fen,
              skipDialog: false,
              recordLastUsed: true,
            })
          }
          onStartNewPlayGame={() =>
            openPlayScreen({ tab: 'coach', skipDialog: false })
          }
          onGamesChanged={refreshSavedGames}
        />
        </Suspense>
      )}

      {screen === 'review' && reviewContext && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading interactive review…</span>
            </div>
          }
        >
          <LazyReviewScreen
            key={reviewSessionKey}
            savedGame={reviewContext.game}
            autoAnalyze={reviewContext.autoAnalyze}
            theme={appearance.theme}
            boardTheme={appearance.boardTheme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onExitReview={() => {
              refreshSavedGames();
              if (reviewContext.returnTo === 'play' && liveGame) {
                setScreen('play');
              } else if (reviewContext.returnTo === 'play') {
                openPlayScreen({
                  tab: 'history',
                  skipDialog: true,
                  recordLastUsed: false,
                });
              } else if (reviewContext.returnTo === 'watch') {
                openSavedWatchMatch(reviewContext.game);
              } else if (reviewContext.returnTo === 'import') {
                setScreen('import');
              } else {
                navigateHome();
              }
            }}
            onStartPracticeFromGame={(positions) => {
              openPlayScreen({
                tab: 'coach',
                practicePositions: positions,
                skipDialog: true,
                recordLastUsed: false,
              });
            }}
            onStartNewGame={() => {
              openPlayScreen({ tab: 'coach', skipDialog: false });
            }}
            onEditPosition={(fen) => openEditorScreen(fen)}
            onGamesChanged={refreshSavedGames}
          />
        </Suspense>
      )}

      {screen === 'import' && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading import screen…</span>
            </div>
          }
        >
          <LazyImportScreen
            theme={appearance.theme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onOpenPuzzles={() => openPuzzleHome()}
            onOpenEditor={() => openEditorScreen()}
            onOpenHistory={() =>
              openPlayScreen({
                tab: 'history',
                skipDialog: true,
                recordLastUsed: false,
              })
            }
            onOpenImportedReview={(saved) =>
              openInteractiveReview(saved, { returnTo: 'import' })
            }
            onGamesChanged={refreshSavedGames}
          />
        </Suspense>
      )}

      {screen === 'puzzle-home' && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading puzzles…</span>
            </div>
          }
        >
          <LazyPuzzleHomeScreen
            initialTheme={puzzleInitialTheme}
            theme={appearance.theme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onOpenEditor={() => openEditorScreen()}
            onStartSession={startPuzzleSession}
          />
        </Suspense>
      )}

      {screen === 'puzzle' && puzzleSessionConfig && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading puzzle board…</span>
            </div>
          }
        >
          <LazyPuzzleScreen
            key={puzzleSessionKey}
            config={puzzleSessionConfig}
            theme={appearance.theme}
            boardTheme={appearance.boardTheme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onBackToPuzzleHome={() => openPuzzleHome()}
            onStartNewConfig={startPuzzleSession}
            onEditPosition={(fen) => openEditorScreen(fen)}
          />
        </Suspense>
      )}

      {screen === 'editor' && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading board editor…</span>
            </div>
          }
        >
          <LazyEditorScreen
            key={editorSessionKey}
            initialFen={editorInitialFen}
            theme={appearance.theme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onOpenPuzzles={() => openPuzzleHome()}
            onStartSandbox={openSandboxScreen}
            onStartBotGame={startCustomBotGame}
            onStartWatchFromFen={openWatchSetupWithFen}
          />
        </Suspense>
      )}

      {screen === 'sandbox' && sandboxStartFen && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading sandbox board…</span>
            </div>
          }
        >
          <LazySandboxScreen
            key={sandboxSessionKey}
            startFen={sandboxStartFen}
            theme={appearance.theme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onOpenPuzzles={() => openPuzzleHome()}
            onEditPosition={(fen) => openEditorScreen(fen)}
            onContinueVsBot={startCustomBotGame}
            onReviewGame={(saved) =>
              openInteractiveReview(saved, { returnTo: 'home' })
            }
            onGamesChanged={refreshSavedGames}
          />
        </Suspense>
      )}

      {screen === 'settings' && (
        <Suspense
          fallback={
            <div className="tab-loading-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Loading settings…</span>
            </div>
          }
        >
          <LazySettingsScreen
            theme={appearance.theme}
            boardTheme={appearance.boardTheme}
            onToggleTheme={appearance.toggleTheme}
            onUpdateAppearance={appearance.updateAppearance}
            watchAnalysisDepth={watchAnalysisDepth}
            onWatchAnalysisDepthChange={handleWatchAnalysisDepthChange}
            watchDrawRules={watchDrawRules}
            onWatchDrawRulesChange={handleWatchDrawRulesChange}
            watchCommentarySettings={watchCommentarySettings}
            onUpdateWatchCommentarySettings={handleUpdateWatchCommentarySettings}
            onGoHome={navigateHome}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onShowWelcome={() => setShowWelcome(true)}
            onGamesChanged={refreshSavedGames}
          />
        </Suspense>
      )}

      {screen === 'review-empty' && (
        <Suspense fallback={null}>
          <LazyReviewEmptyScreen
            theme={appearance.theme}
            onToggleTheme={appearance.toggleTheme}
            onOpenShortcuts={() => setShowShortcuts(true)}
            onGoHome={navigateHome}
            onPlay={() => openPlayScreen({ tab: 'coach', skipDialog: false })}
            onOpenImport={openImportScreen}
            onOpenHistory={() =>
              openPlayScreen({ tab: 'history', skipDialog: true, recordLastUsed: false })
            }
          />
        </Suspense>
      )}
          </ScreenBoundary>
          </div>
        </div>
      )}

      {pendingPlay && (
        <ConfirmDialog
          title="End the game in progress?"
          message={`You're still playing (move ${liveGame?.moveNumber ?? 1}). Going on ends that game.`}
          confirmLabel="End game and go on"
          cancelLabel="Keep my game"
          onConfirm={() => {
            const request = pendingPlay;
            setPendingPlay(null);
            startPlayScreen(request);
          }}
          onCancel={() => setPendingPlay(null)}
        />
      )}

      {showWelcome && <WelcomeDialog onClose={() => setShowWelcome(false)} />}

      {showShortcuts && (
        <ShortcutsDialog onClose={() => setShowShortcuts(false)} />
      )}
    </>
  );
}
