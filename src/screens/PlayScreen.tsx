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
import { CoachPanel } from '../components/CoachPanel';
import { useCoachFeed } from '../components/coachFeed/useCoachFeed';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Controls } from '../components/Controls';
import { EvalBar } from '../components/EvalBar';
import { GameOverOverlay } from '../components/GameOverOverlay';
import { Header } from '../components/Header';
import { Icon } from '../components/Icons';
import { BoardActionDock } from '../components/play/BoardActionDock';
import {
  PlayPanel,
  type PanelMenuItem,
  type PanelView,
} from '../components/play/PlayPanel';
import { Scoresheet } from '../components/play/Scoresheet';
import {
  buildScoresheet,
  classWord,
  type PlanNote,
} from '../components/play/scoresheetModel';
import {
  PlayerStrip,
  type PlungerState,
} from '../components/play/PlayerStrip';
import { WarningActions } from '../components/WarningBanner';
import { LessonControls } from '../components/LessonControls';
import { MoveList } from '../components/MoveList';
import { NewGameDialog } from '../components/NewGameDialog';
import { PromotionDialog } from '../components/PromotionDialog';
import { computeAverageAccuracy } from '../coach/explain';
import { useChessGame } from '../game/useChessGame';
import { useStillBoardSize } from '../hooks/useStillBoardSize';
import { detectOpeningName, matchOpeningBook } from '../history/openings';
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
  const { togglePlayVoice, playVoiceEnabled } = useVoiceChannels();

  const [panelView, setPanelView] = useState<PanelView>(initialSideTab);
  const mobileTab: MobileTabId = panelView;
  const [localHint, setLocalHint] = useState<{ ply: number; level: 1 | 2 } | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [pendingPlayFromFen, setPendingPlayFromFen] = useState<string | null>(
    initialPlayFromFen,
  );
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmAction | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const boardColumnRef = useRef<HTMLElement | null>(null);
  const boardSizePx = useStillBoardSize(boardColumnRef, game.showEvalBar);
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

  // What the coach said during the live game (notes, narration, plan tips).
  // Kept here so it survives switching panel tabs.
  const isPlayerTurn = game.turn === game.playerColor;
  const coachCapture = useCoachFeed({
    history: game.history,
    strategyPlan:
      coach.settings.enabled && isPlayerTurn && !game.gameStatus.isGameOver
        ? coach.strategyPlan
        : null,
    praiseToast: coach.praiseToast,
    activeWarning: coach.activeWarning,
    warningExplanation: coach.warningExplanation,
    lesson,
  });

  // Display-only hint for the player's turn (H without a coach warning):
  // first the piece to move, then the move itself. Cleared by the next move.
  const liveHint =
    localHint && localHint.ply === game.history.length && coach.bestMoveAdvice
      ? localHint
      : null;
  const hintNotes = useMemo<PlanNote[]>(() => {
    if (!liveHint || !coach.bestMoveAdvice) return [];
    const advice = coach.bestMoveAdvice;
    return [
      {
        id: `hint-${liveHint.ply}`,
        anchorPly: liveHint.ply,
        text:
          liveHint.level === 1
            ? `Hint: look at your piece on ${advice.from}.`
            : `Hint: try ${advice.moveSan}.`,
      },
    ];
  }, [coach.bestMoveAdvice, liveHint]);

  const scoresheetItems = useMemo(
    () =>
      buildScoresheet({
        moves: game.history,
        playerColor: game.playerColor,
        recordsByPly: game.moveRecordsByPly,
        unclassifiedPlies: game.unclassifiedPlies,
        engineUnavailable: game.engineStatus === 'error',
        coachEnabled: coach.settings.enabled,
        useBook: !game.isCustomStart,
        notes: coachCapture.notes,
        lessonLog: coachCapture.lessonLog,
        activeLesson: coachCapture.activeLesson,
        planNotes: [...coachCapture.planNotes, ...hintNotes],
      }),
    [
      coach.settings.enabled,
      coachCapture,
      game.engineStatus,
      game.history,
      game.isCustomStart,
      game.moveRecordsByPly,
      game.playerColor,
      game.unclassifiedPlies,
      hintNotes,
    ],
  );

  const canAskHint =
    coach.settings.enabled &&
    game.isLive &&
    !game.gameStatus.isGameOver &&
    (activeWarning !== null || (isPlayerTurn && coach.bestMoveAdvice !== null));
  const canAskBestMove =
    coach.settings.enabled &&
    game.isLive &&
    !game.gameStatus.isGameOver &&
    activeWarning === null &&
    isPlayerTurn &&
    coach.bestMoveAdvice !== null;
  const askHint = useCallback(() => {
    if (activeWarning) {
      advanceWarningHint();
      return;
    }
    const ply = game.history.length;
    setLocalHint((prev) =>
      prev && prev.ply === ply ? { ply, level: 2 } : { ply, level: 1 },
    );
  }, [activeWarning, advanceWarningHint, game.history.length]);
  const { revealBestMove } = coach;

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
      setPanelView('coach');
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
      setPanelView('coach');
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
      setPanelView('coach');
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
  const { refreshFromStorage: refreshHistoryFromStorage } = gameHistory;
  useEffect(() => {
    refreshHistoryFromStorage();
  }, [
    refreshHistoryFromStorage,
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
        if (keyLower === 'z' || event.key === 'Backspace') {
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

      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const keyLower = event.key.toLowerCase();
        if (keyLower === 'h' && canAskHint) {
          event.preventDefault();
          askHint();
          return;
        }
        if (keyLower === 'b' && canAskBestMove) {
          event.preventDefault();
          revealBestMove();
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
    askHint,
    canAskBestMove,
    canAskHint,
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
    revealBestMove,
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

  const opponentLevel = activeSavedGame
    ? activeSavedGame.skillLevel
    : game.skillLevel;

  const getStripProps = (side: 'w' | 'b') => {
    const isPlayer = side === game.playerColor;
    const colorName = side === 'w' ? 'White' : 'Black';
    let name: string;
    let detail: string;
    if (game.practiceSession) {
      name = isPlayer ? 'You' : 'Position';
      detail = colorName;
    } else if (game.engineStatus === 'error') {
      name = colorName;
      detail = 'Local play';
    } else if (isPlayer) {
      name = 'You';
      detail = `${colorName}, coach ${coach.settings.enabled ? 'on' : 'off'}`;
    } else {
      name = 'Coach bot';
      detail = `${colorName}, level ${opponentLevel}`;
    }
    const isOver = game.gameStatus.isGameOver;
    const toMove = !isOver && game.turn === side;
    const thinking = game.isEngineThinking && side === game.engineColor;
    let plunger: PlungerState = 'off';
    let plungerLabel = isOver ? 'Game over' : 'Waiting';
    if (thinking) {
      plunger = 'thinking';
      plungerLabel = 'Thinking';
    } else if (toMove) {
      plunger = 'on';
      plungerLabel = isPlayer ? 'Your move' : 'To move';
    }
    return {
      side,
      name,
      detail,
      avatarLabel: name === 'Coach bot' ? 'CB' : name === 'You' ? 'You' : colorName[0],
      capturedPieces: getCapturedForSide(side),
      materialAdvantage: getAdvantageForSide(side),
      plunger,
      plungerLabel,
    };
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
    setPanelView('coach');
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
      setPanelView('coach');
    }
  };

  const isReviewingSaved = activeSavedGame !== null;
  const showClassicCoach = game.practiceSession !== null || isReviewingSaved;
  const renderCoachPanel = (summaryOnly: boolean) => (
    <CoachPanel
      summaryOnly={summaryOnly}
      settings={coach.settings}
      isPlayerTurn={isPlayerTurn}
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
    />
  );

  const activeMomentId =
    coach.settings.enabled && activeWarning
      ? `moment-${activeWarning.ply}-${activeWarning.moveRecord.san}`
      : null;
  const momentHint =
    activeWarning && activeWarning.hintLevel >= 1
      ? (coach.warningHintExplanation ??
        (activeWarning.bestMoveFrom
          ? `look at your piece on ${activeWarning.bestMoveFrom}.`
          : null))
      : null;
  const momentActions = activeWarning ? (
    <>
      <button type="button" className="pbtn pbtn--primary" onClick={takeBackFromWarning}>
        Take back <kbd>⌫</kbd>
      </button>
      <button type="button" className="pbtn" onClick={coach.speakWarning}>
        Show the line
      </button>
      <button type="button" className="pbtn pbtn--link" onClick={continueAfterWarning}>
        Keep playing
      </button>
    </>
  ) : null;

  const renderHistoryPane = () => (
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
  );

  const renderStatsPane = () => (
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
  );

  const renderSettingsPane = () => (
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
        onThemeChange={(nextTheme) => onUpdateAppearance({ theme: nextTheme })}
        onBoardThemeChange={(nextBoardTheme) =>
          onUpdateAppearance({ boardTheme: nextBoardTheme })
        }
        isMasterMuted={game.isMuted}
        onToggleMasterMute={game.toggleMute}
        soundSettings={game.soundSettings}
        onUpdateSoundSettings={game.updateSoundSettings}
        onToggleRankSound={game.toggleRankSound}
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
  );

  const renderCoachPane = () =>
    showClassicCoach ? (
      renderCoachPanel(false)
    ) : (
      <Scoresheet
        items={scoresheetItems}
        viewPly={game.viewIndex}
        onSelectPly={game.goToMove}
        activeMomentId={activeMomentId}
        momentActions={momentActions}
        momentHint={momentHint}
        emptyText={
          game.gameStatus.isGameOver
            ? null
            : coach.settings.enabled
            ? 'Make your move. Each move gets a line here, and the coach speaks up when it matters.'
            : 'The coach is off. Moves still go on the scoresheet.'
        }
        footer={game.gameStatus.isGameOver ? renderCoachPanel(true) : null}
      />
    );

  const renderMovesPane = () => (
    <MoveList
      movePairs={game.movePairs}
      moveRecordsByPly={game.moveRecordsByPly}
      viewIndex={game.viewIndex}
      isLive={game.isLive}
      onSelectMove={game.goToMove}
      onBackToLive={game.goToLive}
    />
  );

  const openingTitle = useMemo(() => {
    if (isReviewingSaved && activeSavedGame) {
      return activeSavedGame.title || activeSavedGame.opening;
    }
    if (game.practiceSession) return 'Practice';
    if (game.history.length === 0) return 'New game';
    if (game.isCustomStart) return 'Custom position';
    const sans = game.history.map((m) => m.san);
    return matchOpeningBook(sans).name ?? detectOpeningName(sans);
  }, [activeSavedGame, game.history, game.isCustomStart, game.practiceSession, isReviewingSaved]);

  const panelSubtitle = isReviewingSaved
    ? 'Saved game'
    : game.practiceSession
      ? `Position ${game.practiceSession.index + 1} of ${game.practiceSession.positions.length}`
      : game.engineStatus === 'error'
        ? 'Engine unavailable, local play'
        : `vs Coach bot, level ${game.skillLevel}`;

  const panelStatus =
    lesson.speechBlocked && playVoiceEnabled ? (
      <button
        type="button"
        className="pbtn pbtn--link"
        onClick={() => {
          lesson.dismissSpeechBlocked();
          lesson.replay();
        }}
      >
        Turn on voice
      </button>
    ) : coach.gemini.cooldownNotice ? (
      <span className="ppanel__status-text" title={coach.gemini.cooldownNotice}>
        AI notes paused
      </span>
    ) : coach.stats.accuracy !== null ? (
      <span className="ppanel__status-text" title="Average move accuracy this game">
        Accuracy <b>{Math.round(coach.stats.accuracy)}%</b>
      </span>
    ) : null;

  const panelMenuItems: PanelMenuItem[] = [
    { id: 'new', label: 'New game', onSelect: handleRequestNewGame },
    { id: 'history', label: 'Game history', onSelect: () => setPanelView('history') },
    { id: 'settings', label: 'Settings', onSelect: () => setPanelView('settings') },
    {
      id: 'plan',
      label: 'Explain the plan',
      onSelect: coach.speakStrategy,
      disabled: !coach.settings.enabled || game.gameStatus.isGameOver,
    },
    { id: 'flip', label: 'Flip board', onSelect: game.flipBoard },
    { id: 'shortcuts', label: 'Keyboard shortcuts', onSelect: onOpenShortcuts },
  ];

  const showLessonDock = lesson.status !== 'idle' && lesson.steps.length > 0;
  const showWarningDock = coach.settings.enabled && activeWarning !== null;
  const lessonControls = showLessonDock ? (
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
  ) : null;
  // Board overlay: lesson step controls everywhere; on phones also the
  // warning buttons (wider screens have them in the moment in the feed).
  const boardDock = lessonControls ? (
    <BoardActionDock
      label={
        showWarningDock && activeWarning
          ? `${activeWarning.moveRecord.san} · ${classWord(activeWarning.moveRecord.class)}`
          : 'Coach lesson'
      }
      tone={showWarningDock && activeWarning ? activeWarning.moveRecord.class : undefined}
    >
      {showWarningDock && activeWarning && (
        <div className="board-dock__phone-only">
          <WarningActions
            warning={activeWarning}
            onTakeBack={takeBackFromWarning}
            onShowHint={advanceWarningHint}
            onContinue={continueAfterWarning}
          />
        </div>
      )}
      {lessonControls}
    </BoardActionDock>
  ) : showWarningDock && activeWarning ? (
    <BoardActionDock
      phoneOnly
      tone={activeWarning.moveRecord.class}
      label={`${activeWarning.moveRecord.san} · ${classWord(activeWarning.moveRecord.class)}`}
    >
      <WarningActions
        warning={activeWarning}
        onTakeBack={takeBackFromWarning}
        onShowHint={advanceWarningHint}
        onContinue={continueAfterWarning}
      />
    </BoardActionDock>
  ) : null;

  const railWidthPx = boardSizePx + (game.showEvalBar ? 34 : 0);
  const railStyle = { width: `${railWidthPx}px`, maxWidth: '100%' };

  const handleSelectMobileTab = (tab: MobileTabId) => {
    setPanelView(tab);
    setMobileMoreOpen(false);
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
        <section
          ref={boardColumnRef}
          className="board-column board-column--still"
          aria-label="Chessboard"
          data-ply-count={game.history.length}
        >
          <div className="board-rail" style={railStyle}>
            <PlayerStrip {...getStripProps(topSide)} />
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
            <PlayerStrip {...getStripProps(bottomSide)} />
          </div>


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

          {boardDock}
        </section>

        <aside className="side-column side-column--panel">
          <PlayPanel
            title={openingTitle}
            subtitle={panelSubtitle}
            status={panelStatus}
            view={panelView}
            onViewChange={setPanelView}
            panes={{
              coach: renderCoachPane,
              moves: renderMovesPane,
              stats: renderStatsPane,
              history: renderHistoryPane,
              settings: renderSettingsPane,
            }}
            nav={{
              canBack: game.viewIndex > 0,
              canForward: !game.isLive,
              onFirst: () => game.goToMove(0),
              onPrev: stepBack,
              onNext: stepForward,
              onLast: game.goToLive,
            }}
            hint={{ enabled: canAskHint, onClick: askHint }}
            bestMove={{ enabled: canAskBestMove, onClick: revealBestMove }}
            menuItems={panelMenuItems}
          />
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
