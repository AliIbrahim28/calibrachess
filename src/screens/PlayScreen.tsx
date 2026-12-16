import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Board } from '../components/Board';
import type { CustomBotGameSetup } from '../components/BotSetupDialog';
import { CapturedPieces } from '../components/CapturedPieces';
import { CoachPanel } from '../components/CoachPanel';
import { useCoachFeed } from '../components/coachFeed/useCoachFeed';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Controls } from '../components/Controls';
import { EvalBar } from '../components/EvalBar';
import { GameOverOverlay } from '../components/GameOverOverlay';
import { Header } from '../components/Header';
import { Icon } from '../components/Icons';
import { LastMoveCard } from '../components/LastMoveCard';
import { LessonControls } from '../components/LessonControls';
import { MoveList } from '../components/MoveList';
import { NewGameDialog } from '../components/NewGameDialog';
import { PromotionDialog } from '../components/PromotionDialog';
import { SidePanel, type SideTabDefinition } from '../components/SidePanel';
import { computeAverageAccuracy } from '../coach/explain';
import { useChessGame } from '../game/useChessGame';
import { detectOpeningName } from '../history/openings';
import {
  createSavedGameId,
  type SavedGame,
  type SavedGameResult,
} from '../history/storage';
import { sharedImportQueue, useImportQueue } from '../import/queue';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import type { PracticePosition } from '../stats/practiceQueue';
import { markMoveInput } from '../utils/coachTiming';
import { useVoiceChannels } from '../voice/voiceStore';
import type { WatchCommentarySettings } from '../watch/commentary';
import type { WatchDrawRulesSettings } from '../watch/drawRules';

const LazyHistoryTab = lazy(() => import('../components/HistoryTab'));
const LazyStatsTab = lazy(() => import('../components/StatsTab'));
const LazyCoachSettings = lazy(() => import('../components/CoachSettings'));

type MobileTabId = 'coach' | 'moves' | 'history' | 'stats' | 'settings';

type PendingConfirmAction =
  | { kind: 'resign' }
  | { kind: 'new-game' }
  | { kind: 'go-home' }
  | { kind: 'open-import' }
  | { kind: 'open-puzzles'; theme?: string | null }
  | { kind: 'open-editor'; fen?: string | null }
  | { kind: 'open-review'; game: SavedGame }
  | { kind: 'analyze-review'; game: SavedGame }
  | { kind: 'start-practice'; positions: PracticePosition[] };

function TabLoadingFallback({ label }: { label: string }) {
  return (
    <div className="tab-loading-state" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>Loading {label}…</span>
    </div>
  );
}

export interface PlayScreenProps {
  initialSideTab?: 'coach' | 'history' | 'stats' | 'settings';
  initialReviewGame?: SavedGame | null;
  initialPlayFromFen?: string | null;
  initialCustomBotSetup?: CustomBotGameSetup | null;
  initialPracticePositions?: PracticePosition[] | null;
  skipInitialNewGameDialog?: boolean;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onUpdateAppearance: (patch: { theme?: UiTheme; boardTheme?: BoardTheme }) => void;
  watchAnalysisDepth: number;
  onWatchAnalysisDepthChange: (depth: number) => void;
  watchDrawRules: WatchDrawRulesSettings;
  onWatchDrawRulesChange: (next: WatchDrawRulesSettings) => void;
  watchCommentarySettings: WatchCommentarySettings;
  onUpdateWatchCommentarySettings: (
    patch: Partial<WatchCommentarySettings>,
  ) => void;
  showWelcome: boolean;
  showShortcuts: boolean;
  onShowWelcome: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenImport: () => void;
  onOpenPuzzles?: (initialTheme?: string | null) => void;
  onOpenEditor?: (initialFen?: string | null) => void;
  onReanalyzeGame: (game: SavedGame) => void;
  onOpenWatchReview: (game: SavedGame) => void;
  onOpenInteractiveReview: (
    game: SavedGame,
    options?: { autoAnalyze?: boolean },
  ) => void;
  onGamesChanged: () => void;
}

export function PlayScreen({
  initialSideTab = 'coach',
  initialReviewGame = null,
  initialPlayFromFen = null,
  initialCustomBotSetup = null,
  initialPracticePositions = null,
  skipInitialNewGameDialog = false,
  theme,
  boardTheme,
  onToggleTheme,
  onUpdateAppearance,
  watchAnalysisDepth,
  onWatchAnalysisDepthChange,
  watchDrawRules,
  onWatchDrawRulesChange,
  watchCommentarySettings,
  onUpdateWatchCommentarySettings,
  showWelcome,
  showShortcuts,
  onShowWelcome,
  onOpenShortcuts,
  onGoHome,
  onOpenImport,
  onOpenPuzzles,
  onOpenEditor,
  onReanalyzeGame,
  onOpenWatchReview: _onOpenWatchReview,
  onOpenInteractiveReview,
  onGamesChanged,
}: PlayScreenProps) {
  const game = useChessGame({
    initialNewGameDialogOpen:
      !skipInitialNewGameDialog &&
      !initialReviewGame &&
      !initialCustomBotSetup &&
      (!initialPracticePositions || initialPracticePositions.length === 0),
  });
  const { togglePlayVoice } = useVoiceChannels();

  const [activeSideTab, setActiveSideTab] = useState<string>(initialSideTab);
  const [mobileTab, setMobileTab] = useState<MobileTabId>(initialSideTab);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [pendingPlayFromFen, setPendingPlayFromFen] = useState<string | null>(
    initialPlayFromFen,
  );
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmAction | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState<number>(480);
  const loadedInitialReviewRef = useRef(false);
  const loadedInitialPracticeRef = useRef(false);
  const loadedInitialBotSetupRef = useRef(false);

  const {
    pendingPromotion,
    isNewGameDialogOpen,
    stepBack,
    stepForward,
    takeBackFromWarning,
    coach,
    gameHistory,
    activeSavedGameId,
    loadSavedGameForReview,
    startNewGame,
    startPracticeSession,
    openNewGameDialog,
    setHoldEngineMoves,
  } = game;
  const { activeWarning, advanceWarningHint, continueAfterWarning, lesson } =
    coach;

  // Live coach feed (chat messages beside the board). Kept here, not in
  // CoachPanel, so it survives switching side tabs.
  const coachFeed = useCoachFeed({
    history: game.history,
    playerColor: game.playerColor,
    recordsByPly: game.moveRecordsByPly,
    unclassifiedPlies: game.unclassifiedPlies,
    engineUnavailable: game.engineStatus === 'error',
    praiseToast: coach.praiseToast,
    activeWarning: coach.activeWarning,
    warningExplanation: coach.warningExplanation,
    lesson,
  });

  // Dev-only timing: mark the moment the player's move input happens.
  const { handlePieceDrop, handleSquareClick } = game;
  const handlePieceDropTimed = useCallback(
    (...args: Parameters<typeof handlePieceDrop>) => {
      markMoveInput();
      return handlePieceDrop(...args);
    },
    [handlePieceDrop],
  );
  const handleSquareClickTimed = useCallback(
    (...args: Parameters<typeof handleSquareClick>) => {
      markMoveInput();
      return handleSquareClick(...args);
    },
    [handleSquareClick],
  );

  // Load initial review game once if navigated from Home ("Open last review")
  useEffect(() => {
    if (initialReviewGame && !loadedInitialReviewRef.current) {
      loadedInitialReviewRef.current = true;
      loadSavedGameForReview(initialReviewGame);
      setActiveSideTab('coach');
      setMobileTab('coach');
    }
  }, [initialReviewGame, loadSavedGameForReview]);

  // Launch directly into a custom-position bot game from Board Editor / Sandbox
  useEffect(() => {
    if (initialCustomBotSetup && !loadedInitialBotSetupRef.current) {
      loadedInitialBotSetupRef.current = true;
      startNewGame(
        initialCustomBotSetup.playerColor,
        initialCustomBotSetup.startFen,
        {
          botRating: initialCustomBotSetup.botRating,
          skillLevel: initialCustomBotSetup.skillLevel,
          coachMode: initialCustomBotSetup.coachMode,
          allowTakeBacks: initialCustomBotSetup.allowTakeBacks,
        },
      );
      setActiveSideTab('coach');
      setMobileTab('coach');
    }
  }, [initialCustomBotSetup, startNewGame]);

  // Launch directly into Practice mode when coming from ReviewScreen's "Practice my mistakes from this game"
  useEffect(() => {
    if (
      initialPracticePositions &&
      initialPracticePositions.length > 0 &&
      !loadedInitialPracticeRef.current
    ) {
      loadedInitialPracticeRef.current = true;
      startPracticeSession(initialPracticePositions);
      setActiveSideTab('coach');
      setMobileTab('coach');
    }
  }, [initialPracticePositions, startPracticeSession]);

  // Keep parent Home screen aware when saved games count changes
  useEffect(() => {
    onGamesChanged();
  }, [gameHistory.games.length, onGamesChanged]);

  const isLiveGameInProgress =
    !game.gameStatus.isGameOver &&
    activeSavedGameId === null &&
    game.practiceSession === null &&
    game.history.length >= 1;

  // Pause background import analysis while a live Play game is in progress
  useEffect(() => {
    sharedImportQueue.setLiveGameInProgress(isLiveGameInProgress);
    return () => {
      sharedImportQueue.setLiveGameInProgress(false);
    };
  }, [isLiveGameInProgress]);

  // Refresh local History tab state whenever background import analysis updates a game
  const importQueueState = useImportQueue();
  useEffect(() => {
    gameHistory.refreshFromStorage();
  }, [
    gameHistory,
    importQueueState.completedGamesInBatch,
    importQueueState.doneMoves,
  ]);

  useEffect(() => {
    setHoldEngineMoves(pendingConfirm !== null);
  }, [pendingConfirm, setHoldEngineMoves]);

  const activeSavedGame = useMemo<SavedGame | null>(() => {
    if (!activeSavedGameId) return null;
    return gameHistory.games.find((g) => g.id === activeSavedGameId) ?? null;
  }, [activeSavedGameId, gameHistory.games]);

  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const computeSize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const evalAllowance = game.showEvalBar ? 34 : 0;
      const availW = Math.max(200, stage.clientWidth - evalAllowance);

      if (vw < 600) {
        const maxBoardH = Math.max(200, Math.floor(vh * 0.37));
        setBoardSizePx(Math.floor(Math.min(availW, maxBoardH)));
      } else if (vw < 900) {
        const maxBoardH = Math.max(220, Math.floor(vh * 0.41));
        setBoardSizePx(Math.floor(Math.min(availW, maxBoardH)));
      } else {
        const availH = Math.max(240, stage.clientHeight);
        setBoardSizePx(Math.floor(Math.min(availW, availH)));
      }
    };

    computeSize();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', computeSize);
      return () => window.removeEventListener('resize', computeSize);
    }

    const observer = new ResizeObserver(computeSize);
    observer.observe(stage);
    window.addEventListener('resize', computeSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', computeSize);
    };
  }, [game.showEvalBar]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isFormInput) {
        return;
      }

      if (
        pendingPromotion ||
        isNewGameDialogOpen ||
        showWelcome ||
        showShortcuts ||
        pendingConfirm
      ) {
        return;
      }

      const lessonActive =
        lesson.status === 'playing' || lesson.status === 'paused';

      if (event.key === 'Escape') {
        if (mobileMoreOpen) {
          event.preventDefault();
          setMobileMoreOpen(false);
          return;
        }
        if (lessonActive || lesson.isSpeaking) {
          event.preventDefault();
          lesson.skip();
        }
        return;
      }

      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'm'
      ) {
        event.preventDefault();
        togglePlayVoice();
        return;
      }

      if (
        lessonActive &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        if (event.key === ' ' && target?.tagName !== 'BUTTON') {
          event.preventDefault();
          lesson.togglePlayPause();
          return;
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          lesson.next();
          return;
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          lesson.prev();
          return;
        }
      }

      if (activeWarning && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const keyLower = event.key.toLowerCase();
        if (keyLower === 'z') {
          event.preventDefault();
          takeBackFromWarning();
          return;
        }
        if (keyLower === 'h') {
          event.preventDefault();
          advanceWarningHint();
          return;
        }
        if (event.key === 'Enter' && target?.tagName !== 'BUTTON') {
          event.preventDefault();
          continueAfterWarning();
          return;
        }
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepBack();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepForward();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeWarning,
    advanceWarningHint,
    continueAfterWarning,
    isNewGameDialogOpen,
    lesson,
    mobileMoreOpen,
    pendingConfirm,
    pendingPromotion,
    showShortcuts,
    showWelcome,
    stepBack,
    stepForward,
    takeBackFromWarning,
    togglePlayVoice,
  ]);

  const topSide = game.boardOrientation === 'white' ? 'b' : 'w';
  const bottomSide = game.boardOrientation === 'white' ? 'w' : 'b';

  const getCapturedForSide = (side: 'w' | 'b') =>
    side === 'w' ? game.capturedPieces.byWhite : game.capturedPieces.byBlack;

  const getAdvantageForSide = (side: 'w' | 'b') =>
    side === 'w'
      ? Math.max(0, game.capturedPieces.materialAdvantage)
      : Math.max(0, -game.capturedPieces.materialAdvantage);

  const getRoleLabel = (side: 'w' | 'b') => {
    if (game.practiceSession) {
      return side === game.playerColor ? 'Practice' : 'Position';
    }
    if (game.engineStatus === 'error') {
      return 'Local';
    }
    return side === game.playerColor
      ? 'You'
      : `Stockfish · Lvl ${activeSavedGame ? activeSavedGame.skillLevel : game.skillLevel}`;
  };

  const statusTone: 'default' | 'check' | 'gameover' | 'checkmate' = game
    .gameStatus.isGameOver
    ? game.gameStatus.outcome === 'checkmate' ||
      game.gameStatus.outcome === 'resigned'
      ? 'checkmate'
      : 'gameover'
    : game.gameStatus.isCheck
      ? 'check'
      : 'default';

  const handleRequestOpenImport = () => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'open-import' });
      return;
    }
    onOpenImport();
  };

  const handleRequestGoHome = () => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'go-home' });
      return;
    }
    onGoHome();
  };

  const handleRequestOpenPuzzles = (initialTheme?: string | null) => {
    if (!onOpenPuzzles) return;
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'open-puzzles', theme: initialTheme ?? null });
      return;
    }
    onOpenPuzzles(initialTheme ?? null);
  };

  const handleRequestOpenEditor = (fen?: string | null) => {
    if (!onOpenEditor) return;
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'open-editor', fen: fen ?? null });
      return;
    }
    onOpenEditor(fen ?? null);
  };

  const handleRequestResign = () => {
    if (!game.canResign) return;
    setPendingConfirm({ kind: 'resign' });
  };

  const handleRequestNewGame = () => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'new-game' });
      return;
    }
    openNewGameDialog();
  };

  const buildCurrentFinishedSavedGame = (): SavedGame => {
    const existing = gameHistory.games.find(
      (g) => g.pgn === game.pgn && g.finalFen === game.fen,
    );
    if (existing) return existing;

    const playerRecords = Object.values(game.moveRecordsByPly)
      .filter((r) => r.color === game.playerColor)
      .sort((a, b) => a.ply - b.ply);

    let result: SavedGameResult = 'draw';
    if (game.gameStatus.winner === game.playerColor) result = 'win';
    else if (game.gameStatus.winner !== null) result = 'loss';

    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    for (const rec of playerRecords) {
      if (rec.class === 'blunder') blunders += 1;
      else if (rec.class === 'mistake') mistakes += 1;
      else if (rec.class === 'inaccuracy') inaccuracies += 1;
    }

    return {
      id: createSavedGameId(),
      dateIso: new Date().toISOString(),
      title: '',
      pgn: game.pgn,
      finalFen: game.fen,
      ...(game.isCustomStart ? { startFen: game.startingFen } : {}),
      ...(game.customBotRating !== null
        ? { customBotRating: game.customBotRating }
        : {}),
      playerColor: game.playerColor,
      skillLevel: game.skillLevel,
      mode: game.isCustomStart
        ? 'custom-bot'
        : coach.settings.enabled
          ? 'coach'
          : 'review',
      result,
      outcome: game.gameStatus.outcome,
      resultMessage: game.gameStatus.message,
      moveCount: Math.ceil(game.history.length / 2),
      opening: game.isCustomStart
        ? 'Custom position'
        : detectOpeningName(game.history.map((m) => m.san)),
      accuracy: computeAverageAccuracy(playerRecords),
      blunders,
      mistakes,
      inaccuracies,
      takeBacks: coach.stats.takeBacks,
      moveRecords: playerRecords,
    };
  };

  const handleOpenSavedReview = (saved: SavedGame) => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'open-review', game: saved });
      return;
    }
    onOpenInteractiveReview(saved);
  };

  const handleAnalyzeSaved = (saved: SavedGame) => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'analyze-review', game: saved });
      return;
    }
    onOpenInteractiveReview(saved, { autoAnalyze: true });
  };

  const handleStartPractice = (positions: PracticePosition[]) => {
    if (isLiveGameInProgress) {
      setPendingConfirm({ kind: 'start-practice', positions });
      return;
    }
    startPracticeSession(positions);
    setActiveSideTab('coach');
    setMobileTab('coach');
  };

  const handleConfirmAction = () => {
    const action = pendingConfirm;
    setPendingConfirm(null);
    if (!action) return;

    if (action.kind === 'resign') {
      game.resign();
    } else if (action.kind === 'new-game') {
      openNewGameDialog();
    } else if (action.kind === 'go-home') {
      onGoHome();
    } else if (action.kind === 'open-import') {
      onOpenImport();
    } else if (action.kind === 'open-puzzles') {
      onOpenPuzzles?.(action.theme ?? null);
    } else if (action.kind === 'open-editor') {
      onOpenEditor?.(action.fen ?? null);
    } else if (action.kind === 'open-review') {
      onOpenInteractiveReview(action.game);
    } else if (action.kind === 'analyze-review') {
      onOpenInteractiveReview(action.game, { autoAnalyze: true });
    } else if (action.kind === 'start-practice') {
      startPracticeSession(action.positions);
      setActiveSideTab('coach');
      setMobileTab('coach');
    }
  };

  const sideTabs = useMemo<SideTabDefinition[]>(
    () => [
      {
        id: 'coach',
        label: 'Coach',
        icon: 'coach',
        badge: coach.activeWarning ? '!' : null,
        render: () => (
          <CoachPanel
            settings={coach.settings}
            isPlayerTurn={game.turn === game.playerColor}
            isLive={game.isLive}
            isGameOver={game.gameStatus.isGameOver}
            gameOverMessage={game.gameStatus.message}
            isCoachThinking={coach.isCoachThinking}
            coachTimedOut={coach.coachTimedOut}
            evalPlainSummary={coach.evalPlainSummary}
            evalFormatted={coach.evalFormatted}
            threat={coach.currentThreat}
            isThreatGemini={coach.isThreatGemini}
            bestMoveAdvice={coach.bestMoveAdvice}
            isBestMoveGemini={coach.isBestMoveGemini}
            isBestMoveVisible={coach.isBestMoveVisible}
            isExtendingBestLine={coach.isExtendingBestLine}
            liveFen={game.fen}
            onUpdateSettings={coach.updateSettings}
            onRevealBestMove={coach.revealBestMove}
            onSpeakBestMove={coach.speakBestMove}
            onReadWholeBestLine={coach.readWholeBestLine}
            onSpeakThreat={coach.speakThreat}
            onSpeakStrategy={coach.speakStrategy}
            onSpeakWarning={coach.speakWarning}
            strategyPlan={coach.strategyPlan}
            isStrategyGemini={coach.isStrategyGemini}
            linePreview={coach.linePreview}
            onStartPreview={coach.startLinePreview}
            onPrevPreviewStep={coach.prevPreviewStep}
            onNextPreviewStep={coach.nextPreviewStep}
            onExitPreview={coach.exitLinePreview}
            activeWarning={coach.activeWarning}
            warningExplanation={coach.warningExplanation}
            warningHintExplanation={coach.warningHintExplanation}
            carriedHint={coach.carriedHint}
            onTakeBack={takeBackFromWarning}
            onShowHint={coach.advanceWarningHint}
            onContinueWarning={coach.continueAfterWarning}
            praiseToast={coach.praiseToast}
            stats={coach.stats}
            lesson={lesson}
            geminiCooldownNotice={coach.gemini.cooldownNotice}
            reviewSummary={coach.reviewSummary}
            selectedReviewMove={coach.selectedReviewMove}
            onSpeakReviewMove={coach.speakReviewMove}
            reviewableMistakeCount={coach.reviewableMistakeCount}
            batchExplain={coach.batchExplain}
            onExplainAllMistakes={coach.explainAllMistakes}
            onCancelExplainAllMistakes={coach.cancelExplainAllMistakes}
            activeSavedGame={activeSavedGame}
            onAnalyzeSavedGame={handleAnalyzeSaved}
            practiceSession={game.practiceSession}
            onRetryPractice={game.retryPracticePosition}
            onNextPractice={game.nextPracticePosition}
            onPrevPractice={game.prevPracticePosition}
            onRevealPracticeAnswer={game.revealPracticeAnswer}
            onExitPractice={game.exitPracticeSession}
            feedEntries={coachFeed}
          />
        ),
      },
      {
        id: 'history',
        label: 'History',
        icon: 'history',
        badge: gameHistory.games.length > 0 ? gameHistory.games.length : null,
        render: () => (
          <Suspense fallback={<TabLoadingFallback label="History" />}>
            <LazyHistoryTab
              games={gameHistory.games}
              activeReviewGameId={activeSavedGameId}
              trimmedNotice={gameHistory.trimmedNotice}
              quotaError={gameHistory.quotaError}
              storageUsage={gameHistory.storageUsage}
              onDismissNotices={gameHistory.dismissNotices}
              onOpenReview={handleOpenSavedReview}
              onAnalyzeGame={handleAnalyzeSaved}
              onReanalyzeGame={onReanalyzeGame}
              onOpenImport={handleRequestOpenImport}
              onEditPosition={
                onOpenEditor ? (fen) => handleRequestOpenEditor(fen) : undefined
              }
              onRenameGame={gameHistory.renameGame}
              onDeleteGame={gameHistory.deleteGame}
              onDeleteAllGames={gameHistory.deleteAllGames}
              onStartNewGame={handleRequestNewGame}
            />
          </Suspense>
        ),
      },
      {
        id: 'stats',
        label: 'Stats',
        icon: 'barChart',
        render: () => (
          <Suspense fallback={<TabLoadingFallback label="Stats" />}>
            <LazyStatsTab
              games={gameHistory.games}
              solvedPractice={gameHistory.solvedPractice}
              geminiEnabled={coach.gemini.status.isActive}
              geminiModel={coach.gemini.status.config.model}
              onStartPractice={handleStartPractice}
              onStartNewGame={handleRequestNewGame}
              onPracticeTheme={
                onOpenPuzzles
                  ? (themeId) => handleRequestOpenPuzzles(themeId)
                  : undefined
              }
            />
          </Suspense>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'settings',
        render: () => (
          <Suspense fallback={<TabLoadingFallback label="Settings" />}>
            <LazyCoachSettings
              settings={coach.settings}
              speechSupported={lesson.speechSupported}
              voices={lesson.voices}
              measuredWpm={lesson.measuredWpm}
              isTestingSpeed={lesson.isTestingSpeed}
              skillLevel={game.skillLevel}
              engineDisabled={game.engineStatus === 'error'}
              onSkillChange={game.setSkillLevel}
              theme={theme}
              boardTheme={boardTheme}
              onThemeChange={(nextTheme) =>
                onUpdateAppearance({ theme: nextTheme })
              }
              onBoardThemeChange={(nextBoardTheme) =>
                onUpdateAppearance({ boardTheme: nextBoardTheme })
              }
              isMasterMuted={game.isMuted}
              onToggleMasterMute={game.toggleMute}
              soundSettings={game.soundSettings}
              onUpdateSoundSettings={game.updateSoundSettings}
              onToggleRankSound={game.toggleRankSound}
              showDebug={game.showDebug}
              onToggleDebug={game.toggleDebug}
              onUpdate={coach.updateSettings}
              onTestVoice={lesson.testVoice}
              gemini={coach.gemini}
              games={gameHistory.games}
              storageUsage={gameHistory.storageUsage}
              offlineReady={gameHistory.offlineReady}
              watchAnalysisDepth={watchAnalysisDepth}
              onWatchAnalysisDepthChange={onWatchAnalysisDepthChange}
              watchDrawRules={watchDrawRules}
              onWatchDrawRulesChange={onWatchDrawRulesChange}
              watchCommentarySettings={watchCommentarySettings}
              onUpdateWatchCommentarySettings={onUpdateWatchCommentarySettings}
              onAfterImport={(mode) => {
                gameHistory.refreshFromStorage();
                onGamesChanged();
                if (mode === 'replace') {
                  window.location.reload();
                }
              }}
              onAfterResetSettings={() => {
                window.location.reload();
              }}
              onShowIntroAgain={onShowWelcome}
            />
          </Suspense>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeSavedGame,
      activeSavedGameId,
      boardTheme,
      coach,
      coachFeed,
      game,
      gameHistory,
      lesson,
      onGamesChanged,
      onShowWelcome,
      onUpdateAppearance,
      onWatchAnalysisDepthChange,
      openNewGameDialog,
      takeBackFromWarning,
      theme,
      watchAnalysisDepth,
    ],
  );

  const railWidthPx = boardSizePx + (game.showEvalBar ? 34 : 0);
  const railStyle = { width: `${railWidthPx}px`, maxWidth: '100%' };

  const handleSelectMobileTab = (tab: MobileTabId) => {
    setMobileTab(tab);
    setMobileMoreOpen(false);
    if (
      tab === 'coach' ||
      tab === 'history' ||
      tab === 'stats' ||
      tab === 'settings'
    ) {
      setActiveSideTab(tab);
    }
  };

  return (
    <div className="app-shell" data-mobile-tab={mobileTab}>
      <Header
        statusMessage={
          game.practiceSession
            ? `Practice · Position ${game.practiceSession.index + 1}/${game.practiceSession.positions.length}`
            : game.gameStatus.message
        }
        statusTone={statusTone}
        turn={game.turn}
        isGameOver={game.gameStatus.isGameOver}
        engineLoading={game.engineStatus === 'loading'}
        isEngineThinking={game.isEngineThinking}
        skillLevel={game.skillLevel}
        engineDisabled={game.engineStatus === 'error'}
        onSkillChange={game.setSkillLevel}
        coachSettings={coach.settings}
        onUpdateCoachSettings={coach.updateSettings}
        speechSupported={lesson.speechSupported}
        theme={theme}
        boardTheme={boardTheme}
        onToggleTheme={onToggleTheme}
        onBoardThemeChange={(nextBoardTheme) =>
          onUpdateAppearance({ boardTheme: nextBoardTheme })
        }
        onOpenShortcuts={onOpenShortcuts}
        onGoHome={handleRequestGoHome}
        onOpenPuzzles={
          onOpenPuzzles ? () => handleRequestOpenPuzzles() : undefined
        }
        onOpenEditor={
          onOpenEditor ? () => handleRequestOpenEditor() : undefined
        }
      />

      {game.engineError && (
        <div className="engine-error-banner" role="alert">
          <Icon name="alert" size={15} />
          <span>
            <strong>Engine unavailable:</strong> {game.engineError} You can
            still play moves manually on the board.
          </span>
        </div>
      )}

      <main className="workspace workspace--play">
        <section className="board-column" aria-label="Chessboard">
          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={topSide}
              roleLabel={getRoleLabel(topSide)}
              capturedPieces={getCapturedForSide(topSide)}
              materialAdvantage={getAdvantageForSide(topSide)}
              isActiveTurn={!game.gameStatus.isGameOver && game.turn === topSide}
              isThinking={
                game.isEngineThinking && topSide === game.engineColor
              }
            />
          </div>

          <div ref={boardStageRef} className="board-stage">
            <div
              className={`board-row ${
                game.showEvalBar ? 'board-row--with-eval' : ''
              }`}
            >
              {game.showEvalBar && (
                <EvalBar
                  evaluation={game.evaluation}
                  checkmateWinner={game.displayedCheckmateWinner}
                  boardOrientation={game.boardOrientation}
                  playerColor={game.playerColor}
                  evalBarStyle={coach.settings.evalBarStyle}
                  heightPx={boardSizePx}
                />
              )}

              <Board
                fen={game.displayedFen}
                boardOrientation={game.boardOrientation}
                boardSizePx={boardSizePx}
                isInteractive={game.canPlayerMove}
                lastMove={game.lastMove}
                checkedKingSquare={game.checkedKingSquare}
                selectedSquare={game.selectedSquare}
                legalTargets={game.legalTargets}
                badgeSquare={game.boardBadgeSquare}
                badgeClass={game.boardBadgeRecord?.class ?? null}
                arrows={coach.boardArrows}
                hintFromSquare={coach.hintFromSquare}
                lessonStep={lesson.currentStep}
                overlay={
                  game.showGameOverOverlay ? (
                    <GameOverOverlay
                      gameStatus={game.gameStatus}
                      playerColor={game.playerColor}
                      skillLevel={game.skillLevel}
                      plyCount={game.history.length}
                      lastMoveNumber={
                        game.history[game.history.length - 1]?.moveNumber
                      }
                      canUndo={game.canUndo}
                      onReviewGame={() =>
                        onOpenInteractiveReview(buildCurrentFinishedSavedGame())
                      }
                      onNewGame={game.openNewGameDialog}
                      onReviewBoard={game.dismissGameOverOverlay}
                      onUndo={game.undo}
                    />
                  ) : null
                }
                canDragPiece={game.canDragPiece}
                onPieceDrop={handlePieceDropTimed}
                onPieceDragStart={game.handlePieceDragStart}
                onSquareClick={handleSquareClickTimed}
              />
            </div>
          </div>

          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={bottomSide}
              roleLabel={getRoleLabel(bottomSide)}
              capturedPieces={getCapturedForSide(bottomSide)}
              materialAdvantage={getAdvantageForSide(bottomSide)}
              isActiveTurn={
                !game.gameStatus.isGameOver && game.turn === bottomSide
              }
              isThinking={
                game.isEngineThinking && bottomSide === game.engineColor
              }
            />
          </div>

          {lesson.status !== 'idle' && lesson.steps.length > 0 && (
            <div className="board-rail" style={railStyle}>
              <LessonControls
                status={lesson.status}
                stepIndex={lesson.stepIndex}
                totalSteps={lesson.steps.length}
                isSpeaking={lesson.isSpeaking}
                onPrev={lesson.prev}
                onTogglePlayPause={lesson.togglePlayPause}
                onNext={lesson.next}
                onReplay={lesson.replay}
                onSkip={lesson.skip}
                onSelectStep={lesson.goToStep}
              />
            </div>
          )}

          <div className="board-rail" style={railStyle}>
            <Controls
              canUndo={game.canUndo}
              canResign={game.canResign}
              showEvalBar={game.showEvalBar}
              isMuted={game.isMuted}
              onNewGame={handleRequestNewGame}
              onUndo={game.undo}
              onFlipBoard={game.flipBoard}
              onResign={handleRequestResign}
              onToggleEvalBar={game.toggleEvalBar}
              onToggleMute={game.toggleMute}
              onEditPosition={
                onOpenEditor
                  ? () => handleRequestOpenEditor(game.displayedFen)
                  : undefined
              }
            />
          </div>

          <div className="board-rail board-rail--last-move" style={railStyle}>
            <LastMoveCard
              move={game.activeCardMove}
              record={game.activeCardRecord}
              isAnalyzing={game.isActiveCardAnalyzing}
              isUnclassified={game.isActiveCardUnclassified}
              showDebug={game.showDebug}
            />
          </div>
        </section>

        <aside className="side-column">
          <div className="side-slot side-slot--tabs">
            <SidePanel
              tabs={sideTabs}
              activeTabId={activeSideTab}
              onSelectTab={(id) => {
                setActiveSideTab(id);
                if (
                  id === 'coach' ||
                  id === 'history' ||
                  id === 'stats' ||
                  id === 'settings'
                ) {
                  setMobileTab(id);
                }
              }}
            />
          </div>

          <div className="side-slot side-slot--moves">
            <MoveList
              movePairs={game.movePairs}
              moveRecordsByPly={game.moveRecordsByPly}
              viewIndex={game.viewIndex}
              isLive={game.isLive}
              onSelectMove={game.goToMove}
              onBackToLive={game.goToLive}
            />
          </div>
        </aside>
      </main>

      {mobileMoreOpen && (
        <div
          className="mobile-more-sheet"
          role="menu"
          aria-label="More sections"
        >
          <button
            type="button"
            role="menuitem"
            className={`mobile-more-item ${
              mobileTab === 'stats' ? 'mobile-more-item--active' : ''
            }`}
            onClick={() => handleSelectMobileTab('stats')}
          >
            <Icon name="barChart" size={15} />
            <span>Stats</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={`mobile-more-item ${
              mobileTab === 'settings' ? 'mobile-more-item--active' : ''
            }`}
            onClick={() => handleSelectMobileTab('settings')}
          >
            <Icon name="settings" size={15} />
            <span>Settings</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="mobile-more-item"
            onClick={() => {
              setMobileMoreOpen(false);
              onOpenShortcuts();
            }}
          >
            <Icon name="help" size={15} />
            <span>Shortcuts</span>
          </button>
        </div>
      )}

      <nav className="mobile-bottom-nav" aria-label="Mobile sections">
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobileTab === 'coach' ? 'mobile-nav-btn--active' : ''
          }`}
          aria-pressed={mobileTab === 'coach'}
          onClick={() => handleSelectMobileTab('coach')}
        >
          <Icon name="coach" size={16} />
          <span>Coach</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${
            mobileTab === 'moves' ? 'mobile-nav-btn--active' : ''
          }`}
          aria-pressed={mobileTab === 'moves'}
          onClick={() => handleSelectMobileTab('moves')}
        >
          <Icon name="list" size={16} />
          <span>Moves</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${
            mobileTab === 'history' ? 'mobile-nav-btn--active' : ''
          }`}
          aria-pressed={mobileTab === 'history'}
          onClick={() => handleSelectMobileTab('history')}
        >
          <Icon name="history" size={16} />
          <span>History</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${
            mobileTab === 'stats' ||
            mobileTab === 'settings' ||
            mobileMoreOpen
              ? 'mobile-nav-btn--active'
              : ''
          }`}
          aria-expanded={mobileMoreOpen}
          aria-haspopup="menu"
          onClick={() => setMobileMoreOpen((prev) => !prev)}
        >
          <Icon name="more" size={16} />
          <span>More</span>
        </button>
      </nav>

      {pendingConfirm && (
        <ConfirmDialog
          title={
            pendingConfirm.kind === 'resign'
              ? 'Resign this game?'
              : pendingConfirm.kind === 'go-home'
                ? 'Leave this game?'
                : 'Abandon the current game and start a new one?'
          }
          message={
            pendingConfirm.kind === 'resign'
              ? 'Stockfish will be declared the winner. You can still open the game review afterwards.'
              : pendingConfirm.kind === 'go-home'
                ? 'Your current game is still in progress. Returning to Home will end it.'
                : pendingConfirm.kind === 'new-game'
                  ? 'Your current game is still in progress. Starting a new game will discard it.'
                  : 'Your current game is still in progress. Leaving it now will discard the unfinished game.'
          }
          confirmLabel={
            pendingConfirm.kind === 'resign'
              ? 'Yes, resign'
              : pendingConfirm.kind === 'go-home'
                ? 'Yes, leave'
                : pendingConfirm.kind === 'new-game'
                  ? 'Yes, start new game'
                  : 'Yes, abandon game'
          }
          cancelLabel="No, keep playing"
          onConfirm={handleConfirmAction}
          onCancel={() => setPendingConfirm(null)}
        />
      )}

      <NewGameDialog
        isOpen={game.isNewGameDialogOpen && !showWelcome}
        canDismiss={game.canDismissNewGameDialog}
        startingFen={pendingPlayFromFen}
        skillLevel={game.skillLevel}
        onSkillChange={game.setSkillLevel}
        onStartGame={(color) => {
          const fenToUse = pendingPlayFromFen;
          setPendingPlayFromFen(null);
          game.startNewGame(color, fenToUse ?? undefined);
        }}
        onClose={() => {
          setPendingPlayFromFen(null);
          game.closeNewGameDialog();
        }}
      />

      <PromotionDialog
        pendingPromotion={game.pendingPromotion}
        onSelect={game.confirmPromotion}
        onCancel={game.cancelPromotion}
      />
    </div>
  );
}
