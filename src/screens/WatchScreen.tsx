import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useGeminiStatus } from '../ai/useGeminiStatus';
import {
  loadCoachSettings,
  saveCoachSettings,
  type CoachSettings,
} from '../coach/types';
import { Board } from '../components/Board';
import { CapturedPieces } from '../components/CapturedPieces';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EvalBar } from '../components/EvalBar';
import { Icon } from '../components/Icons';
import { LessonControls } from '../components/LessonControls';
import { MoveList } from '../components/MoveList';
import { ScreenHeader } from '../components/ScreenHeader';
import { SidePanel, type SideTabDefinition } from '../components/SidePanel';
import { WatchCoachTab } from '../components/WatchCoachTab';
import { formatApproxRating } from '../engine/strength';
import {
  createSavedGameId,
  type SavedGame,
  type SavedGameResult,
} from '../history/storage';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import { useGameHistory } from '../hooks/useGameHistory';
import { useLessonPlayer } from '../hooks/useLessonPlayer';
import { useSoundSettings } from '../hooks/useSoundSettings';
import { sharedImportQueue } from '../import/queue';
import type { PracticePosition } from '../stats/practiceQueue';
import {
  getReviewVoiceChannel,
  getVoiceChannel,
  getVoiceChannelEnabled,
  useVoiceChannels,
} from '../voice/voiceStore';
import {
  buildWhyThisMoveLesson,
  type CommentaryMode,
  type WatchCommentaryItem,
  type WatchCommentarySettings,
} from '../watch/commentary';
import type { WatchDrawRulesSettings } from '../watch/drawRules';
import type { WatchMatchConfig } from '../watch/openings';
import { useMatch, type MatchSpeedMultiplier } from '../watch/useMatch';

const LazyHistoryTab = lazy(() => import('../components/HistoryTab'));
const LazyStatsTab = lazy(() => import('../components/StatsTab'));
const LazyCoachSettings = lazy(() => import('../components/CoachSettings'));

const SPEED_OPTIONS: readonly MatchSpeedMultiplier[] = [0.5, 1, 2, 4];

type MobileTabId = 'coach' | 'moves' | 'history' | 'stats' | 'settings';

type PendingWatchLeave =
  | { kind: 'home' }
  | { kind: 'import' }
  | { kind: 'puzzles'; theme?: string | null }
  | { kind: 'editor'; fen?: string | null }
  | { kind: 'new-match' }
  | { kind: 'open-review'; game: SavedGame; autoAnalyze?: boolean }
  | { kind: 'open-watch-review'; game: SavedGame }
  | { kind: 'play-new' }
  | { kind: 'play-from-here'; fen: string }
  | { kind: 'practice'; positions: PracticePosition[] };

function TabLoadingFallback({ label }: { label: string }) {
  return (
    <div className="tab-loading-state" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>Loading {label}…</span>
    </div>
  );
}

export interface WatchScreenProps {
  initialConfig: WatchMatchConfig;
  savedWatchGame?: SavedGame | null;
  watchAnalysisDepth: number;
  onWatchAnalysisDepthChange: (depth: number) => void;
  watchDrawRules: WatchDrawRulesSettings;
  onWatchDrawRulesChange: (next: WatchDrawRulesSettings) => void;
  watchCommentarySettings: WatchCommentarySettings;
  onUpdateWatchCommentarySettings: (
    patch: Partial<WatchCommentarySettings>,
  ) => void;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onUpdateAppearance: (patch: {
    theme?: UiTheme;
    boardTheme?: BoardTheme;
  }) => void;
  showShortcuts: boolean;
  onShowWelcome: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenImport: () => void;
  onOpenPuzzles?: (initialTheme?: string | null) => void;
  onOpenEditor?: (initialFen?: string | null) => void;
  onReanalyzeGame: (game: SavedGame) => void;
  onOpenSetup: (workerError?: string) => void;
  onOpenInteractiveReview: (
    game: SavedGame,
    options?: { autoAnalyze?: boolean },
  ) => void;
  onOpenSavedWatch: (game: SavedGame) => void;
  onPlayFromHere: (fen: string) => void;
  onStartNewPlayGame: () => void;
  onGamesChanged: () => void;
}

export function WatchScreen({
  initialConfig,
  savedWatchGame = null,
  watchAnalysisDepth,
  onWatchAnalysisDepthChange,
  watchDrawRules,
  onWatchDrawRulesChange,
  watchCommentarySettings: commentarySettings,
  onUpdateWatchCommentarySettings,
  theme,
  boardTheme,
  onToggleTheme,
  onUpdateAppearance,
  showShortcuts,
  onShowWelcome,
  onOpenShortcuts,
  onGoHome,
  onOpenImport,
  onOpenPuzzles,
  onOpenEditor,
  onReanalyzeGame,
  onOpenSetup,
  onOpenInteractiveReview,
  onOpenSavedWatch,
  onPlayFromHere,
  onStartNewPlayGame,
  onGamesChanged,
}: WatchScreenProps) {
  const [activeSideTab, setActiveSideTab] = useState<string>('coach');
  const [mobileTab, setMobileTab] = useState<MobileTabId>('coach');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [coachSettings, setCoachSettings] = useState<CoachSettings>(() =>
    loadCoachSettings(),
  );
  const [showReportOverride, setShowReportOverride] = useState<boolean | null>(
    savedWatchGame ? true : null,
  );
  const [activeTourIndex, setActiveTourIndex] = useState<number | null>(null);
  const [isInteractiveLesson, setIsInteractiveLesson] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<PendingWatchLeave | null>(
    null,
  );
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState<number>(480);
  const activeCommentaryPlyRef = useRef<number | null>(null);
  const { watchVoiceEnabled, toggleWatchVoice } = useVoiceChannels();

  const { soundSettings, updateSoundSettings, toggleRankSound } =
    useSoundSettings();
  const gameHistory = useGameHistory();
  const gemini = useGeminiStatus();
  const lesson = useLessonPlayer(coachSettings, getVoiceChannel('watch'));
  const lessonPlayRef = useRef(lesson.play);
  const lessonUpdateTextRef = useRef(lesson.updateStepsText);
  const lessonSkipRef = useRef(lesson.skip);
  const lessonStepsRef = useRef(lesson.steps);

  useEffect(() => {
    lessonPlayRef.current = lesson.play;
    lessonUpdateTextRef.current = lesson.updateStepsText;
    lessonSkipRef.current = lesson.skip;
    lessonStepsRef.current = lesson.steps;
  }, [lesson.play, lesson.skip, lesson.steps, lesson.updateStepsText]);

  const handleWorkerFailure = useCallback(
    (message: string) => {
      onOpenSetup(message);
    },
    [onOpenSetup],
  );

  const handleLiveCommentary = useCallback((item: WatchCommentaryItem) => {
    activeCommentaryPlyRef.current = item.ply;
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    lessonPlayRef.current([item.lessonStep], {
      speak: getVoiceChannelEnabled('watch'),
    });
  }, []);

  const handleUpdateLiveCommentaryText = useCallback(
    (ply: number, rewrittenText: string) => {
      if (activeCommentaryPlyRef.current !== ply) return;
      const currentSteps = lessonStepsRef.current;
      if (currentSteps.length === 1 && currentSteps[0].id === `watch-comment-${ply}`) {
        lessonUpdateTextRef.current([
          { ...currentSteps[0], text: rewrittenText },
        ]);
      }
    },
    [],
  );

  const handleSaveFinishedMatch = useCallback(
    (saved: SavedGame) => {
      gameHistory.saveGame(saved);
      onGamesChanged();
    },
    [gameHistory, onGamesChanged],
  );

  const match = useMatch({
    initialConfig,
    savedWatchGame,
    analysisDepth: watchAnalysisDepth,
    drawRules: watchDrawRules,
    commentarySettings,
    coachStyle: coachSettings.style,
    showBoardBubble: coachSettings.showBoardBubble,
    isCoachSpeaking: lesson.isSpeaking,
    soundSettings,
    isMuted,
    onWorkerFailure: handleWorkerFailure,
    onLiveCommentary: handleLiveCommentary,
    onUpdateLiveCommentaryText: handleUpdateLiveCommentaryText,
    onSaveFinishedMatch: handleSaveFinishedMatch,
  });

  // Pause background import analysis while a Watch match is actively running
  useEffect(() => {
    sharedImportQueue.setLiveGameInProgress(match.isInProgress);
    return () => {
      sharedImportQueue.setLiveGameInProgress(false);
    };
  }, [match.isInProgress]);

  // Determine whether Coach tab shows the full MatchReport or live/DrawCard view.
  // - If savedWatchGame or non-draw finish -> show MatchReport by default.
  // - If finished as a draw -> show DrawResultCard first until user clicks "View report".
  const showReportView =
    match.matchState === 'finished'
      ? showReportOverride !== null
        ? showReportOverride
        : match.isSavedReviewMode || match.drawReason === null
      : false;

  const updateCoachSettings = useCallback((patch: Partial<CoachSettings>) => {
    setCoachSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCoachSettings(next);
      return next;
    });
  }, []);

  const updateCommentarySettings = useCallback(
    (patch: Partial<WatchCommentarySettings>) => {
      if (patch.mode === 'silent') {
        lessonSkipRef.current();
        setIsInteractiveLesson(false);
      }
      onUpdateWatchCommentarySettings(patch);
    },
    [onUpdateWatchCommentarySettings],
  );

  const toggleCommentaryVoiceMute = useCallback(() => {
    toggleWatchVoice();
  }, [toggleWatchVoice]);

  // Stop speech when pressing Pause or stepping back
  const handleTogglePlayPause = useCallback(() => {
    if (match.matchState === 'running') {
      lesson.skip();
      setIsInteractiveLesson(false);
    }
    match.togglePlayPause();
  }, [lesson, match]);

  const handleStepBack = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    match.stepBack();
  }, [lesson, match]);

  const handleStepForward = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    match.stepForward();
  }, [lesson, match]);

  const handleSelectMove = useCallback(
    (ply: number) => {
      lesson.skip();
      setActiveTourIndex(null);
      setIsInteractiveLesson(false);
      match.goToMove(ply);
    },
    [lesson, match],
  );

  const handleGoToStart = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    match.goToStart();
  }, [lesson, match]);

  const handleGoToLive = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    match.goToLive();
  }, [lesson, match]);

  const handleRestartMatch = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    setShowReportOverride(null);
    match.restartMatch();
  }, [lesson, match]);

  const handleRematchSwapped = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    setShowReportOverride(null);
    match.rematchSwapped();
  }, [lesson, match]);

  const handleEndAndReview = useCallback(() => {
    lesson.skip();
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    setShowReportOverride(true);
    match.endMatchAndReview();
  }, [lesson, match]);

  // "Why this move?" on any move from either bot
  const handleWhyThisMove = useCallback(
    (ply: number) => {
      const move = match.history.find((m) => m.ply === ply);
      const record = match.moveRecordsByPly[ply];
      if (!move || !record) return;

      // Pause match if running so the user can study the lesson calmly
      if (match.matchState === 'running') {
        match.togglePlayPause();
      }
      match.goToMove(ply);
      setActiveTourIndex(null);

      const botShortName =
        move.color === 'w' ? match.whiteShortName : match.blackShortName;
      const steps = buildWhyThisMoveLesson({
        move,
        record,
        botName: botShortName,
        style: coachSettings.style,
        sayNamesMode: commentarySettings.sayNamesMode,
        botRatings: [match.config.whiteRating, match.config.blackRating],
        punishResult: match.punishByPly[ply] ?? null,
        movesAhead: coachSettings.movesAhead,
        lessonLength: coachSettings.lessonLength,
      });

      if (steps.length > 0) {
        setIsInteractiveLesson(true);
        lesson.play(steps, { speak: getVoiceChannelEnabled('watch') });
      }
    },
    [
      coachSettings.lessonLength,
      coachSettings.movesAhead,
      coachSettings.style,
      commentarySettings.sayNamesMode,
      lesson,
      match,
    ],
  );

  const handleReplayCommentary = useCallback(() => {
    const item = match.latestCommentary;
    if (!item) return;
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    lesson.play([item.lessonStep], { speak: getVoiceChannelEnabled('watch') });
  }, [lesson, match.latestCommentary]);

  // Key Moments Tour (5 biggest swings in Match Report)
  const playTourAtIndex = useCallback(
    (index: number) => {
      const moments = match.report?.keyMoments ?? [];
      const target = moments[index];
      if (!target) return;
      match.goToMove(target.ply);
      setActiveTourIndex(index);
      setIsInteractiveLesson(true);
      lesson.play(target.lessonSteps, {
        channel: getReviewVoiceChannel(),
        speak: getVoiceChannelEnabled(getReviewVoiceChannel()),
      });
    },
    [lesson, match],
  );

  const handleStartTour = useCallback(() => {
    playTourAtIndex(0);
  }, [playTourAtIndex]);

  const handleStopTour = useCallback(() => {
    setActiveTourIndex(null);
    setIsInteractiveLesson(false);
    lesson.skip();
  }, [lesson]);

  const handleTourPrev = useCallback(() => {
    if (activeTourIndex === null || activeTourIndex <= 0) return;
    playTourAtIndex(activeTourIndex - 1);
  }, [activeTourIndex, playTourAtIndex]);

  const handleTourNext = useCallback(() => {
    const total = match.report?.keyMoments.length ?? 0;
    if (activeTourIndex === null || activeTourIndex >= total - 1) return;
    playTourAtIndex(activeTourIndex + 1);
  }, [activeTourIndex, match.report?.keyMoments.length, playTourAtIndex]);

  // Measure available board stage cleanly for zero desktop page scroll
  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const computeSize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const evalAllowance = 34;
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
  }, []);

  // Keyboard shortcuts: Space = pause/play, Left/Right = browse, Home/End = jump, Esc = skip lesson
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormInput || showShortcuts || pendingLeave) {
        return;
      }

      if (event.key === 'Escape') {
        if (mobileMoreOpen) {
          event.preventDefault();
          setMobileMoreOpen(false);
          return;
        }
        if (lesson.status === 'playing' || lesson.status === 'paused') {
          event.preventDefault();
          lesson.skip();
          setActiveTourIndex(null);
          setIsInteractiveLesson(false);
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === ' ' && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        if (isInteractiveLesson && (lesson.status === 'playing' || lesson.status === 'paused')) {
          lesson.togglePlayPause();
        } else {
          handleTogglePlayPause();
        }
      } else if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        toggleCommentaryVoiceMute();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleStepBack();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleStepForward();
      } else if (event.key === 'Home') {
        event.preventDefault();
        handleGoToStart();
      } else if (event.key === 'End') {
        event.preventDefault();
        handleGoToLive();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleGoToLive,
    handleGoToStart,
    handleStepBack,
    handleStepForward,
    handleTogglePlayPause,
    isInteractiveLesson,
    lesson,
    mobileMoreOpen,
    pendingLeave,
    showShortcuts,
    toggleCommentaryVoiceMute,
  ]);

  const requestLeave = useCallback(
    (action: PendingWatchLeave) => {
      if (match.isInProgress) {
        setPendingLeave(action);
        return;
      }
      lesson.skip();
      match.destroyAllWorkers();
      if (action.kind === 'home') onGoHome();
      else if (action.kind === 'import') onOpenImport();
      else if (action.kind === 'puzzles') onOpenPuzzles?.(action.theme ?? null);
      else if (action.kind === 'editor') onOpenEditor?.(action.fen ?? null);
      else if (action.kind === 'new-match') onOpenSetup();
      else if (action.kind === 'open-review')
        onOpenInteractiveReview(action.game, {
          autoAnalyze: action.autoAnalyze,
        });
      else if (action.kind === 'open-watch-review') onOpenSavedWatch(action.game);
      else if (action.kind === 'play-from-here') onPlayFromHere(action.fen);
      else if (action.kind === 'play-new') onStartNewPlayGame();
      else if (action.kind === 'practice') onStartNewPlayGame();
    },
    [
      lesson,
      match,
      onGoHome,
      onOpenImport,
      onOpenInteractiveReview,
      onOpenEditor,
      onOpenPuzzles,
      onOpenSavedWatch,
      onOpenSetup,
      onPlayFromHere,
      onStartNewPlayGame,
    ],
  );

  const handleConfirmLeave = () => {
    const action = pendingLeave;
    setPendingLeave(null);
    if (!action) return;
    lesson.skip();
    match.destroyAllWorkers();
    if (action.kind === 'home') onGoHome();
    else if (action.kind === 'import') onOpenImport();
    else if (action.kind === 'puzzles') onOpenPuzzles?.(action.theme ?? null);
    else if (action.kind === 'editor') onOpenEditor?.(action.fen ?? null);
    else if (action.kind === 'new-match') onOpenSetup();
    else if (action.kind === 'open-review')
      onOpenInteractiveReview(action.game, {
        autoAnalyze: action.autoAnalyze,
      });
    else if (action.kind === 'open-watch-review') onOpenSavedWatch(action.game);
    else if (action.kind === 'play-from-here') onPlayFromHere(action.fen);
    else if (action.kind === 'play-new') onStartNewPlayGame();
    else if (action.kind === 'practice') onStartNewPlayGame();
  };

  const buildCurrentWatchSavedGame = useCallback((): SavedGame => {
    if (savedWatchGame) return savedWatchGame;
    const existing = gameHistory.games.find(
      (g) => g.mode === 'watch' && g.finalFen === match.displayedFen,
    );
    if (existing) return existing;

    const allRecords = Object.values(match.moveRecordsByPly).sort(
      (a, b) => a.ply - b.ply,
    );
    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    for (const rec of allRecords) {
      if (rec.class === 'blunder') blunders += 1;
      else if (rec.class === 'mistake') mistakes += 1;
      else if (rec.class === 'inaccuracy') inaccuracies += 1;
    }

    const result: SavedGameResult =
      match.gameStatus.winner === 'w'
        ? 'win'
        : match.gameStatus.winner === 'b'
          ? 'loss'
          : 'draw';

    return {
      id: createSavedGameId(),
      dateIso: new Date().toISOString(),
      title: `${match.whiteShortName} vs ${match.blackShortName}`,
      pgn: match.annotatedPgn,
      finalFen: match.displayedFen,
      playerColor: 'w',
      skillLevel: 20,
      mode: 'watch',
      result,
      outcome: match.gameStatus.outcome,
      resultMessage: match.gameStatus.message,
      moveCount: Math.ceil(match.totalPlies / 2),
      opening: match.openingName,
      accuracy: match.report?.white.accuracy ?? null,
      blunders,
      mistakes,
      inaccuracies,
      takeBacks: 0,
      moveRecords: allRecords,
      drawReason: match.drawReason,
      watchMeta: {
        whiteName: match.whiteShortName,
        blackName: match.blackShortName,
        whiteRating: match.config.whiteRating,
        blackRating: match.config.blackRating,
        whiteBotName: match.whiteBotName,
        blackBotName: match.blackBotName,
        winner: match.gameStatus.winner,
        initialFen: match.history[0]?.fenBefore ?? '',
        config: match.config,
        report: match.report ?? undefined,
      },
    };
  }, [gameHistory.games, match, savedWatchGame]);

  const topSide = match.boardOrientation === 'white' ? 'b' : 'w';
  const bottomSide = match.boardOrientation === 'white' ? 'w' : 'b';

  const getCapturedForSide = (side: 'w' | 'b') =>
    side === 'w' ? match.capturedPieces.byWhite : match.capturedPieces.byBlack;

  const getAdvantageForSide = (side: 'w' | 'b') =>
    side === 'w'
      ? Math.max(0, match.capturedPieces.materialAdvantage)
      : Math.max(0, -match.capturedPieces.materialAdvantage);

  const getBotShortName = (side: 'w' | 'b') =>
    side === 'w' ? match.whiteShortName : match.blackShortName;

  const getBotRatingLabel = (side: 'w' | 'b') =>
    formatApproxRating(
      side === 'w' ? match.config.whiteRating : match.config.blackRating,
    );

  const statusTone: 'default' | 'check' | 'gameover' | 'checkmate' = match
    .gameStatus.isGameOver
    ? match.gameStatus.outcome === 'checkmate' ||
      match.gameStatus.outcome === 'resigned'
      ? 'checkmate'
      : 'gameover'
    : match.gameStatus.isCheck
      ? 'check'
      : 'default';

  const thinkingLabel =
    match.thinkingSide === 'w'
      ? 'White thinking'
      : match.thinkingSide === 'b'
        ? 'Black thinking'
        : null;

  const boardFenToShow = lesson.currentStep?.previewFen ?? match.displayedFen;
  const showLessonControlsBar =
    isInteractiveLesson &&
    lesson.status !== 'idle' &&
    lesson.steps.length > 0;

  const sideTabs = useMemo<SideTabDefinition[]>(
    () => [
      {
        id: 'coach',
        label: showReportView ? 'Report' : 'Coach',
        icon: showReportView ? 'barChart' : 'coach',
        render: () => (
          <WatchCoachTab
            whiteBotName={match.whiteBotName}
            whiteRating={match.config.whiteRating}
            blackBotName={match.blackBotName}
            blackRating={match.config.blackRating}
            openingName={match.openingName}
            matchState={match.matchState}
            statusMessage={match.gameStatus.message}
            drawReason={match.drawReason}
            showReportView={showReportView}
            onToggleReportView={(show) => setShowReportOverride(show)}
            recordsByPly={match.moveRecordsByPly}
            evaluationWhite={match.evaluation}
            liveEvaluationWhite={match.liveEvaluation}
            goingNowhereStatus={match.goingNowhereStatus}
            commentarySettings={commentarySettings}
            onUpdateCommentarySettings={updateCommentarySettings}
            latestCommentary={match.latestCommentary}
            onReplayCommentary={handleReplayCommentary}
            activeMove={match.activeMove}
            activeRecord={match.activeRecord}
            isActiveAnalyzing={match.isActiveAnalyzing}
            isLive={match.isLive}
            displayedFen={match.displayedFen}
            report={match.report}
            isFinishingAnalysis={match.isFinishingAnalysis}
            analyzedCount={match.analyzedCount}
            totalPlies={match.totalPlies}
            annotatedPgn={match.annotatedPgn}
            activeTourIndex={activeTourIndex}
            isTourActive={activeTourIndex !== null}
            onJumpToPly={handleSelectMove}
            onWhyThisMove={handleWhyThisMove}
            onStartTour={handleStartTour}
            onStopTour={handleStopTour}
            onTourPrev={handleTourPrev}
            onTourNext={handleTourNext}
            onEndAndReview={handleEndAndReview}
            onRematch={handleRestartMatch}
            onSwapColors={handleRematchSwapped}
            onNewSetup={() => requestLeave({ kind: 'new-match' })}
            onGoHome={() => requestLeave({ kind: 'home' })}
            onPlayFromHere={(fen) =>
              requestLeave({ kind: 'play-from-here', fen })
            }
            onReviewGame={() =>
              requestLeave({
                kind: 'open-review',
                game: buildCurrentWatchSavedGame(),
              })
            }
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
              activeReviewGameId={savedWatchGame?.id ?? null}
              trimmedNotice={gameHistory.trimmedNotice}
              quotaError={gameHistory.quotaError}
              storageUsage={gameHistory.storageUsage}
              onDismissNotices={gameHistory.dismissNotices}
              onOpenReview={(saved) =>
                requestLeave({ kind: 'open-review', game: saved })
              }
              onAnalyzeGame={(saved) =>
                requestLeave({
                  kind: 'open-review',
                  game: saved,
                  autoAnalyze: true,
                })
              }
              onReanalyzeGame={onReanalyzeGame}
              onOpenImport={() => requestLeave({ kind: 'import' })}
              onEditPosition={
                onOpenEditor
                  ? (fen) => requestLeave({ kind: 'editor', fen })
                  : undefined
              }
              onRenameGame={gameHistory.renameGame}
              onDeleteGame={gameHistory.deleteGame}
              onDeleteAllGames={gameHistory.deleteAllGames}
              onStartNewGame={() => requestLeave({ kind: 'play-new' })}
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
              geminiEnabled={gemini.status.isActive}
              geminiModel={gemini.status.config.model}
              onStartPractice={(positions) =>
                requestLeave({ kind: 'practice', positions })
              }
              onStartNewGame={() => requestLeave({ kind: 'play-new' })}
              onPracticeTheme={
                onOpenPuzzles
                  ? (themeId) => requestLeave({ kind: 'puzzles', theme: themeId })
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
              settings={coachSettings}
              speechSupported={lesson.speechSupported}
              voices={lesson.voices}
              measuredWpm={lesson.measuredWpm}
              isTestingSpeed={lesson.isTestingSpeed}
              skillLevel={20}
              engineDisabled
              hideOpponentStrength
              onSkillChange={() => {}}
              theme={theme}
              boardTheme={boardTheme}
              onThemeChange={(nextTheme) =>
                onUpdateAppearance({ theme: nextTheme })
              }
              onBoardThemeChange={(nextBoardTheme) =>
                onUpdateAppearance({ boardTheme: nextBoardTheme })
              }
              isMasterMuted={isMuted}
              onToggleMasterMute={() => setIsMuted((prev) => !prev)}
              soundSettings={soundSettings}
              onUpdateSoundSettings={updateSoundSettings}
              onToggleRankSound={toggleRankSound}
              showDebug={showDebug}
              onToggleDebug={() => setShowDebug((prev) => !prev)}
              onUpdate={updateCoachSettings}
              onTestVoice={lesson.testVoice}
              gemini={gemini}
              games={gameHistory.games}
              storageUsage={gameHistory.storageUsage}
              offlineReady={gameHistory.offlineReady}
              watchAnalysisDepth={watchAnalysisDepth}
              onWatchAnalysisDepthChange={onWatchAnalysisDepthChange}
              watchDrawRules={watchDrawRules}
              onWatchDrawRulesChange={onWatchDrawRulesChange}
              watchCommentarySettings={commentarySettings}
              onUpdateWatchCommentarySettings={updateCommentarySettings}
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
    [
      activeTourIndex,
      boardTheme,
      buildCurrentWatchSavedGame,
      coachSettings,
      commentarySettings,
      gameHistory,
      gemini,
      handleEndAndReview,
      handleRematchSwapped,
      handleReplayCommentary,
      handleRestartMatch,
      handleSelectMove,
      handleStartTour,
      handleStopTour,
      handleTourNext,
      handleTourPrev,
      handleWhyThisMove,
      isMuted,
      lesson.isTestingSpeed,
      lesson.measuredWpm,
      lesson.speechSupported,
      lesson.testVoice,
      lesson.voices,
      match.activeMove,
      match.activeRecord,
      match.analyzedCount,
      match.annotatedPgn,
      match.blackBotName,
      match.config.blackRating,
      match.config.whiteRating,
      match.displayedFen,
      match.drawReason,
      match.evaluation,
      match.gameStatus.message,
      match.goingNowhereStatus,
      match.isActiveAnalyzing,
      match.isFinishingAnalysis,
      match.isLive,
      match.latestCommentary,
      match.liveEvaluation,
      match.matchState,
      match.moveRecordsByPly,
      match.openingName,
      match.report,
      match.totalPlies,
      match.whiteBotName,
      onGamesChanged,
      onOpenEditor,
      onOpenPuzzles,
      onReanalyzeGame,
      onShowWelcome,
      onUpdateAppearance,
      onWatchAnalysisDepthChange,
      onWatchDrawRulesChange,
      requestLeave,
      savedWatchGame?.id,
      showDebug,
      showReportView,
      soundSettings,
      theme,
      toggleRankSound,
      updateCoachSettings,
      updateCommentarySettings,
      updateSoundSettings,
      watchAnalysisDepth,
      watchDrawRules,
    ],
  );

  const railWidthPx = boardSizePx + 34;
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

  const noopDrag = useCallback(() => false, []);
  const noopDrop = useCallback(() => false, []);
  const noopVoid = useCallback(() => {}, []);

  return (
    <div className="app-shell" data-mobile-tab={mobileTab}>
      <ScreenHeader
        onGoHome={() => requestLeave({ kind: 'home' })}
        statusMessage={
          match.matchState === 'paused'
            ? `Paused · ${match.gameStatus.message}`
            : match.gameStatus.message
        }
        statusTone={statusTone}
        turn={match.turn}
        isGameOver={match.gameStatus.isGameOver}
        engineLoading={match.engineLoading}
        thinkingLabel={thinkingLabel}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
        onOpenPuzzles={
          onOpenPuzzles ? () => requestLeave({ kind: 'puzzles' }) : undefined
        }
        onOpenEditor={
          onOpenEditor ? () => requestLeave({ kind: 'editor' }) : undefined
        }
      />

      <main className="workspace">
        <section className="board-column" aria-label="Engine match chessboard">
          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={topSide}
              displayName={getBotShortName(topSide)}
              roleLabel={getBotRatingLabel(topSide)}
              capturedPieces={getCapturedForSide(topSide)}
              materialAdvantage={getAdvantageForSide(topSide)}
              isActiveTurn={!match.gameStatus.isGameOver && match.turn === topSide}
              isThinking={match.thinkingSide === topSide}
            />
          </div>

          <div ref={boardStageRef} className="board-stage">
            <div className="board-row board-row--with-eval">
              <EvalBar
                evaluation={match.evaluation}
                checkmateWinner={match.displayedCheckmateWinner}
                boardOrientation={match.boardOrientation}
                playerColor="w"
                evalBarStyle="white-black"
                heightPx={boardSizePx}
              />

              <Board
                fen={boardFenToShow}
                boardOrientation={match.boardOrientation}
                boardSizePx={boardSizePx}
                isInteractive={false}
                lastMove={lesson.currentStep?.previewFen ? null : match.lastMove}
                checkedKingSquare={
                  lesson.currentStep?.previewFen ? null : match.checkedKingSquare
                }
                selectedSquare={null}
                legalTargets={[]}
                badgeSquare={
                  lesson.currentStep ? null : match.boardBadgeSquare
                }
                badgeClass={
                  lesson.currentStep
                    ? null
                    : (match.boardBadgeRecord?.class ?? null)
                }
                arrows={[]}
                hintFromSquare={null}
                lessonStep={lesson.currentStep}
                lessonStepIndex={lesson.stepIndex}
                lessonTotalSteps={lesson.steps.length}
                isLessonSpeaking={lesson.isSpeaking}
                showLessonBubble={coachSettings.showBoardBubble}
                canDragPiece={noopDrag}
                onPieceDrop={noopDrop}
                onPieceDragStart={noopVoid}
                onSquareClick={noopVoid}
              />
            </div>
          </div>

          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={bottomSide}
              displayName={getBotShortName(bottomSide)}
              roleLabel={getBotRatingLabel(bottomSide)}
              capturedPieces={getCapturedForSide(bottomSide)}
              materialAdvantage={getAdvantageForSide(bottomSide)}
              isActiveTurn={
                !match.gameStatus.isGameOver && match.turn === bottomSide
              }
              isThinking={match.thinkingSide === bottomSide}
            />
          </div>

          {showLessonControlsBar && (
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
                onSkip={() => {
                  lesson.skip();
                  setActiveTourIndex(null);
                  setIsInteractiveLesson(false);
                }}
                onSelectStep={lesson.goToStep}
              />
            </div>
          )}

          <div className="board-rail" style={railStyle}>
            <div
              className="watch-controls-bar"
              role="toolbar"
              aria-label="Match playback controls"
            >
              <div className="watch-controls-group">
                <button
                  id="watch-play-pause-btn"
                  type="button"
                  className="btn btn--accent btn--sm"
                  disabled={match.engineLoading || match.matchState === 'finished'}
                  onClick={handleTogglePlayPause}
                  title="Play or pause match (Space)"
                >
                  <Icon
                    name={match.matchState === 'running' ? 'pause' : 'play'}
                    size={13}
                  />
                  <span>{match.matchState === 'running' ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  id="watch-step-btn"
                  type="button"
                  className="btn btn--sm"
                  disabled={
                    match.engineLoading ||
                    match.matchState !== 'paused' ||
                    match.isStepping
                  }
                  onClick={match.stepOnce}
                  title="Play one move while paused"
                >
                  <Icon name="stepForward" size={13} />
                  <span>Step</span>
                </button>

                <button
                  id="watch-step-back-btn"
                  type="button"
                  className="icon-ctrl-btn"
                  disabled={match.viewIndex <= 0}
                  aria-label="Step back"
                  title="Step back (Left arrow)"
                  onClick={handleStepBack}
                >
                  <Icon name="chevronLeft" size={14} />
                </button>

                <button
                  id="watch-step-forward-btn"
                  type="button"
                  className="icon-ctrl-btn"
                  disabled={match.isLive}
                  aria-label="Step forward"
                  title="Step forward (Right arrow)"
                  onClick={handleStepForward}
                >
                  <Icon name="chevronRight" size={14} />
                </button>
              </div>

              <div
                className="watch-speed-pills"
                role="group"
                aria-label="Playback speed"
              >
                {SPEED_OPTIONS.map((mult) => (
                  <button
                    key={mult}
                    id={`watch-speed-${String(mult).replace('.', '_')}`}
                    type="button"
                    className={`watch-speed-btn ${
                      match.speedMultiplier === mult
                        ? 'watch-speed-btn--active'
                        : ''
                    }`}
                    aria-pressed={match.speedMultiplier === mult}
                    onClick={() => match.setSpeedMultiplier(mult)}
                  >
                    {mult}x
                  </button>
                ))}
              </div>

              <div className="watch-controls-group">
                {match.matchState !== 'finished' ? (
                  <button
                    id="watch-stop-btn"
                    type="button"
                    className="btn btn--sm btn--danger"
                    disabled={match.engineLoading}
                    onClick={() => {
                      lesson.skip();
                      setIsInteractiveLesson(false);
                      match.stopMatch();
                    }}
                    title="Stop match"
                  >
                    <Icon name="stop" size={13} />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    id="watch-toolbar-restart-btn"
                    type="button"
                    className="btn btn--sm"
                    onClick={handleRestartMatch}
                    title="Restart match with same settings"
                  >
                    <Icon name="replay" size={13} />
                    <span>Restart</span>
                  </button>
                )}

                <button
                  id="watch-commentary-voice-btn"
                  type="button"
                  className={`btn btn--sm watch-voice-toggle ${
                    !watchVoiceEnabled ? 'watch-voice-toggle--muted' : ''
                  }`}
                  aria-pressed={!watchVoiceEnabled}
                  aria-label={
                    watchVoiceEnabled
                      ? 'Mute commentary voice (Watch)'
                      : 'Unmute commentary voice (Watch)'
                  }
                  title={
                    watchVoiceEnabled
                      ? 'Mute commentary voice (M)'
                      : 'Unmute commentary voice (M)'
                  }
                  onClick={toggleCommentaryVoiceMute}
                >
                  <Icon
                    name={watchVoiceEnabled ? 'mic' : 'micOff'}
                    size={13}
                  />
                  <span>{watchVoiceEnabled ? 'Voice' : 'Muted'}</span>
                </button>

                <select
                  id="watch-controls-commentary-select"
                  className="watch-controls-select"
                  aria-label="Commentary mode"
                  title="Commentary mode"
                  value={commentarySettings.mode}
                  onChange={(e) =>
                    updateCommentarySettings({
                      mode: e.target.value as CommentaryMode,
                    })
                  }
                >
                  <option value="every-move">Every move</option>
                  <option value="key-moments">Key moments</option>
                  <option value="silent">Silent</option>
                </select>

                <button
                  type="button"
                  className="icon-ctrl-btn"
                  aria-label="Flip board"
                  title="Flip board"
                  onClick={match.flipBoard}
                >
                  <Icon name="flip" size={14} />
                </button>

                <button
                  id="watch-sfx-mute-btn"
                  type="button"
                  className={`icon-ctrl-btn ${
                    isMuted ? 'icon-ctrl-btn--muted' : ''
                  }`}
                  aria-pressed={isMuted}
                  aria-label={
                    isMuted ? 'Unmute sound effects' : 'Mute sound effects'
                  }
                  title={
                    isMuted ? 'Unmute sound effects' : 'Mute sound effects'
                  }
                  onClick={() => setIsMuted((prev) => !prev)}
                >
                  <Icon name={isMuted ? 'volumeOff' : 'volumeOn'} size={14} />
                </button>

                <button
                  id="watch-new-match-btn"
                  type="button"
                  className="btn btn--sm"
                  onClick={() => requestLeave({ kind: 'new-match' })}
                >
                  <span>New match</span>
                </button>

                <button
                  id="watch-controls-home-btn"
                  type="button"
                  className="icon-ctrl-btn"
                  aria-label="Home"
                  title="Home"
                  onClick={() => requestLeave({ kind: 'home' })}
                >
                  <Icon name="home" size={14} />
                </button>
              </div>
            </div>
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
              movePairs={match.movePairs}
              moveRecordsByPly={match.moveRecordsByPly}
              viewIndex={match.viewIndex}
              isLive={match.isLive}
              onSelectMove={handleSelectMove}
              onBackToLive={handleGoToLive}
              onWhyMove={handleWhyThisMove}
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
          <Icon name={showReportView ? 'barChart' : 'coach'} size={16} />
          <span>{showReportView ? 'Report' : 'Coach'}</span>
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

      {pendingLeave && (
        <ConfirmDialog
          title="Leave this game?"
          message="The engine match is still in progress. Leaving now will stop both bots and end the match."
          confirmLabel="Yes, leave"
          cancelLabel="No, stay"
          onConfirm={handleConfirmLeave}
          onCancel={() => setPendingLeave(null)}
        />
      )}
    </div>
  );
}
