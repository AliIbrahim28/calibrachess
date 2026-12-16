import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import type { MoveClass } from '../analysis/types';
import type { LessonArrow, LessonStep } from '../coach/lessons';
import { PIECE_NAMES } from '../coach/patterns';
import { loadCoachSettings } from '../coach/types';
import type { LinePreviewState } from '../coach/useCoach';
import { Board } from '../components/Board';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon } from '../components/Icons';
import { PromotionDialog } from '../components/PromotionDialog';
import { PuzzleHints } from '../components/PuzzleHints';
import { PuzzleResultCard } from '../components/PuzzleResultCard';
import { PuzzleSettingsSection } from '../components/PuzzleSettingsSection';
import { RushTimer } from '../components/RushTimer';
import { SidePanel, type SideTabDefinition } from '../components/SidePanel';
import { Engine } from '../engine/Engine';
import {
  toWhitePerspective,
  type AnalysisLine,
  type AnalyzeOptions,
} from '../engine/types';
import type {
  BoardOrientation,
  LastMove,
  LegalTarget,
  PendingPromotion,
  PromotionPiece,
} from '../game/types';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import { useSoundSettings } from '../hooks/useSoundSettings';
import {
  checkPuzzleMove,
  doesPuzzleSolutionEndInMate,
  uciToSanInFen,
} from '../puzzles/checker';
import {
  getLocalDateKey,
  selectDailyPuzzleFromList,
  selectDailyPuzzleLevel,
} from '../puzzles/daily';
import {
  buildPuzzleLearningExplanation,
  computeWrongMoveRefutation,
  rewritePuzzleExplanationWithGemini,
  type PuzzleLearningExplanation,
} from '../puzzles/explain';
import { loadPuzzleIndex, loadPuzzleLevel } from '../puzzles/loader';
import {
  getLevelsNeededForSelection,
  pickNextPuzzle,
} from '../puzzles/picker';
import {
  loadPuzzleProgress,
  loadPuzzleSettings,
  recordPuzzleResult,
  recordRushBestScore,
  recordStreakBestScore,
  savePuzzleProgress,
  savePuzzleSettings,
  type PuzzleProgress,
} from '../puzzles/progress';
import { getDueFailedPuzzles } from '../puzzles/queue';
import { getPrimaryTacticalTheme, getThemeInfo } from '../puzzles/themes';
import {
  getPuzzleLevelLabel,
  type PuzzleIndexJson,
  type PuzzleLevelId,
  type PuzzleRecord,
  type PuzzleSessionConfig,
  type PuzzleSettings,
  type PuzzleSolveOutcome,
} from '../puzzles/types';
import { playSound, RANK_SOUND_DELAY_MS } from '../utils/sounds';
import { cleanCommentary } from '../voice/cleanCommentary';
import { sharedSpeaker } from '../voice/speech';
import { useVoiceChannels } from '../voice/voiceStore';

interface PuzzleScreenProps {
  config: PuzzleSessionConfig;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onBackToPuzzleHome: () => void;
  onStartNewConfig: (next: PuzzleSessionConfig) => void;
  onEditPosition?: (fen: string) => void;
}

type PuzzlePhase =
  | 'loading'
  | 'error'
  | 'empty'
  | 'setup-move'
  | 'solving'
  | 'checking'
  | 'opponent-reply'
  | 'finished'
  | 'run-ended';

interface FinishedSummary {
  outcome: PuzzleSolveOutcome;
  timeMs: number;
  attempts: number;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  ratingCounted: boolean;
}

interface FirstWrongCapture {
  fenBefore: string;
  wrongUci: string;
  wrongSan: string;
}

interface AnalyzeBestMoveInfo {
  san: string;
  from: Square;
  to: Square;
  evalText: string;
  pieceType: PieceSymbol;
  pieceColor: Color;
}

const SOUND_MUTED_KEY = 'chess-coach-sound-muted-v1';

function loadMasterSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(SOUND_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveMasterSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_MUTED_KEY, String(muted));
  } catch {
    // Ignore storage errors
  }
}

function formatEvalScore(evaluation: {
  cp: number | null;
  mate: number | null;
}): string {
  if (evaluation.mate !== null) {
    if (evaluation.mate === 0) return '#';
    return `${evaluation.mate > 0 ? '+' : '-'}M${Math.abs(evaluation.mate)}`;
  }
  const pawns = (evaluation.cp ?? 0) / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function getCheckedKingSquare(chess: Chess): Square | null {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (piece && piece.type === 'k' && piece.color === turn) {
        return piece.square;
      }
    }
  }
  return null;
}

function getLegalTargetsForSquare(chess: Chess, square: Square): LegalTarget[] {
  try {
    const moves = chess.moves({ square, verbose: true });
    const seen = new Set<string>();
    const targets: LegalTarget[] = [];
    for (const m of moves) {
      if (seen.has(m.to)) continue;
      seen.add(m.to);
      targets.push({
        square: m.to,
        isCapture: Boolean(m.captured) || m.flags.includes('e'),
      });
    }
    return targets;
  } catch {
    return [];
  }
}

function isPromotionMove(chess: Chess, from: Square, to: Square): boolean {
  const piece = chess.get(from);
  if (!piece || piece.type !== 'p') return false;
  const rank = to[1];
  return (piece.color === 'w' && rank === '8') || (piece.color === 'b' && rank === '1');
}

function buildGhostForUci(
  fen: string,
  uci: string,
): LessonArrow['ghostPiece'] | undefined {
  if (uci.length < 4) return undefined;
  try {
    const chess = new Chess(fen);
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const piece = chess.get(from);
    if (!piece) return undefined;
    const promo = uci.length >= 5 ? (uci[4] as PieceSymbol) : null;
    return {
      type: promo ?? piece.type,
      color: piece.color,
      square: to,
    };
  } catch {
    return undefined;
  }
}

export default function PuzzleScreen({
  config,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onBackToPuzzleHome,
  onStartNewConfig,
  onEditPosition,
}: PuzzleScreenProps) {
  const { soundSettings } = useSoundSettings();
  const [soundMuted, setSoundMuted] = useState<boolean>(() =>
    loadMasterSoundMuted(),
  );
  const { puzzleVoiceEnabled, togglePuzzleVoice } = useVoiceChannels();
  const [puzzleSettings, setPuzzleSettings] = useState<PuzzleSettings>(() =>
    loadPuzzleSettings(),
  );
  const [progress, setProgress] = useState<PuzzleProgress>(() =>
    loadPuzzleProgress(),
  );
  const coachSettings = useMemo(() => loadCoachSettings(), []);

  // Puzzle loading & queue state
  const [indexData, setIndexData] = useState<PuzzleIndexJson | null>(null);
  const [phase, setPhase] = useState<PuzzlePhase>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reshuffleNotice, setReshuffleNotice] = useState<string | null>(null);
  const [currentPuzzle, setCurrentPuzzle] = useState<PuzzleRecord | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Board & solving state
  const [fen, setFen] = useState<string>(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  );
  const [solverColor, setSolverColor] = useState<Color>('w');
  const [boardOrientation, setBoardOrientation] =
    useState<BoardOrientation>('white');
  const [lastMove, setLastMove] = useState<LastMove | null>(null);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);
  const [badgeSquare, setBadgeSquare] = useState<Square | null>(null);
  const [badgeClass, setBadgeClass] = useState<MoveClass | null>(null);
  const [setupArrow, setSetupArrow] = useState<LessonArrow | null>(null);

  // Solution progress within current puzzle
  const [plyIndex, setPlyIndex] = useState(1);
  const [altBranchActive, setAltBranchActive] = useState(false);
  const [altPliesRemaining, setAltPliesRemaining] = useState(0);
  const [wrongAttempts, setWrongAttempts] = useState(0);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [hintText, setHintText] = useState<string | null>(null);
  const [hintFromSquare, setHintFromSquare] = useState<Square | null>(null);
  const [hintArrow, setHintArrow] = useState<LessonArrow | null>(null);
  const [themesRevealed, setThemesRevealed] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'neutral' | 'good' | 'wrong' | 'info';
    text: string;
  }>({ tone: 'neutral', text: 'Watch the opponent’s move…' });

  // Post-puzzle explanation, line preview, board animation & analyze mode
  const [finishedSummary, setFinishedSummary] =
    useState<FinishedSummary | null>(null);
  const [explanation, setExplanation] =
    useState<PuzzleLearningExplanation | null>(null);
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);
  const [isPlayingLineOnBoard, setIsPlayingLineOnBoard] = useState(false);
  const [solutionPlaybackStep, setSolutionPlaybackStep] =
    useState<LessonStep | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeFenState, setAnalyzeFenState] = useState<string | null>(null);
  const [analyzeBestLoading, setAnalyzeBestLoading] = useState(false);
  const [analyzeBestInfo, setAnalyzeBestInfo] =
    useState<AnalyzeBestMoveInfo | null>(null);

  // Session / Mode tracking (Practice set, Streak, Timed Rush, Mistakes)
  const [sessionSolvedCount, setSessionSolvedCount] = useState(0);
  const [sessionAttemptedCount, setSessionAttemptedCount] = useState(0);
  const [sessionRatingDelta, setSessionRatingDelta] = useState(0);
  const [streakRunCount, setStreakRunCount] = useState(0);
  const [streakEndedOnMiss, setStreakEndedOnMiss] = useState(false);
  const [rushRemainingSec, setRushRemainingSec] = useState(
    config.rushMinutes * 60,
  );
  const [rushPaused, setRushPaused] = useState(false);
  const [rushScore, setRushScore] = useState(0);
  const [rushPenaltyNonce, setRushPenaltyNonce] = useState(0);
  const [mistakesQueueIds, setMistakesQueueIds] = useState<string[]>([]);
  const [mistakesCursor, setMistakesCursor] = useState(0);

  // UI tabs & leave confirmation
  const [activeSideTab, setActiveSideTab] = useState<string>('coach');
  const [mobilePane, setMobilePane] = useState<'board' | 'coach' | 'settings'>(
    'board',
  );
  const [leaveConfirmTarget, setLeaveConfirmTarget] = useState<
    'home' | 'puzzles' | null
  >(null);

  // Refs for timers, lazy engine, abort controllers, and session-seen IDs
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState<number>(480);
  const timersRef = useRef<number[]>([]);
  const engineRef = useRef<Engine | null>(null);
  const engineReadyRef = useRef<Promise<Engine | null> | null>(null);
  const puzzleStartMsRef = useRef<number>(0);
  const firstWrongRef = useRef<FirstWrongCapture | null>(null);
  const sessionSeenIdsRef = useRef<string[]>([]);
  const progressRef = useRef<PuzzleProgress>(progress);
  const geminiAbortRef = useRef<AbortController | null>(null);
  const puzzleInstanceIdRef = useRef(0);
  const rushEndHandledRef = useRef(false);
  const rushRemainingRef = useRef(config.rushMinutes * 60);
  const rushScoreRef = useRef(0);
  const lastRushTickRef = useRef<number>(0);
  const activeRunRef = useRef(false);

  // Keep refs in sync without mutating during render
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  useEffect(() => {
    rushScoreRef.current = rushScore;
  }, [rushScore]);

  useEffect(() => {
    activeRunRef.current =
      phase !== 'run-ended' &&
      ((config.mode === 'rush' && rushRemainingSec > 0) ||
        (config.mode === 'streak' && streakRunCount > 0 && !streakEndedOnMiss));
  }, [config.mode, phase, rushRemainingSec, streakEndedOnMiss, streakRunCount]);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, delayMs);
    timersRef.current.push(id);
    return id;
  }, []);

  // Lazy analysis engine: only created when actually needed (alt move check, refutation, or Analyze mode)
  const getLazyEngine = useCallback(async (): Promise<Engine | null> => {
    if (engineRef.current) return engineRef.current;
    if (engineReadyRef.current) return engineReadyRef.current;

    const promise = (async () => {
      try {
        const eng = new Engine();
        await eng.init();
        engineRef.current = eng;
        return eng;
      } catch {
        engineReadyRef.current = null;
        return null;
      }
    })();

    engineReadyRef.current = promise;
    return promise;
  }, []);

  const analyzeFenLazy = useCallback(
    async (
      targetFen: string,
      options?: AnalyzeOptions,
    ): Promise<AnalysisLine[] | null> => {
      const depth = options?.depth ?? 12;
      const multiPV = options?.multiPV ?? 1;
      const cached = getCachedFenAnalysis(targetFen, depth, multiPV);
      if (cached) return cached;

      const eng = await getLazyEngine();
      if (!eng) return null;
      try {
        const lines = await eng.analyze(targetFen, { depth, multiPV });
        if (lines && lines.length > 0) {
          setCachedFenAnalysis(targetFen, depth, multiPV, lines);
        }
        return lines;
      } catch {
        return null;
      }
    },
    [getLazyEngine],
  );

  // Keep board square and fitting inside 100dvh without page scroll
  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const computeSize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const availW = Math.max(200, stage.clientWidth);

      if (vw < 600) {
        const maxBoardH = Math.max(220, Math.floor(vh * 0.44));
        setBoardSizePx(Math.floor(Math.min(availW, maxBoardH)));
      } else if (vw < 900) {
        const maxBoardH = Math.max(240, Math.floor(vh * 0.48));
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

  // Cleanup engine, speech, abort controllers, and timers on unmount
  useEffect(() => {
    return () => {
      clearAllTimers();
      geminiAbortRef.current?.abort();
      sharedSpeaker.stop('puzzle');
      if (engineRef.current) {
        engineRef.current.destroy();
        engineRef.current = null;
      }
      engineReadyRef.current = null;
    };
  }, [clearAllTimers]);

  const handleToggleMasterSound = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      saveMasterSoundMuted(next);
      return next;
    });
  }, []);

  const handleUpdatePuzzleSettings = useCallback(
    (patch: Partial<PuzzleSettings>) => {
      setPuzzleSettings((prev) => {
        const next: PuzzleSettings = { ...prev, ...patch };
        savePuzzleSettings(next);
        return next;
      });
    },
    [],
  );

  // Play a board move sound cleanly
  const playMoveCue = useCallback(
    (isCapture: boolean) => {
      playSound(isCapture ? 'capture' : 'move', soundSettings, soundMuted);
    },
    [soundMuted, soundSettings],
  );

  // Start presenting a specific puzzle record
  const presentPuzzle = useCallback(
    (puzzle: PuzzleRecord) => {
      clearAllTimers();
      geminiAbortRef.current?.abort();
      sharedSpeaker.stop('puzzle');
      puzzleInstanceIdRef.current += 1;
      const instanceId = puzzleInstanceIdRef.current;

      setCurrentPuzzle(puzzle);
      setFinishedSummary(null);
      setExplanation(null);
      setLinePreview(null);
      setIsPlayingLineOnBoard(false);
      setSolutionPlaybackStep(null);
      setIsAnalyzing(false);
      setAnalyzeFenState(null);
      setAnalyzeBestInfo(null);
      setAnalyzeBestLoading(false);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setBadgeSquare(null);
      setBadgeClass(null);
      setLastMove(null);
      setSetupArrow(null);
      setPlyIndex(1);
      setAltBranchActive(false);
      setAltPliesRemaining(0);
      setWrongAttempts(0);
      setHintsUsed(0);
      setHintLevel(0);
      setHintText(null);
      setHintFromSquare(null);
      setHintArrow(null);
      setThemesRevealed(puzzleSettings.showThemeWhileSolving);
      firstWrongRef.current = null;

      // Determine solver color (turn AFTER opponent's setup move puzzle.moves[0])
      let nextSolver: Color = 'w';
      let afterSetupFen = puzzle.fen;
      let setupFrom: Square | null = null;
      let setupTo: Square | null = null;
      let setupSan = '';
      let setupCapture = false;

      try {
        const chess = new Chess(puzzle.fen);
        const firstUci = puzzle.moves[0];
        if (firstUci && firstUci.length >= 4) {
          const mv = chess.move({
            from: firstUci.slice(0, 2) as Square,
            to: firstUci.slice(2, 4) as Square,
            promotion:
              firstUci.length >= 5
                ? (firstUci[4] as PieceSymbol)
                : undefined,
          });
          if (mv) {
            afterSetupFen = chess.fen();
            nextSolver = chess.turn();
            setupFrom = mv.from;
            setupTo = mv.to;
            setupSan = mv.san;
            setupCapture = Boolean(mv.captured) || mv.flags.includes('e');
          }
        }
      } catch {
        // Fallback to raw FEN
      }

      setFen(puzzle.fen);
      setSolverColor(nextSolver);
      setBoardOrientation(nextSolver === 'w' ? 'white' : 'black');
      setPhase('setup-move');
      setFeedbackBanner({
        tone: 'neutral',
        text: 'Watch the opponent’s move…',
      });

      // Wait ~500 ms then animate the opponent's setup move
      scheduleTimer(() => {
        if (puzzleInstanceIdRef.current !== instanceId) return;
        setFen(afterSetupFen);
        if (setupFrom && setupTo) {
          setLastMove({ from: setupFrom, to: setupTo });
          setSetupArrow({
            from: setupFrom,
            to: setupTo,
            color: 'blue',
            owner: 'played',
            style: 'played',
            label: setupSan ? `Opponent played ${setupSan}` : undefined,
            ariaLabel: setupSan
              ? `Played in the game: opponent played ${setupSan}`
              : 'Opponent setup move',
          });
          playMoveCue(setupCapture);
        }
        puzzleStartMsRef.current = Date.now();
        setPhase('solving');
        setFeedbackBanner({
          tone: 'neutral',
          text: `${nextSolver === 'w' ? 'White' : 'Black'} to move. Find the best tactic.`,
        });
      }, 500);
    },
    [
      clearAllTimers,
      playMoveCue,
      puzzleSettings.showThemeWhileSolving,
      scheduleTimer,
    ],
  );

  // Load next puzzle according to session config
  const loadNextPuzzle = useCallback(
    async (
      idxObj: PuzzleIndexJson,
      overrideProgress?: PuzzleProgress,
      nextMistakesIndex?: number,
    ) => {
      const activeProgress = overrideProgress ?? progressRef.current;
      setPhase('loading');
      setLoadError(null);
      setReshuffleNotice(null);

      try {
        // 1) Daily puzzle
        if (config.special === 'daily') {
          const todayKey = getLocalDateKey();
          const lvl = selectDailyPuzzleLevel(idxObj, todayKey);
          if (!lvl) {
            setPhase('empty');
            return;
          }
          const list = await loadPuzzleLevel(lvl);
          const daily = selectDailyPuzzleFromList(list, todayKey);
          if (!daily) {
            setPhase('empty');
            return;
          }
          presentPuzzle(daily);
          return;
        }

        // 2) My mistakes spaced queue
        if (config.special === 'mistakes') {
          const due = getDueFailedPuzzles(
            activeProgress.failedQueue,
            activeProgress.totalPuzzlesSeen,
          );
          const orderedQueue =
            due.length > 0 ? due : [...activeProgress.failedQueue];
          const ids = orderedQueue.map((e) => e.puzzleId);
          setMistakesQueueIds(ids);

          const cursorStart = nextMistakesIndex ?? 0;
          if (orderedQueue.length === 0 || cursorStart >= orderedQueue.length) {
            setPhase('empty');
            return;
          }
          let found: PuzzleRecord | null = null;
          let foundCursor = cursorStart;
          for (let c = cursorStart; c < orderedQueue.length; c += 1) {
            const targetEntry = orderedQueue[c];
            const levelList = await loadPuzzleLevel(targetEntry.level);
            const match = levelList.find((p) => p.id === targetEntry.puzzleId);
            if (match) {
              found = match;
              foundCursor = c;
              break;
            }
          }
          if (!found) {
            setPhase('empty');
            return;
          }
          setMistakesCursor(foundCursor);
          presentPuzzle(found);
          return;
        }

        // 3) Standard Practice / Streak / Timed Rush
        const neededLevels: PuzzleLevelId[] = getLevelsNeededForSelection(
          config.level,
          activeProgress.rating,
        );
        const arrays = await Promise.all(
          neededLevels.map((lvl) => loadPuzzleLevel(lvl)),
        );
        let pool = arrays.flat();

        // If theme filter has 0 matches in the chosen auto band, load all levels with that theme
        if (config.theme) {
          const matching = pool.filter((p) => p.themes.includes(config.theme));
          if (matching.length === 0) {
            const allLevels: PuzzleLevelId[] = [
              'beginner',
              'easy',
              'medium',
              'hard',
              'expert',
              'master',
            ];
            const allArrays = await Promise.all(
              allLevels.map((lvl) => loadPuzzleLevel(lvl)),
            );
            pool = allArrays.flat();
          }
        }

        const picked = pickNextPuzzle({
          pool,
          level: config.level,
          myRating: activeProgress.rating,
          themeFilter: config.theme,
          progress: activeProgress,
          sessionSeenIds: sessionSeenIdsRef.current,
        });

        if (!picked.puzzle) {
          setPhase('empty');
          return;
        }

        if (picked.reshuffledNotice) {
          setReshuffleNotice(picked.reshuffledNotice);
        }
        sessionSeenIdsRef.current = [
          ...sessionSeenIdsRef.current.slice(-29),
          picked.puzzle.id,
        ];
        presentPuzzle(picked.puzzle);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load puzzles.',
        );
        setPhase('error');
      }
    },
    [config.level, config.special, config.theme, presentPuzzle],
  );

  // Initial load on mount / retry
  useEffect(() => {
    let cancelled = false;
    loadPuzzleIndex()
      .then((idx) => {
        if (cancelled) return;
        setIndexData(idx);
        void loadNextPuzzle(idx);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load puzzle index.',
        );
        setPhase('error');
      });
    return () => {
      cancelled = true;
    };
  }, [loadNextPuzzle, reloadNonce]);

  // Timed Rush countdown & visibility pause
  useEffect(() => {
    if (config.mode !== 'rush' || config.special) return;
    if (phase === 'loading' || phase === 'error' || phase === 'empty' || phase === 'run-ended') {
      return;
    }

    rushEndHandledRef.current = false;
    lastRushTickRef.current = performance.now();

    const handleVisibility = () => {
      if (document.hidden) {
        setRushPaused(true);
      } else {
        lastRushTickRef.current = performance.now();
        setRushPaused(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(() => {
      if (document.hidden || rushEndHandledRef.current) return;
      const now = performance.now();
      const deltaSec = (now - lastRushTickRef.current) / 1000;
      lastRushTickRef.current = now;

      const nextSec = Math.max(0, rushRemainingRef.current - deltaSec);
      rushRemainingRef.current = nextSec;
      setRushRemainingSec(nextSec);

      if (nextSec <= 0 && !rushEndHandledRef.current) {
        rushEndHandledRef.current = true;
        sharedSpeaker.stop('puzzle');
        clearAllTimers();
        const updated = recordRushBestScore(
          progressRef.current,
          config.rushMinutes,
          rushScoreRef.current,
        );
        progressRef.current = updated;
        savePuzzleProgress(updated);
        setProgress(updated);
        playSound('draw', soundSettings, soundMuted);
        setPhase('run-ended');
      }
    }, 250);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    clearAllTimers,
    config.mode,
    config.rushMinutes,
    config.special,
    phase,
    soundMuted,
    soundSettings,
  ]);

  // Helper to speak puzzle explanation on the independent 'puzzle' voice channel
  const speakPuzzleText = useCallback((text: string) => {
    const cleaned = cleanCommentary(text);
    if (!cleaned) return;
    sharedSpeaker.speak(cleaned, { channel: 'puzzle' });
  }, []);

  // Finalize a puzzle (solved-clean, solved-help, or failed), record progress & build "What to learn"
  const finishPuzzle = useCallback(
    (
      outcome: PuzzleSolveOutcome,
      finalNote?: string,
      overrideAttempts?: number,
      overrideHints?: number,
    ) => {
      if (!currentPuzzle) return;
      const instanceId = puzzleInstanceIdRef.current;
      const elapsedMs = Math.max(500, Date.now() - puzzleStartMsRef.current);
      const totalAttempts =
        overrideAttempts ?? wrongAttempts + (outcome === 'failed' ? 0 : 1);
      const totalHints = overrideHints ?? hintsUsed;

      // Play game-over cue (win on solve, draw on fail)
      playSound(
        outcome === 'failed' ? 'draw' : 'win',
        soundSettings,
        soundMuted,
      );

      // Update stored progress & Elo rating
      const ratingBefore = progressRef.current.rating;
      const countInRating =
        config.mode === 'practice' ||
        Boolean(config.special) ||
        puzzleSettings.countRushStreakInRating;
      const { nextProgress, ratingUpdate } = recordPuzzleResult({
        progress: progressRef.current,
        puzzle: currentPuzzle,
        outcome,
        hintsUsed: totalHints,
        attempts: Math.max(1, totalAttempts),
        timeMs: elapsedMs,
        mode: config.mode,
        countInRating,
        isDaily: config.special === 'daily',
      });

      let finalProgress = nextProgress;

      // Streak mode tracking
      if (config.mode === 'streak' && !config.special) {
        if (outcome === 'failed') {
          finalProgress = recordStreakBestScore(finalProgress, streakRunCount);
          setStreakEndedOnMiss(true);
        } else {
          const nextStreak = streakRunCount + 1;
          setStreakRunCount(nextStreak);
          finalProgress = recordStreakBestScore(finalProgress, nextStreak);
        }
      }

      // Timed rush score tracking
      if (config.mode === 'rush' && !config.special) {
        if (outcome !== 'failed') {
          const nextScore = rushScoreRef.current + 1;
          rushScoreRef.current = nextScore;
          setRushScore(nextScore);
          finalProgress = recordRushBestScore(
            finalProgress,
            config.rushMinutes,
            nextScore,
          );
        }
      }

      progressRef.current = finalProgress;
      savePuzzleProgress(finalProgress);
      setProgress(finalProgress);

      setSessionAttemptedCount((c) => c + 1);
      if (outcome !== 'failed') {
        setSessionSolvedCount((c) => c + 1);
      }
      setSessionRatingDelta((d) => d + ratingUpdate.delta);

      setFinishedSummary({
        outcome,
        timeMs: elapsedMs,
        attempts: Math.max(1, totalAttempts),
        ratingBefore,
        ratingAfter: ratingUpdate.ratingAfter,
        ratingDelta: ratingUpdate.delta,
        ratingCounted: countInRating && outcome !== 'skipped',
      });

      setThemesRevealed(true);
      setHintFromSquare(null);
      setHintArrow(null);
      setSetupArrow(null);
      setPhase('finished');

      const bannerText =
        finalNote ??
        (outcome === 'solved-clean'
          ? 'Solved cleanly! Well found.'
          : outcome === 'solved-help'
            ? 'Solved with help.'
            : 'Solution shown. Review the key idea on the right.');
      setFeedbackBanner({
        tone: outcome === 'failed' ? 'wrong' : 'good',
        text: bannerText,
      });

      // Build deterministic "What to learn" explanation immediately (0ms)
      const baseExplanation = buildPuzzleLearningExplanation({
        puzzle: currentPuzzle,
        outcome,
        wrongAttempt: firstWrongRef.current
          ? {
              fenBefore: firstWrongRef.current.fenBefore,
              wrongUci: firstWrongRef.current.wrongUci,
              wrongSan: firstWrongRef.current.wrongSan,
              refutationUci: null,
              refutationSan: null,
              refutationSentence: `${firstWrongRef.current.wrongSan} misses the winning tactic and lets your opponent escape.`,
            }
          : null,
        movesAhead: coachSettings.movesAhead,
        style: coachSettings.style,
      });
      setExplanation(baseExplanation);

      // Speak explanation automatically on 'puzzle' channel if enabled (skip in Rush to keep pace fast)
      if (
        puzzleSettings.autoSpeakExplanation &&
        puzzleVoiceEnabled &&
        config.mode !== 'rush'
      ) {
        speakPuzzleText(baseExplanation.spokenSummary);
      }

      // If Rush mode and solved, auto-advance quickly after 750ms
      if (
        config.mode === 'rush' &&
        !config.special &&
        outcome !== 'failed' &&
        indexData
      ) {
        scheduleTimer(() => {
          if (
            puzzleInstanceIdRef.current !== instanceId ||
            rushEndHandledRef.current
          ) {
            return;
          }
          void loadNextPuzzle(indexData, progressRef.current);
        }, 750);
        return;
      }

      // Non-blocking lazy refutation analysis if user made a wrong move
      const wrongCapture = firstWrongRef.current;
      if (wrongCapture) {
        const reqMate = doesPuzzleSolutionEndInMate(
          currentPuzzle.fen,
          currentPuzzle.moves,
        );
        void computeWrongMoveRefutation({
          fenBefore: wrongCapture.fenBefore,
          wrongUci: wrongCapture.wrongUci,
          wrongSan: wrongCapture.wrongSan,
          puzzleRequiresMate: reqMate,
          analyzeFen: analyzeFenLazy,
        }).then((refInfo) => {
          if (puzzleInstanceIdRef.current !== instanceId || !refInfo) return;
          const updatedExpl = buildPuzzleLearningExplanation({
            puzzle: currentPuzzle,
            outcome,
            wrongAttempt: refInfo,
            movesAhead: coachSettings.movesAhead,
            style: coachSettings.style,
          });
          setExplanation(updatedExpl);
        });
      }

      // Optional non-blocking Gemini rewrite (cached + strictly validated)
      const controller = new AbortController();
      geminiAbortRef.current = controller;
      void rewritePuzzleExplanationWithGemini(
        baseExplanation,
        coachSettings.style,
        controller.signal,
      ).then((enhanced) => {
        if (
          !enhanced ||
          controller.signal.aborted ||
          puzzleInstanceIdRef.current !== instanceId
        ) {
          return;
        }
        setExplanation((prev) =>
          prev && prev.puzzleId === enhanced.puzzleId
            ? {
                ...prev,
                whyItWorks: enhanced.whyItWorks,
                wrongAttemptText:
                  prev.wrongAttemptText && enhanced.wrongAttemptText
                    ? enhanced.wrongAttemptText
                    : prev.wrongAttemptText,
                nextTimeTip: enhanced.nextTimeTip,
                isGeminiEnhanced: true,
              }
            : prev,
        );
      });
    },
    [
      analyzeFenLazy,
      coachSettings.movesAhead,
      coachSettings.style,
      config.mode,
      config.rushMinutes,
      config.special,
      currentPuzzle,
      hintsUsed,
      indexData,
      loadNextPuzzle,
      puzzleSettings.autoSpeakExplanation,
      puzzleSettings.countRushStreakInRating,
      puzzleVoiceEnabled,
      scheduleTimer,
      soundMuted,
      soundSettings,
      speakPuzzleText,
      streakRunCount,
      wrongAttempts,
    ],
  );

  // Attempt a player move on the board (from drag, tap, or promotion dialog)
  const executePlayerMove = useCallback(
    async (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (!currentPuzzle) return;

      // In free Analyze mode, allow any legal move for either side
      if (isAnalyzing && analyzeFenState) {
        try {
          const chess = new Chess(analyzeFenState);
          const mv = chess.move({ from, to, promotion });
          if (!mv) return;
          playMoveCue(Boolean(mv.captured) || mv.flags.includes('e'));
          setAnalyzeFenState(chess.fen());
          setLastMove({ from: mv.from, to: mv.to });
          setSelectedSquare(null);
          setAnalyzeBestInfo(null);
        } catch {
          // Illegal move
        }
        return;
      }

      if (phase !== 'solving') return;
      const instanceId = puzzleInstanceIdRef.current;

      // Verify legal move first
      const chessBefore = new Chess(fen);
      let playedMoveObj: ReturnType<Chess['move']> | null = null;
      try {
        playedMoveObj = chessBefore.move({ from, to, promotion });
      } catch {
        return;
      }
      if (!playedMoveObj) return;

      const attemptUci = `${from}${to}${promotion ?? ''}`;
      const isCapture =
        Boolean(playedMoveObj.captured) || playedMoveObj.flags.includes('e');
      const expectedUci = altBranchActive
        ? null
        : (currentPuzzle.moves[plyIndex] ?? null);
      const puzzleRequiresMate = doesPuzzleSolutionEndInMate(
        currentPuzzle.fen,
        currentPuzzle.moves,
      );

      setSelectedSquare(null);
      setSetupArrow(null);

      // Fast synchronous check if exact match or acceptOtherWinningMoves is OFF
      const needsEngine =
        (altBranchActive ||
          (expectedUci !== null &&
            attemptUci.toLowerCase() !== expectedUci.toLowerCase())) &&
        puzzleSettings.acceptOtherWinningMoves;

      if (needsEngine) {
        setPhase('checking');
        setFeedbackBanner({
          tone: 'info',
          text: 'Checking alternative move…',
        });
      }

      const result = await checkPuzzleMove({
        fenBeforeMove: fen,
        attemptUci,
        expectedSolutionUci: expectedUci,
        puzzleRequiresMate,
        acceptOtherWinningMoves: puzzleSettings.acceptOtherWinningMoves,
        analyzeFen: needsEngine ? analyzeFenLazy : null,
      });

      if (puzzleInstanceIdRef.current !== instanceId) return;

      if (result.kind === 'correct' || result.kind === 'correct-mate') {
        playMoveCue(isCapture);
        setFen(result.fenAfter);
        setLastMove({ from, to });
        setBadgeSquare(to);
        setBadgeClass('good');
        setHintLevel(0);
        setHintText(null);
        setHintFromSquare(null);
        setHintArrow(null);

        const nextOpponentIdx = plyIndex + 1;
        const isLastMove =
          result.kind === 'correct-mate' ||
          result.isMate ||
          nextOpponentIdx >= currentPuzzle.moves.length;

        if (isLastMove) {
          const outcome: PuzzleSolveOutcome =
            wrongAttempts === 0 && hintsUsed === 0
              ? 'solved-clean'
              : 'solved-help';
          finishPuzzle(
            outcome,
            result.kind === 'correct-mate' ? result.note : undefined,
          );
          return;
        }

        // More moves remain: play opponent's reply after 400ms
        scheduleTimer(() => {
          if (puzzleInstanceIdRef.current !== instanceId) return;
          playSound('best', soundSettings, soundMuted);
        }, RANK_SOUND_DELAY_MS);

        setPhase('opponent-reply');
        setFeedbackBanner({
          tone: 'good',
          text: `Good move (${result.playedSan}). Keep going!`,
        });

        scheduleTimer(() => {
          if (puzzleInstanceIdRef.current !== instanceId) return;
          const replyUci = currentPuzzle.moves[nextOpponentIdx];
          if (!replyUci || replyUci.length < 4) {
            const outcome: PuzzleSolveOutcome =
              wrongAttempts === 0 && hintsUsed === 0
                ? 'solved-clean'
                : 'solved-help';
            finishPuzzle(outcome);
            return;
          }

          try {
            const c = new Chess(result.fenAfter);
            const mv = c.move({
              from: replyUci.slice(0, 2) as Square,
              to: replyUci.slice(2, 4) as Square,
              promotion:
                replyUci.length >= 5
                  ? (replyUci[4] as PieceSymbol)
                  : undefined,
            });
            if (mv) {
              playMoveCue(Boolean(mv.captured) || mv.flags.includes('e'));
              setFen(c.fen());
              setLastMove({ from: mv.from, to: mv.to });
              setBadgeSquare(null);
              setBadgeClass(null);
              setPlyIndex(nextOpponentIdx + 1);
              setPhase('solving');
              setFeedbackBanner({
                tone: 'neutral',
                text: `Opponent replied ${mv.san}. Find the next move.`,
              });
            }
          } catch {
            finishPuzzle('solved-help');
          }
        }, 420);
        return;
      }

      if (result.kind === 'also-winning') {
        playMoveCue(isCapture);
        setFen(result.fenAfter);
        setLastMove({ from, to });
        setBadgeSquare(to);
        setBadgeClass('good');
        setHintLevel(0);
        setHintText(null);
        setHintFromSquare(null);
        setHintArrow(null);

        const remainingPlies = altBranchActive ? altPliesRemaining - 1 : 2;
        if (
          result.isSettledWin ||
          !result.opponentReplyUci ||
          remainingPlies <= 0
        ) {
          const outcome: PuzzleSolveOutcome =
            wrongAttempts === 0 && hintsUsed === 0
              ? 'solved-clean'
              : 'solved-help';
          finishPuzzle(outcome, result.note);
          return;
        }

        scheduleTimer(() => {
          if (puzzleInstanceIdRef.current !== instanceId) return;
          playSound('best', soundSettings, soundMuted);
        }, RANK_SOUND_DELAY_MS);

        setAltBranchActive(true);
        setAltPliesRemaining(remainingPlies);
        setPhase('opponent-reply');
        setFeedbackBanner({
          tone: 'good',
          text: result.note,
        });

        scheduleTimer(() => {
          if (puzzleInstanceIdRef.current !== instanceId) return;
          const replyUci = result.opponentReplyUci!;
          try {
            const c = new Chess(result.fenAfter);
            const mv = c.move({
              from: replyUci.slice(0, 2) as Square,
              to: replyUci.slice(2, 4) as Square,
              promotion:
                replyUci.length >= 5
                  ? (replyUci[4] as PieceSymbol)
                  : undefined,
            });
            if (mv) {
              playMoveCue(Boolean(mv.captured) || mv.flags.includes('e'));
              setFen(c.fen());
              setLastMove({ from: mv.from, to: mv.to });
              setBadgeSquare(null);
              setBadgeClass(null);
              setPhase('solving');
              setFeedbackBanner({
                tone: 'info',
                text: `${result.note} Continue the winning attack.`,
              });
              return;
            }
          } catch {
            // Fall through to finish
          }
          finishPuzzle(
            wrongAttempts === 0 && hintsUsed === 0
              ? 'solved-clean'
              : 'solved-help',
            result.note,
          );
        }, 420);
        return;
      }

      // Wrong move! Keep piece on original square, show red badge momentarily, no layout shift.
      playSound('mistake', soundSettings, soundMuted);
      const nextWrong = wrongAttempts + 1;
      setWrongAttempts(nextWrong);
      if (!firstWrongRef.current) {
        firstWrongRef.current = {
          fenBefore: fen,
          wrongUci: attemptUci,
          wrongSan: result.playedSan,
        };
      }

      setBadgeSquare(to);
      setBadgeClass('blunder');
      scheduleTimer(() => {
        if (puzzleInstanceIdRef.current !== instanceId) return;
        setBadgeSquare(null);
        setBadgeClass(null);
      }, 700);

      // Timed rush: -10s penalty per mistake
      if (config.mode === 'rush' && !config.special) {
        const nextSec = Math.max(0, rushRemainingRef.current - 10);
        rushRemainingRef.current = nextSec;
        setRushRemainingSec(nextSec);
        setRushPenaltyNonce((n) => n + 1);
        if (nextSec <= 0 && !rushEndHandledRef.current) {
          rushEndHandledRef.current = true;
          const updated = recordRushBestScore(
            progressRef.current,
            config.rushMinutes,
            rushScoreRef.current,
          );
          progressRef.current = updated;
          savePuzzleProgress(updated);
          setProgress(updated);
          playSound('draw', soundSettings, soundMuted);
          setPhase('run-ended');
          return;
        }
      }

      // Streak mode: first mistake ends the streak run immediately
      if (config.mode === 'streak' && !config.special) {
        finishPuzzle(
          'failed',
          `Streak ended at ${streakRunCount}. ${result.playedSan} was not the best move.`,
          nextWrong,
        );
        return;
      }

      setPhase('solving');
      setFeedbackBanner({
        tone: 'wrong',
        text: 'That is not the best move. Try again.',
      });
    },
    [
      altBranchActive,
      altPliesRemaining,
      analyzeFenLazy,
      analyzeFenState,
      config.mode,
      config.rushMinutes,
      config.special,
      currentPuzzle,
      fen,
      finishPuzzle,
      hintsUsed,
      isAnalyzing,
      phase,
      playMoveCue,
      plyIndex,
      puzzleSettings.acceptOtherWinningMoves,
      scheduleTimer,
      soundMuted,
      soundSettings,
      streakRunCount,
      wrongAttempts,
    ],
  );

  // Board interaction handlers (drag & tap)
  const activeBoardFen = useMemo(() => {
    if (linePreview) {
      return linePreview.fens[linePreview.step] ?? fen;
    }
    if (solutionPlaybackStep?.previewFen) {
      return solutionPlaybackStep.previewFen;
    }
    if (isAnalyzing && analyzeFenState) {
      return analyzeFenState;
    }
    return fen;
  }, [
    analyzeFenState,
    fen,
    isAnalyzing,
    linePreview,
    solutionPlaybackStep,
  ]);

  const activeChess = useMemo(() => {
    try {
      return new Chess(activeBoardFen);
    } catch {
      return new Chess();
    }
  }, [activeBoardFen]);

  const boardInteractive =
    (phase === 'solving' || isAnalyzing) &&
    !linePreview &&
    !isPlayingLineOnBoard;

  const canDragPiece = useCallback(
    (square: Square | null): boolean => {
      if (!boardInteractive || !square) return false;
      const piece = activeChess.get(square);
      if (!piece) return false;
      if (isAnalyzing) {
        return piece.color === activeChess.turn();
      }
      return piece.color === solverColor && activeChess.turn() === solverColor;
    },
    [activeChess, boardInteractive, isAnalyzing, solverColor],
  );

  const handlePieceDragStart = useCallback(
    (square: Square | null) => {
      if (!boardInteractive || !square) return;
      if (canDragPiece(square)) {
        setSelectedSquare(square);
      }
    },
    [boardInteractive, canDragPiece],
  );

  const handlePieceDrop = useCallback(
    (sourceSquare: Square, targetSquare: Square | null): boolean => {
      if (!boardInteractive || !targetSquare || sourceSquare === targetSquare) {
        return false;
      }
      const targets = getLegalTargetsForSquare(activeChess, sourceSquare);
      if (!targets.some((t) => t.square === targetSquare)) {
        return false;
      }
      if (isPromotionMove(activeChess, sourceSquare, targetSquare)) {
        const piece = activeChess.get(sourceSquare);
        setPendingPromotion({
          from: sourceSquare,
          to: targetSquare,
          color: piece?.color ?? solverColor,
        });
        return true;
      }
      void executePlayerMove(sourceSquare, targetSquare);
      return true;
    },
    [activeChess, boardInteractive, executePlayerMove, solverColor],
  );

  const handleSquareClick = useCallback(
    (square: Square) => {
      if (!boardInteractive) return;
      if (selectedSquare && selectedSquare !== square) {
        const targets = getLegalTargetsForSquare(activeChess, selectedSquare);
        if (targets.some((t) => t.square === square)) {
          if (isPromotionMove(activeChess, selectedSquare, square)) {
            const piece = activeChess.get(selectedSquare);
            setPendingPromotion({
              from: selectedSquare,
              to: square,
              color: piece?.color ?? solverColor,
            });
            return;
          }
          void executePlayerMove(selectedSquare, square);
          return;
        }
      }

      if (canDragPiece(square)) {
        setSelectedSquare((prev) => (prev === square ? null : square));
      } else {
        setSelectedSquare(null);
      }
    },
    [
      activeChess,
      boardInteractive,
      canDragPiece,
      executePlayerMove,
      selectedSquare,
      solverColor,
    ],
  );

  const legalTargets = useMemo<LegalTarget[]>(() => {
    if (!boardInteractive || !selectedSquare) return [];
    return getLegalTargetsForSquare(activeChess, selectedSquare);
  }, [activeChess, boardInteractive, selectedSquare]);

  // Progressive 3-step Hint (H)
  const handleRequestHint = useCallback(async () => {
    if (phase !== 'solving' || !currentPuzzle) return;
    if (hintLevel >= 3) return;

    let targetUci = altBranchActive ? null : currentPuzzle.moves[plyIndex];
    if (!targetUci) {
      const lines = await analyzeFenLazy(fen, { depth: 12, multiPV: 1 });
      targetUci = lines?.[0]?.pv[0] ?? null;
    }
    if (!targetUci || targetUci.length < 4) return;

    const from = targetUci.slice(0, 2) as Square;
    const to = targetUci.slice(2, 4) as Square;
    const chess = new Chess(fen);
    const piece = chess.get(from);
    const pieceName = piece ? PIECE_NAMES[piece.type] : 'piece';
    const nextLevel = (hintLevel + 1) as 1 | 2 | 3;

    setSetupArrow(null);
    setHintLevel(nextLevel);
    setHintsUsed((h) => h + 1);

    if (nextLevel === 1) {
      setHintFromSquare(from);
      setHintArrow(null);
      setHintText(`Look closely at your ${pieceName} on ${from}.`);
    } else if (nextLevel === 2) {
      setHintFromSquare(from);
      setHintArrow({
        from,
        to,
        color: 'blue',
        owner: 'lesson',
        style: 'coach',
        label: `Coach suggests ${uciToSanInFen(fen, targetUci)}`,
        ariaLabel: `Coach suggestion from ${from} to ${to}`,
      });
      setHintText(
        `Move your ${pieceName} from ${from} to ${to} (${uciToSanInFen(fen, targetUci)}).`,
      );
    } else {
      const primary = getPrimaryTacticalTheme(currentPuzzle.themes);
      setHintFromSquare(from);
      setHintArrow({
        from,
        to,
        color: 'blue',
        owner: 'lesson',
        style: 'coach',
        label: `Coach suggests ${uciToSanInFen(fen, targetUci)}`,
        ghostPiece: buildGhostForUci(fen, targetUci),
        ariaLabel: `Coach suggestion ${uciToSanInFen(fen, targetUci)}`,
      });
      setHintText(
        themesRevealed
          ? `${primary.name}: ${primary.hintIdea}`
          : primary.hintIdea,
      );
    }
  }, [
    altBranchActive,
    analyzeFenLazy,
    currentPuzzle,
    fen,
    hintLevel,
    phase,
    plyIndex,
    themesRevealed,
  ]);

  // Animate the solution on the board with dashed blue coach arrows & ghost pieces
  const playSolutionOnBoard = useCallback(
    (baseFen: string, uciMoves: string[], sanMoves: string[]) => {
      if (uciMoves.length === 0) return;
      clearAllTimers();
      setLinePreview(null);
      setIsAnalyzing(false);
      setIsPlayingLineOnBoard(true);
      const instanceId = puzzleInstanceIdRef.current;

      const stepDelay = 950;
      const runningChess = new Chess(baseFen);
      const stepFens: string[] = [baseFen];
      for (const uci of uciMoves) {
        try {
          runningChess.move({
            from: uci.slice(0, 2) as Square,
            to: uci.slice(2, 4) as Square,
            promotion:
              uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined,
          });
          stepFens.push(runningChess.fen());
        } catch {
          break;
        }
      }

      const totalSteps = Math.min(uciMoves.length, stepFens.length - 1);
      for (let i = 0; i < totalSteps; i += 1) {
        const fenBeforeStep = stepFens[i];
        const uci = uciMoves[i];
        const san = sanMoves[i] ?? uciToSanInFen(fenBeforeStep, uci);
        const from = uci.slice(0, 2) as Square;
        const to = uci.slice(2, 4) as Square;
        const isSolverStep = i % 2 === 0;

        scheduleTimer(() => {
          if (puzzleInstanceIdRef.current !== instanceId) return;
          setSolutionPlaybackStep({
            id: `puzzle-sol-${i}`,
            text: isSolverStep
              ? `Coach suggests ${san}.`
              : `Opponent replies ${san}.`,
            arrows: [
              {
                from,
                to,
                color: isSolverStep ? 'blue' : 'red',
                owner: 'linePreview',
                style: isSolverStep ? 'coach' : 'threat',
                label: isSolverStep ? `Coach suggests ${san}` : `Reply: ${san}`,
                ghostPiece: isSolverStep
                  ? buildGhostForUci(fenBeforeStep, uci)
                  : undefined,
                ariaLabel: isSolverStep
                  ? `Coach suggestion ${san}`
                  : `Opponent reply ${san}`,
              },
            ],
            highlights: [{ square: to, color: isSolverStep ? 'blue' : 'red' }],
            bubbleSquare: to,
            bubbleColor: isSolverStep ? 'blue' : 'red',
            previewFen: fenBeforeStep,
          });
        }, i * stepDelay);
      }

      // Final settled position at end of playback
      scheduleTimer(() => {
        if (puzzleInstanceIdRef.current !== instanceId) return;
        setFen(stepFens[totalSteps] ?? baseFen);
        setSolutionPlaybackStep(null);
        setIsPlayingLineOnBoard(false);
      }, totalSteps * stepDelay + 600);
    },
    [clearAllTimers, scheduleTimer],
  );

  // Show solution (S) — marks puzzle failed and plays the solution on the board
  const handleShowSolution = useCallback(() => {
    if (phase !== 'solving' || !currentPuzzle) return;

    // Build solution moves from after opponent setup
    const chess = new Chess(currentPuzzle.fen);
    const setupUci = currentPuzzle.moves[0];
    if (setupUci && setupUci.length >= 4) {
      try {
        chess.move({
          from: setupUci.slice(0, 2) as Square,
          to: setupUci.slice(2, 4) as Square,
          promotion:
            setupUci.length >= 5
              ? (setupUci[4] as PieceSymbol)
              : undefined,
        });
      } catch {
        // Ignore
      }
    }
    const baseFen = chess.fen();
    const solUci = currentPuzzle.moves.slice(1);
    const solSan: string[] = [];
    for (const u of solUci) {
      try {
        const mv = chess.move({
          from: u.slice(0, 2) as Square,
          to: u.slice(2, 4) as Square,
          promotion: u.length >= 5 ? (u[4] as PieceSymbol) : undefined,
        });
        solSan.push(mv ? mv.san : u);
      } catch {
        break;
      }
    }

    finishPuzzle('failed');
    playSolutionOnBoard(baseFen, solUci, solSan);
  }, [currentPuzzle, finishPuzzle, phase, playSolutionOnBoard]);

  // Move to the next puzzle (handles Practice set limit, Mistakes cursor, Daily, etc.)
  const handleNextPuzzle = useCallback(() => {
    if (!indexData) return;
    sharedSpeaker.stop('puzzle');
    clearAllTimers();
    setSolutionPlaybackStep(null);
    setIsPlayingLineOnBoard(false);
    setLinePreview(null);
    setIsAnalyzing(false);

    // Practice finite set limit reached?
    if (
      !config.special &&
      config.mode === 'practice' &&
      config.practiceLength !== 'endless' &&
      sessionAttemptedCount >= config.practiceLength
    ) {
      setPhase('run-ended');
      return;
    }

    // Streak ended on miss -> go to run summary
    if (!config.special && config.mode === 'streak' && streakEndedOnMiss) {
      setPhase('run-ended');
      return;
    }

    // Daily puzzle done -> go to run summary
    if (config.special === 'daily' && phase === 'finished') {
      setPhase('run-ended');
      return;
    }

    // My mistakes queue advance
    if (config.special === 'mistakes') {
      const nextCursor = mistakesCursor + 1;
      if (nextCursor >= mistakesQueueIds.length) {
        setPhase('run-ended');
        return;
      }
      void loadNextPuzzle(indexData, progressRef.current, nextCursor);
      return;
    }

    void loadNextPuzzle(indexData, progressRef.current);
  }, [
    clearAllTimers,
    config.mode,
    config.practiceLength,
    config.special,
    indexData,
    loadNextPuzzle,
    mistakesCursor,
    mistakesQueueIds.length,
    phase,
    sessionAttemptedCount,
    streakEndedOnMiss,
  ]);

  // Skip puzzle (no rating change)
  const handleSkipPuzzle = useCallback(() => {
    if (!currentPuzzle || !indexData) return;
    if (phase !== 'solving' && phase !== 'setup-move') return;

    const { nextProgress } = recordPuzzleResult({
      progress: progressRef.current,
      puzzle: currentPuzzle,
      outcome: 'skipped',
      hintsUsed,
      attempts: wrongAttempts,
      timeMs: Math.max(0, Date.now() - puzzleStartMsRef.current),
      mode: config.mode,
      countInRating: false,
    });
    progressRef.current = nextProgress;
    savePuzzleProgress(nextProgress);
    setProgress(nextProgress);

    if (config.mode === 'streak' && !config.special) {
      const updated = recordStreakBestScore(nextProgress, streakRunCount);
      progressRef.current = updated;
      savePuzzleProgress(updated);
      setProgress(updated);
      setStreakEndedOnMiss(true);
      setPhase('run-ended');
      return;
    }

    if (config.special === 'mistakes') {
      const nextCursor = mistakesCursor + 1;
      if (nextCursor >= mistakesQueueIds.length) {
        setPhase('run-ended');
        return;
      }
      void loadNextPuzzle(indexData, nextProgress, nextCursor);
      return;
    }

    void loadNextPuzzle(indexData, nextProgress);
  }, [
    config.mode,
    config.special,
    currentPuzzle,
    hintsUsed,
    indexData,
    loadNextPuzzle,
    mistakesCursor,
    mistakesQueueIds.length,
    phase,
    streakRunCount,
    wrongAttempts,
  ]);

  // Retry current puzzle from scratch
  const handleRetryPuzzle = useCallback(() => {
    if (!currentPuzzle) return;
    presentPuzzle(currentPuzzle);
  }, [currentPuzzle, presentPuzzle]);

  // Enter/exit Analyze mode on final position
  const handleToggleAnalyze = useCallback(() => {
    if (isAnalyzing) {
      setIsAnalyzing(false);
      setAnalyzeFenState(null);
      setAnalyzeBestInfo(null);
      return;
    }
    setLinePreview(null);
    setSolutionPlaybackStep(null);
    setIsPlayingLineOnBoard(false);
    setIsAnalyzing(true);
    setAnalyzeFenState(fen);
    setAnalyzeBestInfo(null);
    setSelectedSquare(null);
  }, [fen, isAnalyzing]);

  // "Best move here" inside Analyze mode (reuses lazy Engine + shared FEN cache)
  const handleAnalyzeBestMove = useCallback(async () => {
    if (!isAnalyzing || !analyzeFenState) return;
    setAnalyzeBestLoading(true);
    setAnalyzeBestInfo(null);
    try {
      const lines = await analyzeFenLazy(analyzeFenState, {
        depth: coachSettings.analysisDepth,
        multiPV: 3,
      });
      const best = lines?.[0];
      const uci = best?.pv[0] ?? best?.move;
      if (!best || !uci || uci.length < 4) {
        setAnalyzeBestLoading(false);
        return;
      }
      const chess = new Chess(analyzeFenState);
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const piece = chess.get(from);
      const san = uciToSanInFen(analyzeFenState, uci);
      const whiteEval = toWhitePerspective(
        { cp: best.cp, mate: best.mate },
        analyzeFenState,
      );
      const evalText = formatEvalScore(whiteEval);

      setAnalyzeBestInfo({
        san,
        from,
        to,
        evalText,
        pieceType:
          uci.length >= 5
            ? (uci[4] as PieceSymbol)
            : (piece?.type ?? 'p'),
        pieceColor: piece?.color ?? chess.turn(),
      });
    } finally {
      setAnalyzeBestLoading(false);
    }
  }, [analyzeFenLazy, analyzeFenState, coachSettings.analysisDepth, isAnalyzing]);

  // LinePreview controls for "What to learn"
  const handleStartLinePreview = useCallback(() => {
    if (!explanation || explanation.solutionFens.length < 2) return;
    setIsAnalyzing(false);
    setSolutionPlaybackStep(null);
    setIsPlayingLineOnBoard(false);
    setLinePreview({
      baseFen: explanation.solutionBaseFen,
      fens: explanation.solutionFens,
      lineSan: explanation.solutionSan,
      step: 1,
    });
  }, [explanation]);

  const handleExitLinePreview = useCallback(() => {
    setLinePreview(null);
  }, []);

  // Safe leave navigation (confirm if in active Rush or Streak)
  const requestLeave = useCallback(
    (target: 'home' | 'puzzles') => {
      if (activeRunRef.current) {
        setLeaveConfirmTarget(target);
        return;
      }
      sharedSpeaker.stop('puzzle');
      if (target === 'home') onGoHome();
      else onBackToPuzzleHome();
    },
    [onBackToPuzzleHome, onGoHome],
  );

  // Keyboard shortcuts: H hint, S solution, N next, R retry, Space next/continue, M mute voice, Escape exit preview/analyze
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormInput || leaveConfirmTarget || pendingPromotion) return;

      const key = event.key.toLowerCase();
      if (key === 'm') {
        event.preventDefault();
        togglePuzzleVoice();
        return;
      }
      if (key === 'h' && phase === 'solving') {
        event.preventDefault();
        void handleRequestHint();
        return;
      }
      if (key === 's' && phase === 'solving') {
        event.preventDefault();
        handleShowSolution();
        return;
      }
      if (key === 'n' && phase === 'finished') {
        event.preventDefault();
        handleNextPuzzle();
        return;
      }
      if (key === 'r' && (phase === 'solving' || phase === 'finished')) {
        event.preventDefault();
        handleRetryPuzzle();
        return;
      }
      if (event.key === ' ' && phase === 'finished') {
        event.preventDefault();
        handleNextPuzzle();
        return;
      }
      if (event.key === 'Escape') {
        if (linePreview) {
          event.preventDefault();
          setLinePreview(null);
        } else if (isAnalyzing) {
          event.preventDefault();
          setIsAnalyzing(false);
          setAnalyzeFenState(null);
          setAnalyzeBestInfo(null);
        } else {
          sharedSpeaker.stop('puzzle');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleNextPuzzle,
    handleRequestHint,
    handleRetryPuzzle,
    handleShowSolution,
    isAnalyzing,
    leaveConfirmTarget,
    linePreview,
    pendingPromotion,
    phase,
    togglePuzzleVoice,
  ]);

  // Derive board lessonStep overlay (derived from state — never stale!)
  const activeLessonStep = useMemo<LessonStep | null>(() => {
    if (solutionPlaybackStep) {
      return solutionPlaybackStep;
    }

    // Line preview step arrow
    if (linePreview && explanation && linePreview.step > 0) {
      const plyIdx = linePreview.step - 1;
      const uci = explanation.solutionUci[plyIdx];
      const san = explanation.solutionSan[plyIdx];
      const prevFen = linePreview.fens[plyIdx];
      if (uci && uci.length >= 4 && prevFen) {
        const from = uci.slice(0, 2) as Square;
        const to = uci.slice(2, 4) as Square;
        const isCoachStep = plyIdx % 2 === 0;
        return {
          id: `puzzle-preview-${plyIdx}`,
          text: isCoachStep ? `Coach suggests ${san}.` : `Reply: ${san}.`,
          arrows: [
            {
              from,
              to,
              color: isCoachStep ? 'blue' : 'red',
              owner: 'linePreview',
              style: isCoachStep ? 'coach' : 'threat',
              label: isCoachStep ? `Coach suggests ${san}` : `Reply: ${san}`,
              ariaLabel: isCoachStep
                ? `Coach suggestion ${san}`
                : `Opponent reply ${san}`,
            },
          ],
          highlights: [{ square: to, color: isCoachStep ? 'blue' : 'red' }],
          bubbleSquare: to,
          bubbleColor: isCoachStep ? 'blue' : 'red',
        };
      }
    }

    // Analyze mode "Best move here" arrow
    if (isAnalyzing && analyzeBestInfo) {
      return {
        id: `puzzle-analyze-best-${analyzeBestInfo.from}-${analyzeBestInfo.to}`,
        text: `Best move: ${analyzeBestInfo.san} (${analyzeBestInfo.evalText}).`,
        arrows: [
          {
            from: analyzeBestInfo.from,
            to: analyzeBestInfo.to,
            color: 'blue',
            owner: 'bestMove',
            style: 'coach',
            label: `Coach suggests ${analyzeBestInfo.san}`,
            ghostPiece: {
              type: analyzeBestInfo.pieceType,
              color: analyzeBestInfo.pieceColor,
              square: analyzeBestInfo.to,
            },
            ariaLabel: `Coach suggestion ${analyzeBestInfo.san}`,
          },
        ],
        highlights: [{ square: analyzeBestInfo.to, color: 'blue' }],
        bubbleSquare: analyzeBestInfo.to,
        bubbleColor: 'blue',
      };
    }

    // Active Hint step 2 / 3 dashed blue coach arrow
    if (phase === 'solving' && hintArrow) {
      return {
        id: `puzzle-hint-${hintLevel}-${hintArrow.from}-${hintArrow.to}`,
        text: hintText ?? '',
        arrows: [hintArrow],
        highlights: [{ square: hintArrow.from, color: 'blue' }],
        bubbleSquare: hintArrow.to,
        bubbleColor: 'blue',
      };
    }

    // Finished explanation wrong-move refutation dashed red arrow (if any)
    if (
      phase === 'finished' &&
      explanation?.wrongRefutationArrow &&
      !isAnalyzing
    ) {
      const ref = explanation.wrongRefutationArrow;
      return {
        id: `puzzle-refutation-${ref.from}-${ref.to}`,
        text: explanation.wrongAttemptText ?? '',
        arrows: [
          {
            from: ref.from,
            to: ref.to,
            color: 'red',
            owner: 'lesson',
            style: 'threat',
            label: `Threat: ${ref.san}`,
            ariaLabel: `Threat ${ref.san}`,
          },
        ],
        highlights: [],
        bubbleSquare: ref.to,
        bubbleColor: 'red',
      };
    }

    // Opponent setup move solid dark played arrow
    if (phase === 'solving' && setupArrow) {
      return {
        id: `puzzle-setup-${setupArrow.from}-${setupArrow.to}`,
        text: '',
        arrows: [setupArrow],
        highlights: [],
        bubbleSquare: setupArrow.to,
        bubbleColor: 'blue',
      };
    }

    return null;
  }, [
    analyzeBestInfo,
    explanation,
    hintArrow,
    hintLevel,
    hintText,
    isAnalyzing,
    linePreview,
    phase,
    setupArrow,
    solutionPlaybackStep,
  ]);

  const checkedKingSquare = useMemo(
    () => getCheckedKingSquare(activeChess),
    [activeChess],
  );

  // Mode header badge text
  const modeHeaderLabel = useMemo(() => {
    if (config.special === 'daily') return 'Daily puzzle';
    if (config.special === 'mistakes') {
      return mistakesQueueIds.length > 0
        ? `My mistakes · ${Math.min(mistakesCursor + 1, mistakesQueueIds.length)} / ${mistakesQueueIds.length}`
        : 'My mistakes';
    }
    if (config.mode === 'rush') return `Timed rush (${config.rushMinutes}m)`;
    if (config.mode === 'streak') return `Streak · ${streakRunCount}`;
    if (config.practiceLength === 'endless') {
      return `Practice · ${sessionAttemptedCount + (phase === 'finished' ? 0 : 1)}`;
    }
    return `Practice · ${Math.min(sessionAttemptedCount + (phase === 'finished' ? 0 : 1), config.practiceLength)} / ${config.practiceLength}`;
  }, [
    config.mode,
    config.practiceLength,
    config.rushMinutes,
    config.special,
    mistakesCursor,
    mistakesQueueIds.length,
    phase,
    sessionAttemptedCount,
    streakRunCount,
  ]);

  const sideTabs = useMemo<SideTabDefinition[]>(
    () => [
      {
        id: 'coach',
        label: 'Coach',
        icon: 'coach',
        render: () => (
          <div className="puzzle-coach-panel">
            {/* Voice status pill when muted */}
            {!puzzleVoiceEnabled && (
              <div className="voice-off-chip" role="status">
                <Icon name="volumeOff" size={12} />
                <span>Voice off</span>
              </div>
            )}

            {/* Puzzle metadata card */}
            {currentPuzzle && (
              <div className="puzzle-meta-card">
                <div className="puzzle-meta-card__row">
                  <span className="puzzle-meta-card__turn">
                    <span
                      className={`turn-dot turn-dot--${solverColor}`}
                      aria-hidden="true"
                    />
                    <strong id="puzzle-to-move-label">
                      {solverColor === 'w' ? 'White to move' : 'Black to move'}
                    </strong>
                  </span>
                  <span className="puzzle-meta-card__rating">
                    {getPuzzleLevelLabel(currentPuzzle.level)} ·{' '}
                    {currentPuzzle.rating}
                  </span>
                </div>

                {/* Theme chips: hidden while solving by default */}
                <div className="puzzle-meta-card__themes">
                  {themesRevealed || phase === 'finished' ? (
                    <div
                      id="puzzle-revealed-themes"
                      className="puzzle-theme-tags"
                    >
                      {currentPuzzle.themes.slice(0, 4).map((tag) => (
                        <span key={tag} className="puzzle-theme-tag">
                          {getThemeInfo(tag).name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <button
                      id="puzzle-show-theme-btn"
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={() => setThemesRevealed(true)}
                    >
                      <Icon name="eye" size={12} />
                      <span>Show theme</span>
                    </button>
                  )}
                </div>

                {reshuffleNotice && (
                  <p className="puzzle-reshuffle-note" role="status">
                    {reshuffleNotice}
                  </p>
                )}
              </div>
            )}

            {/* Fixed-height feedback banner (prevents layout shift!) */}
            <div
              id="puzzle-feedback-banner"
              className={`puzzle-feedback-banner puzzle-feedback-banner--${feedbackBanner.tone}`}
              role="status"
              aria-live="polite"
            >
              <Icon
                name={
                  feedbackBanner.tone === 'good'
                    ? 'check'
                    : feedbackBanner.tone === 'wrong'
                      ? 'alert'
                      : 'target'
                }
                size={14}
              />
              <span>{feedbackBanner.text}</span>
            </div>

            {/* Rush Timer (visible during Timed Rush) */}
            {config.mode === 'rush' && !config.special && (
              <RushTimer
                remainingSec={rushRemainingSec}
                isPaused={rushPaused}
                score={rushScore}
                lastPenaltyNonce={rushPenaltyNonce}
              />
            )}

            {/* Analyze toolbar when Analyze mode is active */}
            {isAnalyzing && (
              <div className="puzzle-analyze-bar" role="region" aria-label="Analyze position">
                <div className="puzzle-analyze-bar__head">
                  <span className="puzzle-analyze-bar__title">
                    <Icon name="compass" size={13} />
                    <span>Free analysis</span>
                  </span>
                  <button
                    id="puzzle-exit-analyze-btn"
                    type="button"
                    className="btn btn--ghost btn--xs"
                    onClick={handleToggleAnalyze}
                  >
                    Exit analyze
                  </button>
                </div>
                <div className="puzzle-analyze-bar__actions">
                  <button
                    id="puzzle-analyze-best-btn"
                    type="button"
                    className="btn btn--accent btn--xs"
                    disabled={analyzeBestLoading}
                    onClick={() => void handleAnalyzeBestMove()}
                  >
                    {analyzeBestLoading ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Finding best move…</span>
                      </>
                    ) : (
                      <>
                        <Icon name="lightbulb" size={12} />
                        <span>Best move here</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn--xs"
                    onClick={() => {
                      setAnalyzeFenState(fen);
                      setAnalyzeBestInfo(null);
                    }}
                  >
                    Reset
                  </button>
                </div>
                {analyzeBestInfo && (
                  <p className="puzzle-analyze-bar__result">
                    Best: <strong>{analyzeBestInfo.san}</strong> (
                    {analyzeBestInfo.evalText})
                  </p>
                )}
              </div>
            )}

            {/* Progressive Hints slot while solving */}
            {phase !== 'finished' && phase !== 'run-ended' && (
              <PuzzleHints
                hintLevel={hintLevel}
                hintText={hintText}
                wrongAttempts={wrongAttempts}
                isFinished={false}
                isSolutionPlaying={isPlayingLineOnBoard}
                onRequestHint={() => void handleRequestHint()}
              />
            )}

            {/* Finished puzzle result card & "What to learn" */}
            {phase === 'finished' && finishedSummary && (
              <PuzzleResultCard
                outcome={finishedSummary.outcome}
                timeMs={finishedSummary.timeMs}
                attempts={finishedSummary.attempts}
                ratingBefore={finishedSummary.ratingBefore}
                ratingAfter={finishedSummary.ratingAfter}
                ratingDelta={finishedSummary.ratingDelta}
                ratingCounted={finishedSummary.ratingCounted}
                explanation={explanation}
                movesAhead={coachSettings.movesAhead}
                linePreview={linePreview}
                isPlayingLineOnBoard={isPlayingLineOnBoard}
                onPlayLineOnBoard={() => {
                  if (!explanation) return;
                  playSolutionOnBoard(
                    explanation.solutionBaseFen,
                    explanation.solutionUci,
                    explanation.solutionSan,
                  );
                }}
                onStartPreview={handleStartLinePreview}
                onPrevPreview={() =>
                  setLinePreview((prev) =>
                    prev && prev.step > 0
                      ? { ...prev, step: prev.step - 1 }
                      : prev,
                  )
                }
                onNextPreview={() =>
                  setLinePreview((prev) =>
                    prev && prev.step < prev.fens.length - 1
                      ? { ...prev, step: prev.step + 1 }
                      : prev,
                  )
                }
                onSelectPreviewStep={(step) =>
                  setLinePreview((prev) => (prev ? { ...prev, step } : prev))
                }
                onExitPreview={handleExitLinePreview}
                onSpeakExplanation={() => {
                  if (explanation) speakPuzzleText(explanation.spokenSummary);
                }}
                onNextPuzzle={handleNextPuzzle}
                onRetryPuzzle={handleRetryPuzzle}
                onAnalyzePosition={handleToggleAnalyze}
                onEditPosition={
                  onEditPosition ? () => onEditPosition(fen) : undefined
                }
              />
            )}

            {/* Run / Set complete summary card */}
            {phase === 'run-ended' && (
              <div id="puzzle-run-summary" className="puzzle-run-summary">
                <h3 className="puzzle-run-summary__title">
                  {config.mode === 'rush'
                    ? 'Time’s up!'
                    : config.mode === 'streak'
                      ? 'Streak complete'
                      : config.special === 'daily'
                        ? 'Daily puzzle complete'
                        : config.special === 'mistakes'
                          ? 'Mistakes review complete'
                          : 'Set complete'}
                </h3>

                <div className="puzzle-run-summary__stats">
                  {config.mode === 'rush' ? (
                    <>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Solved</span>
                        <span className="summary-stat__value">{rushScore}</span>
                      </div>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Best</span>
                        <span className="summary-stat__value">
                          {config.rushMinutes === 3
                            ? progress.bestRush[3]
                            : progress.bestRush[5]}
                        </span>
                      </div>
                    </>
                  ) : config.mode === 'streak' ? (
                    <>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Streak</span>
                        <span className="summary-stat__value">
                          {streakRunCount}
                        </span>
                      </div>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Best</span>
                        <span className="summary-stat__value">
                          {progress.bestStreak}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Solved</span>
                        <span className="summary-stat__value">
                          {sessionSolvedCount} / {sessionAttemptedCount}
                        </span>
                      </div>
                      <div className="summary-stat">
                        <span className="summary-stat__label">Rating</span>
                        <span className="summary-stat__value">
                          {progress.rating} (
                          {sessionRatingDelta >= 0
                            ? `+${sessionRatingDelta}`
                            : sessionRatingDelta}
                          )
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="puzzle-run-summary__actions">
                  <button
                    id="puzzle-run-again-btn"
                    type="button"
                    className="btn btn--accent btn--sm"
                    onClick={() =>
                      onStartNewConfig(
                        config.special === 'daily'
                          ? { ...config, special: null, mode: 'practice' }
                          : { ...config },
                      )
                    }
                  >
                    <Icon name="replay" size={13} />
                    <span>
                      {config.special === 'daily'
                        ? 'Continue to Practice'
                        : 'Play again'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={onBackToPuzzleHome}
                  >
                    Back to Puzzles
                  </button>
                </div>
              </div>
            )}

            {phase === 'empty' && (
              <div className="puzzle-empty-card">
                <Icon name="target" size={18} />
                <strong>No puzzles match this filter</strong>
                <p>
                  {config.special === 'mistakes'
                    ? 'You have no missed puzzles queued right now.'
                    : 'Try choosing "Any theme" or a different difficulty level.'}
                </p>
                <button
                  type="button"
                  className="btn btn--accent btn--sm"
                  onClick={onBackToPuzzleHome}
                >
                  Back to Puzzles
                </button>
              </div>
            )}

            {phase === 'error' && (
              <div className="puzzle-error-panel" role="alert">
                <Icon name="alert" size={16} />
                <div className="puzzle-error-panel__body">
                  <strong>Could not load puzzle</strong>
                  <p>{loadError ?? 'Please try again.'}</p>
                </div>
                <button
                  type="button"
                  className="btn btn--accent btn--xs"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'settings',
        render: () => (
          <div className="settings-panel">
            <PuzzleSettingsSection
              idPrefix="puzzle-side-settings"
              settings={puzzleSettings}
              onUpdateSettings={handleUpdatePuzzleSettings}
              showVoiceToggle
              onAfterResetProgress={() => {
                const fresh = loadPuzzleProgress();
                progressRef.current = fresh;
                setProgress(fresh);
              }}
            />
          </div>
        ),
      },
    ],
    [
      analyzeBestInfo,
      analyzeBestLoading,
      coachSettings.movesAhead,
      config,
      currentPuzzle,
      explanation,
      feedbackBanner.text,
      feedbackBanner.tone,
      fen,
      finishedSummary,
      handleAnalyzeBestMove,
      handleExitLinePreview,
      handleNextPuzzle,
      handleRequestHint,
      handleRetryPuzzle,
      handleStartLinePreview,
      handleToggleAnalyze,
      handleUpdatePuzzleSettings,
      hintLevel,
      hintText,
      isAnalyzing,
      isPlayingLineOnBoard,
      linePreview,
      loadError,
      onBackToPuzzleHome,
      onEditPosition,
      onStartNewConfig,
      phase,
      playSolutionOnBoard,
      progress.bestRush,
      progress.bestStreak,
      progress.rating,
      puzzleSettings,
      puzzleVoiceEnabled,
      reshuffleNotice,
      rushPaused,
      rushPenaltyNonce,
      rushRemainingSec,
      rushScore,
      sessionAttemptedCount,
      sessionRatingDelta,
      sessionSolvedCount,
      solverColor,
      speakPuzzleText,
      streakRunCount,
      themesRevealed,
      wrongAttempts,
    ],
  );

  return (
    <div className="app-shell app-shell--puzzles">
      {/* Puzzle Screen Header */}
      <header className="app-header">
        <div className="app-header__left">
          <button
            id="header-home-btn"
            type="button"
            className="header-btn header-btn--home"
            onClick={() => requestLeave('home')}
            title="Home"
          >
            <Icon name="home" size={14} />
            <span className="header-btn__label">Home</span>
          </button>

          <button
            id="header-puzzles-back-btn"
            type="button"
            className="header-btn header-btn--active"
            onClick={() => requestLeave('puzzles')}
            title="Puzzle setup and stats"
          >
            <Icon name="target" size={14} />
            <span className="header-btn__label">Puzzles</span>
          </button>

          <div className="status-chip" role="status" aria-live="polite">
            <span className="status-chip__text">{modeHeaderLabel}</span>
          </div>

          <span id="puzzle-header-rating" className="header-meta-pill">
            Rating {progress.rating}
          </span>
        </div>

        <div className="app-header__right">
          <button
            id="puzzle-voice-btn"
            type="button"
            className={`header-icon-btn ${
              !puzzleVoiceEnabled ? 'header-icon-btn--muted' : ''
            }`}
            aria-pressed={!puzzleVoiceEnabled}
            aria-label={
              puzzleVoiceEnabled
                ? 'Mute coach voice (Puzzles)'
                : 'Unmute coach voice (Puzzles)'
            }
            title={
              puzzleVoiceEnabled
                ? 'Mute puzzle voice (M)'
                : 'Unmute puzzle voice (M)'
            }
            onClick={togglePuzzleVoice}
          >
            <Icon
              name={puzzleVoiceEnabled ? 'volumeOn' : 'volumeOff'}
              size={15}
            />
          </button>

          <button
            id="puzzle-sound-btn"
            type="button"
            className={`header-icon-btn ${
              soundMuted ? 'header-icon-btn--muted' : ''
            }`}
            aria-pressed={soundMuted}
            aria-label={
              soundMuted ? 'Unmute sound effects' : 'Mute sound effects'
            }
            title={soundMuted ? 'Sound effects OFF' : 'Sound effects ON'}
            onClick={handleToggleMasterSound}
          >
            <Icon name={soundMuted ? 'micOff' : 'zap'} size={15} />
          </button>

          <button
            id="header-shortcuts-btn"
            type="button"
            className="header-icon-btn"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={onOpenShortcuts}
          >
            <Icon name="help" size={15} />
          </button>

          <button
            type="button"
            className="header-icon-btn"
            aria-label={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
            title={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
            onClick={onToggleTheme}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
          </button>
        </div>
      </header>

      {/* Main 2-column Desktop Workspace (Board left, Coach/Settings right) */}
      <main className="workspace workspace--puzzles">
        <section
          className={`board-column ${
            mobilePane === 'board' ? 'mobile-pane--active' : ''
          }`}
          aria-label="Puzzle board"
        >
          <div ref={boardStageRef} className="board-stage board-stage--no-eval">
            <Board
              fen={activeBoardFen}
              boardOrientation={boardOrientation}
              boardSizePx={boardSizePx}
              isInteractive={boardInteractive}
              lastMove={lastMove}
              checkedKingSquare={checkedKingSquare}
              selectedSquare={selectedSquare}
              legalTargets={legalTargets}
              badgeSquare={badgeSquare}
              badgeClass={badgeClass}
              arrows={[]}
              hintFromSquare={hintFromSquare}
              lessonStep={activeLessonStep}
              lessonStepIndex={0}
              lessonTotalSteps={1}
              isLessonSpeaking={false}
              showLessonBubble={
                coachSettings.showBoardBubble &&
                Boolean(activeLessonStep?.text)
              }
              showBadgeWithOverlay
              isCoachPreviewActive={
                Boolean(linePreview) || isPlayingLineOnBoard
              }
              onExitCoachPreview={() => {
                setLinePreview(null);
                clearAllTimers();
                setSolutionPlaybackStep(null);
                setIsPlayingLineOnBoard(false);
              }}
              canDragPiece={canDragPiece}
              onPieceDrop={handlePieceDrop}
              onPieceDragStart={handlePieceDragStart}
              onSquareClick={handleSquareClick}
            />
          </div>

          {/* Controls row under the board */}
          <div
            className="board-controls puzzle-board-controls"
            role="toolbar"
            aria-label="Puzzle controls"
          >
            <button
              id="puzzle-hint-btn"
              type="button"
              className="ctrl-btn"
              disabled={phase !== 'solving' || hintLevel >= 3}
              title="Progressive hint (H)"
              onClick={() => void handleRequestHint()}
            >
              <Icon name="lightbulb" size={14} />
              <span>Hint{hintLevel > 0 ? ` (${hintLevel}/3)` : ''}</span>
            </button>

            <button
              id="puzzle-solution-btn"
              type="button"
              className="ctrl-btn"
              disabled={phase !== 'solving'}
              title="Show solution (S)"
              onClick={handleShowSolution}
            >
              <Icon name="eye" size={14} />
              <span>Solution</span>
            </button>

            <button
              id="puzzle-skip-btn"
              type="button"
              className="ctrl-btn"
              disabled={phase !== 'solving' && phase !== 'setup-move'}
              title="Skip puzzle (no rating change)"
              onClick={handleSkipPuzzle}
            >
              <Icon name="skipForward" size={14} />
              <span>Skip</span>
            </button>

            <button
              id="puzzle-next-btn"
              type="button"
              className={`ctrl-btn ${
                phase === 'finished' ? 'ctrl-btn--accent' : ''
              }`}
              disabled={phase !== 'finished'}
              title="Next puzzle (N or Space)"
              onClick={handleNextPuzzle}
            >
              <Icon name="chevronRight" size={14} />
              <span>Next</span>
            </button>

            <button
              id="puzzle-retry-btn"
              type="button"
              className="ctrl-btn"
              disabled={!currentPuzzle || phase === 'loading'}
              title="Retry this puzzle (R)"
              onClick={handleRetryPuzzle}
            >
              <Icon name="replay" size={14} />
              <span>Retry</span>
            </button>

            <button
              id="puzzle-flip-btn"
              type="button"
              className="ctrl-btn"
              title="Flip board"
              onClick={() =>
                setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'))
              }
            >
              <Icon name="flip" size={14} />
              <span>Flip</span>
            </button>

            <button
              id="puzzle-analyze-btn"
              type="button"
              className={`ctrl-btn ${isAnalyzing ? 'ctrl-btn--active' : ''}`}
              disabled={phase !== 'finished'}
              title="Explore this position with Stockfish"
              onClick={handleToggleAnalyze}
            >
              <Icon name="compass" size={14} />
              <span>Analyze</span>
            </button>
          </div>
        </section>

        <aside
          className={`side-column side-column--single ${
            mobilePane !== 'board' ? 'mobile-pane--active' : ''
          }`}
          aria-label="Puzzle coach and settings"
        >
          <SidePanel
            tabs={sideTabs}
            activeTabId={activeSideTab}
            onSelectTab={(id) => {
              setActiveSideTab(id);
              if (id === 'settings') setMobilePane('settings');
              else setMobilePane('coach');
            }}
          />
        </aside>
      </main>

      {/* Mobile bottom tab bar (< 600px) */}
      <nav
        className="mobile-bottom-nav mobile-bottom-nav--three"
        aria-label="Mobile puzzle navigation"
      >
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobilePane === 'board' ? 'mobile-nav-btn--active' : ''
          }`}
          onClick={() => setMobilePane('board')}
        >
          <Icon name="target" size={16} />
          <span>Board</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobilePane === 'coach' ? 'mobile-nav-btn--active' : ''
          }`}
          onClick={() => {
            setActiveSideTab('coach');
            setMobilePane('coach');
          }}
        >
          <Icon name="coach" size={16} />
          <span>Coach</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobilePane === 'settings' ? 'mobile-nav-btn--active' : ''
          }`}
          onClick={() => {
            setActiveSideTab('settings');
            setMobilePane('settings');
          }}
        >
          <Icon name="settings" size={16} />
          <span>Settings</span>
        </button>
      </nav>

      {/* Promotion dialog */}
      <PromotionDialog
        pendingPromotion={pendingPromotion}
        onSelect={(piece) => {
          const pending = pendingPromotion;
          setPendingPromotion(null);
          if (pending) {
            void executePlayerMove(pending.from, pending.to, piece);
          }
        }}
        onCancel={() => setPendingPromotion(null)}
      />

      {/* Leave confirmation during active Timed Rush or Streak */}
      {leaveConfirmTarget !== null && (
        <ConfirmDialog
          title="End this puzzle run?"
          message="Your current rush or streak run is still in progress. Leave anyway?"
          confirmLabel="Yes, leave"
          cancelLabel="No, keep solving"
          onConfirm={() => {
            const target = leaveConfirmTarget;
            setLeaveConfirmTarget(null);
            sharedSpeaker.stop('puzzle');
            if (target === 'home') onGoHome();
            else onBackToPuzzleHome();
          }}
          onCancel={() => setLeaveConfirmTarget(null)}
        />
      )}
    </div>
  );
}
