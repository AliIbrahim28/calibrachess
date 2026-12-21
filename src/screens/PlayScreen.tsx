import {
  lazy,
  Suspense,
  type CSSProperties,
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
import { EvalBar } from '../components/EvalBar';
import { GameOverOverlay } from '../components/GameOverOverlay';
import { Icon } from '../components/Icons';
import { BoardActionDock } from '../components/play/BoardActionDock';
import {
  PlayPanel,
  type PanelView,
} from '../components/play/PlayPanel';
import {
  GameMenu,
  MoreDots,
  type GameMenuItem,
} from '../components/play/GameMenu';
import { PlayTopBar } from '../components/play/PlayTopBar';
import { PlayActionBar } from '../components/play/PlayActionBar';
import { SoundButton } from '../components/play/SoundButton';
import { formatLcdEval } from '../components/play/evalLabel';
import { ModeRail, type RailMode } from '../components/shell/ModeRail';
import { ScreenBoundary } from '../components/shell/ScreenBoundary';
import { Scoresheet } from '../components/play/Scoresheet';
import {
  buildScoresheet,
  type PlanNote,
} from '../components/play/scoresheetModel';
import {
  PlayerStrip,
  type PlungerState,
} from '../components/play/PlayerStrip';
import { LessonControls } from '../components/LessonControls';
import { MoveList } from '../components/MoveList';
import { NewGameDialog } from '../components/NewGameDialog';
import { PromotionDialog } from '../components/PromotionDialog';
import { computeAverageAccuracy } from '../coach/explain';
import { useChessGame } from '../game/useChessGame';
import { useLiveGameReport, type LiveGameSummary } from '../app/liveGame';
import { STILL_BOARD_LAYOUT, useStillBoardSize } from '../hooks/useStillBoardSize';
import {
  BOT_STRENGTH_LEVELS,
  formatApproxRating,
  getNearestStrengthLevel,
} from '../engine/strength';
import type { StoredLiveGame } from '../game/liveGameStorage';
import {
  describeOpponent,
  legacyLevelForRating,
  savedBotRating,
} from '../game/opponentRating';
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
import { useBackgroundVoice, useVoiceChannels } from '../voice/voiceStore';
import type { WatchCommentarySettings } from '../watch/commentary';
import type { WatchDrawRulesSettings } from '../watch/drawRules';
import { Button } from '../components/ui/Button';

const LazyHistoryTab = lazy(() => import('../components/HistoryTab'));
const LazyStatsTab = lazy(() => import('../components/StatsTab'));
const LazyCoachSettings = lazy(() => import('../components/CoachSettings'));

type PendingConfirmAction =
  | { kind: 'resign' }
  | { kind: 'new-game' }
  | { kind: 'go-home' }
  | { kind: 'open-import' }
  | { kind: 'open-puzzles'; theme?: string | null }
  | { kind: 'open-editor'; fen?: string | null }
  | { kind: 'open-review'; game: SavedGame }
  | { kind: 'analyze-review'; game: SavedGame }
  | { kind: 'start-practice'; positions: PracticePosition[] }
  | { kind: 'open-mode'; mode: RailMode };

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
  /** A game saved before a refresh, to carry on with. */
  initialLiveGame?: StoredLiveGame | null;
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
  /** Mode rail: open another mode (puzzles, review, watch, editor, import). */
  onOpenMode?: (mode: RailMode) => void;
  /** Mode rail hover/focus: start loading that mode's code early. */
  onPreloadMode?: (mode: RailMode) => void;
  /** Home's "Continue game" card: the game in progress, or null. */
  onLiveGameChange?: (summary: LiveGameSummary | null) => void;
  /** False while Play is kept behind another screen (Home). */
  inFront?: boolean;
}

export function PlayScreen({
  initialSideTab = 'coach',
  initialReviewGame = null,
  initialPlayFromFen = null,
  initialCustomBotSetup = null,
  initialPracticePositions = null,
  skipInitialNewGameDialog = false,
  initialLiveGame = null,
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
  onOpenMode,
  onPreloadMode,
  onLiveGameChange,
  inFront = true,
}: PlayScreenProps) {
  const game = useChessGame({
    initialNewGameDialogOpen:
      !skipInitialNewGameDialog &&
      !initialReviewGame &&
      !initialCustomBotSetup &&
      (!initialPracticePositions || initialPracticePositions.length === 0),
    initialLiveGame,
    silent: !inFront,
  });
  const { togglePlayVoice, playVoiceEnabled } = useVoiceChannels();
  useBackgroundVoice('play', !inFront);
  useLiveGameReport(game, onLiveGameChange);

  const [panelView, setPanelView] = useState<PanelView>(initialSideTab);
  const [localHint, setLocalHint] = useState<{ ply: number; level: 1 | 2 } | null>(null);
  const [pendingPlayFromFen, setPendingPlayFromFen] = useState<string | null>(
    initialPlayFromFen,
  );
  const [pendingConfirm, setPendingConfirm] =
    useState<PendingConfirmAction | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const boardSizePx = useStillBoardSize(workspaceRef, game.showEvalBar);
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
  const { canUndo: gameCanUndo, flipBoard, undo: undoMove } = game;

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
        if (keyLower === 'f') {
          event.preventDefault();
          flipBoard();
          return;
        }
        if (event.key === 'Backspace' && gameCanUndo) {
          event.preventDefault();
          undoMove();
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
    gameCanUndo,
    flipBoard,
    undoMove,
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

  const opponentRating = activeSavedGame ? savedBotRating(activeSavedGame) : game.botRating;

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
      detail = `${colorName}, ${describeOpponent(opponentRating)}`;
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
      if (game.gameStatus.isCheck) plungerLabel = 'Check';
      else plungerLabel = isPlayer ? 'Your move' : 'To move';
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


  // Home keeps the game alive (Continue game), so only leaving without that ends it.
  const leaveEndsGame =
    isLiveGameInProgress && (!onLiveGameChange || game.engineStatus === 'error');

  const handleRequestOpenImport = () => {
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'open-import' });
      return;
    }
    onOpenImport();
  };

  const handleRequestGoHome = () => {
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'go-home' });
      return;
    }
    onGoHome();
  };

  const handleRequestOpenPuzzles = (initialTheme?: string | null) => {
    if (!onOpenPuzzles) return;
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'open-puzzles', theme: initialTheme ?? null });
      return;
    }
    onOpenPuzzles(initialTheme ?? null);
  };

  const handleRequestOpenEditor = (fen?: string | null) => {
    if (!onOpenEditor) return;
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'open-editor', fen: fen ?? null });
      return;
    }
    onOpenEditor(fen ?? null);
  };

  const handleRailSelect = (mode: RailMode) => {
    if (mode === 'play') return;
    if (!onOpenMode) return;
    if (mode === 'settings' && leaveEndsGame) {
      // Leaving would end the game, so the same settings open in the panel.
      setPanelView('settings');
      return;
    }
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'open-mode', mode });
      return;
    }
    onOpenMode(mode);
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
      customBotRating: game.botRating,
      playerColor: game.playerColor,
      skillLevel: legacyLevelForRating(game.botRating),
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
    if (leaveEndsGame) {
      setPendingConfirm({ kind: 'open-review', game: saved });
      return;
    }
    onOpenInteractiveReview(saved);
  };

  const handleAnalyzeSaved = (saved: SavedGame) => {
    if (leaveEndsGame) {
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
    } else if (action.kind === 'open-mode') {
      onOpenMode?.(action.mode);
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
      <Button variant="primary" kbd="⌫" onClick={takeBackFromWarning}>
        Take back
      </Button>
      <Button onClick={coach.speakWarning}>Show the line</Button>
      <Button variant="link" onClick={continueAfterWarning}>
        Keep playing
      </Button>
    </>
  ) : null;

  const renderHistoryPane = () => (
    <ScreenBoundary>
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
    </ScreenBoundary>
  );

  const renderStatsPane = () => (
    <ScreenBoundary>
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
    </ScreenBoundary>
  );

  const renderSettingsPane = () => (
    <ScreenBoundary>
    <Suspense fallback={<TabLoadingFallback label="Settings" />}>
      <LazyCoachSettings
        settings={coach.settings}
        speechSupported={lesson.speechSupported}
        voices={lesson.voices}
        measuredWpm={lesson.measuredWpm}
        isTestingSpeed={lesson.isTestingSpeed}
        botRating={game.botRating}
        engineDisabled={game.engineStatus === 'error'}
        onBotRatingChange={game.setBotRating}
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
    </ScreenBoundary>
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
        : `vs Coach bot, ${describeOpponent(game.botRating)}`;

  const panelStatus =
    lesson.speechBlocked && playVoiceEnabled ? (
      <Button
        variant="link"
        size="sm"
        onClick={() => {
          lesson.dismissSpeechBlocked();
          lesson.replay();
        }}
      >
        Turn on voice
      </Button>
    ) : coach.gemini.cooldownNotice ? (
      <span className="ppanel__status-text" title={coach.gemini.cooldownNotice}>
        AI notes paused
      </span>
    ) : coach.stats.accuracy !== null ? (
      <span className="ppanel__status-text" title="Average move accuracy this game">
        Accuracy <b>{Math.round(coach.stats.accuracy)}%</b>
      </span>
    ) : null;

  const takeBack = activeWarning
    ? { enabled: true, onClick: takeBackFromWarning }
    : { enabled: game.canUndo, onClick: game.undo };

  const botLevelIndex = BOT_STRENGTH_LEVELS.indexOf(getNearestStrengthLevel(game.botRating));
  const gameMenuItems: GameMenuItem[] = [
    { kind: 'action', id: 'new', label: 'New game', onSelect: handleRequestNewGame },
    { kind: 'action', id: 'takeback', label: 'Take back', kbd: '⌫', onSelect: takeBack.onClick, disabled: !takeBack.enabled },
    { kind: 'action', id: 'flip', label: 'Flip board', kbd: 'F', onSelect: game.flipBoard },
    {
      kind: 'action',
      id: 'plan',
      label: 'Explain the plan',
      onSelect: coach.speakStrategy,
      disabled: !coach.settings.enabled || game.gameStatus.isGameOver,
    },
    { kind: 'action', id: 'resign', label: 'Resign', onSelect: handleRequestResign, disabled: !game.canResign, danger: true },
    { kind: 'divider', id: 'd1' },
    {
      kind: 'stepper',
      id: 'level',
      label: 'Bot',
      value: botLevelIndex,
      display: formatApproxRating(game.botRating),
      min: 0,
      max: BOT_STRENGTH_LEVELS.length - 1,
      onChange: (index) => game.setBotRating(BOT_STRENGTH_LEVELS[index].approxRating),
      disabled: game.engineStatus === 'error',
    },
    {
      kind: 'toggle',
      id: 'coach',
      label: 'Coach',
      checked: coach.settings.enabled,
      onToggle: () => coach.updateSettings({ enabled: !coach.settings.enabled }),
    },
    { kind: 'toggle', id: 'eval', label: 'Eval bar', checked: game.showEvalBar, onToggle: game.toggleEvalBar },
    { kind: 'toggle', id: 'sound', label: 'Sound', checked: !game.isMuted, onToggle: game.toggleMute },
    { kind: 'toggle', id: 'theme', label: 'Light mode', checked: theme === 'light', onToggle: onToggleTheme },
    { kind: 'divider', id: 'd2' },
    { kind: 'action', id: 'history', label: 'Game history', onSelect: () => setPanelView('history') },
    { kind: 'action', id: 'settings', label: 'All settings', onSelect: () => setPanelView('settings') },
    ...(onOpenEditor
      ? [{ kind: 'action' as const, id: 'edit', label: 'Edit this position', onSelect: () => handleRequestOpenEditor(game.displayedFen) }]
      : []),
    { kind: 'action', id: 'shortcuts', label: 'Keyboard shortcuts', kbd: '?', onSelect: onOpenShortcuts },
  ];

  const lcdEval = game.showEvalBar
    ? formatLcdEval(game.evaluation, game.displayedCheckmateWinner)
    : null;

  const showLessonDock = lesson.status !== 'idle' && lesson.steps.length > 0;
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
  // Lesson steps: panel band on wide screens, board overlay on phones.
  const boardDock = lessonControls ? (
    <BoardActionDock label="Coach lesson" phoneOnly>{lessonControls}</BoardActionDock>
  ) : null;

  const evalAllowancePx = game.showEvalBar ? STILL_BOARD_LAYOUT.evalBarPx : 0;
  const railStyle = { width: `${boardSizePx + evalAllowancePx}px`, maxWidth: '100%' };
  const soundButton = <SoundButton muted={game.isMuted} onToggle={game.toggleMute} />;

  return (
    <div
      className="app-shell app-shell--play play-shell"
      style={{ '--board-px': `${boardSizePx}px` } as CSSProperties}
    >
      <ModeRail
        current="play"
        onSelect={handleRailSelect}
        onPreload={onPreloadMode}
        onHome={handleRequestGoHome}
      />

      <PlayTopBar
        title={openingTitle}
        subtitle={panelSubtitle}
        evalLabel={lcdEval}
        onBack={handleRequestGoHome}
        tools={
          <>
            {soundButton}
            <GameMenu
              items={gameMenuItems}
              placement="sheet"
              triggerLabel="Game menu"
              triggerContent={<MoreDots />}
            />
          </>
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

      <main ref={workspaceRef} className="workspace workspace--play">
        <section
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
                      botRating={game.botRating}
                      plyCount={game.history.length}
                      lastMoveNumber={
                        game.history[game.history.length - 1]?.moveNumber
                      }
                      accuracy={coach.stats.accuracy}
                      onReviewGame={() =>
                        onOpenInteractiveReview(buildCurrentFinishedSavedGame())
                      }
                      onNewGame={game.openNewGameDialog}
                      onRematch={() =>
                        game.startNewGame(
                          game.playerColor,
                          game.isCustomStart ? game.startingFen : undefined,
                        )
                      }
                      onViewBoard={game.dismissGameOverOverlay}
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

          {boardDock}
        </section>

        <aside className="side-column side-column--panel">
          <PlayPanel
            title={openingTitle}
            subtitle={panelSubtitle}
            status={panelStatus}
            tools={soundButton}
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
            menuItems={gameMenuItems}
            dock={lessonControls}
          />
        </aside>
      </main>

      <PlayActionBar
        hint={{ enabled: canAskHint, onClick: askHint }}
        takeBack={takeBack}
        bestMove={{ enabled: canAskBestMove, onClick: revealBestMove }}
        more={
          <GameMenu
            items={gameMenuItems}
            placement="sheet"
            triggerLabel="More"
            triggerClassName="pbar__btn"
            triggerContent={
              <>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
                <span>More</span>
              </>
            }
          />
        }
      />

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
        botRating={game.botRating}
        onBotRatingChange={game.setBotRating}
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
