import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { classifyMove } from '../analysis/classify';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import {
  buildBestMoveAdvice,
  computeAverageAccuracy,
} from '../coach/explain';
import {
  cancelActiveLineExtension,
  extendLineLazily,
  summarizeSpokenLine,
  truncateLineAtLimitAndTerminal,
  type ExtendedLineResult,
} from '../coach/lineExtend';
import {
  loadCoachSettings,
  saveCoachSettings,
  type CoachSettings,
  type LessonLength,
  type ReviewCommentOn,
  type ReviewOpponentComments,
  type ReviewPacing,
} from '../coach/types';
import type { LinePreviewState } from '../coach/useCoach';
import { Engine } from '../engine/Engine';
import { formatApproxRating } from '../engine/strength';
import type { AnalysisLine, AnalyzeOptions, EngineEvaluation } from '../engine/types';
import type {
  BoardOrientation,
  LastMove,
  LegalTarget,
  MovePair,
  MoveRecord as GameMove,
} from '../game/types';
import type { SavedGame } from '../history/storage';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import { useGameHistory } from '../hooks/useGameHistory';
import {
  markPracticePositionSolved,
  normalizeFenForPractice,
  type PracticePosition,
} from '../stats/practiceQueue';
import {
  getReviewVoiceChannel,
  useVoiceChannels,
} from '../voice/voiceStore';
import {
  buildCoachSuggestionArrowDescriptor,
  buildPlayedMoveArrowDescriptor,
} from '../review/arrowDescriptors';
import {
  buildBestMoveHereResult,
  formatBestMoveSideLabel,
  inspectPositionForBestMove,
  lookupCachedLinesForFen,
  resolveBestMoveArrowForPly,
  type BestMoveTargetMode,
} from '../review/bestMoveHere';
import {
  buildTryBetterHint,
  judgeTryBetterAttempt,
  type TryBetterFeedback,
} from '../review/tryBetter';
import { useWalkthrough } from '../review/useWalkthrough';
import {
  buildGamePracticePositions,
  buildReviewMistakePlies,
  buildReviewTimelinePoints,
  buildWalkthroughSteps,
  computeReviewSummaryMetrics,
  isReviewMistakeClass,
  parseSavedGameMoves,
  type ReviewTimelinePoint,
} from '../review/walkthrough';
import {
  deriveReviewOverlays,
  type ReviewBoardViewFilter,
} from '../review/walkthroughState';
import { Board } from './Board';
import { CapturedPieces } from './CapturedPieces';
import { EvalBar } from './EvalBar';
import { Icon } from './Icons';
import { MoveCard } from './MoveCard';
import { MoveList } from './MoveList';
import { MovesAheadSetting } from './MovesAheadSetting';
import { PromotionDialog } from './PromotionDialog';
import { ReviewArrowLegend } from './ReviewArrowLegend';
import { ReviewControls } from './ReviewControls';
import { SidePanel, type SideTabDefinition } from './SidePanel';
import { Timeline } from './Timeline';
import { TryBetterBanner } from './TryBetterBanner';

type MobileTabId = 'coach' | 'moves' | 'settings';

const ANALYSIS_DEPTH = 14;
const ANALYSIS_TIMEOUT_MS = 5000;
const EVAL_CAP_CP = 600;

const PIECE_MAT_VAL: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function computeCapturedUpToPly(moves: GameMove[], ply: number) {
  const byWhite: PieceSymbol[] = [];
  const byBlack: PieceSymbol[] = [];
  let whiteSum = 0;
  let blackSum = 0;

  for (let i = 0; i < Math.min(ply, moves.length); i += 1) {
    const mv = moves[i];
    if (!mv.captured) continue;
    if (mv.color === 'w') {
      byWhite.push(mv.captured);
      whiteSum += PIECE_MAT_VAL[mv.captured] ?? 0;
    } else {
      byBlack.push(mv.captured);
      blackSum += PIECE_MAT_VAL[mv.captured] ?? 0;
    }
  }

  return {
    byWhite,
    byBlack,
    materialAdvantage: whiteSum - blackSum,
  };
}

function ReviewEvalGraph({
  points,
  activePly,
  onJumpToPly,
}: {
  points: ReviewTimelinePoint[];
  activePly: number;
  onJumpToPly: (ply: number) => void;
}) {
  const width = 320;
  const height = 84;
  const padX = 8;
  const padY = 8;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const midY = padY + innerH / 2;

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const denom = Math.max(1, points.length - 1);
    return points.map((pt, idx) => {
      const clamped = Math.max(
        -EVAL_CAP_CP,
        Math.min(EVAL_CAP_CP, pt.perspectiveCp),
      );
      const x = padX + (idx / denom) * innerW;
      const y = midY - (clamped / EVAL_CAP_CP) * (innerH / 2);
      return { pt, x, y };
    });
  }, [innerH, innerW, midY, points]);

  if (coords.length === 0) return null;

  const linePath = coords
    .map(
      (c, idx) =>
        `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`,
    )
    .join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${midY.toFixed(1)} L${coords[0].x.toFixed(1)},${midY.toFixed(1)} Z`;

  return (
    <div className="match-eval-graph" aria-label="Game evaluation graph">
      <div className="match-eval-graph__head">
        <span className="watch-card-title">Eval graph</span>
        <span className="match-eval-graph__hint">Click any dot to jump</span>
      </div>
      <svg
        className="match-eval-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Evaluation curve"
      >
        <line
          x1={padX}
          y1={midY}
          x2={width - padX}
          y2={midY}
          stroke="var(--border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <path d={areaPath} fill="var(--accent-subtle)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {coords.map(({ pt, x, y }) => {
          const isCurrent = pt.ply === activePly;
          if (!pt.isMistake && !isCurrent && !pt.isTurningPoint) return null;
          const color = pt.moveClass
            ? `var(--class-${pt.moveClass})`
            : 'var(--accent)';
          return (
            <circle
              key={pt.ply}
              cx={x}
              cy={y}
              r={isCurrent ? 4.4 : 3.2}
              fill={color}
              stroke="var(--bg-surface)"
              strokeWidth="1.2"
              style={{ cursor: 'pointer' }}
              onClick={() => onJumpToPly(pt.ply)}
            />
          );
        })}
      </svg>
    </div>
  );
}

interface TryBetterState {
  record: ClassifiedMoveRecord;
  attemptFen: string;
  selectedSquare: Square | null;
  pendingPromotion: { from: Square; to: Square; color: Color } | null;
  isJudging: boolean;
  feedback: TryBetterFeedback | null;
  hintLevel: 0 | 1 | 2 | 3;
  showingEngineAnswer: boolean;
}

interface BestMoveOverlayState {
  forPly: number;
  mode: BestMoveTargetMode;
  targetFen: string;
  replacedMoveSan: string | null;
  status: 'loading' | 'ready' | 'error';
  lines: AnalysisLine[];
  error: string | null;
}

export interface ReviewScreenProps {
  savedGame: SavedGame;
  autoAnalyze?: boolean;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onExitReview: () => void;
  onStartPracticeFromGame: (positions: PracticePosition[]) => void;
  onStartNewGame: () => void;
  onEditPosition?: (fen: string) => void;
  onGamesChanged: () => void;
}

export function ReviewScreen({
  savedGame,
  autoAnalyze = false,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onExitReview,
  onStartPracticeFromGame,
  onStartNewGame,
  onEditPosition,
  onGamesChanged,
}: ReviewScreenProps) {
  const isWatch = savedGame.mode === 'watch';
  const isImported = savedGame.mode === 'imported';
  const isCustomBoth = savedGame.mode === 'custom-both';
  const isImportedNeither =
    isImported && savedGame.importMeta?.sideChoice === 'neither';
  const isStudyBothSides = isWatch || isImportedNeither || isCustomBoth;
  const isFastTimeControl =
    isImported &&
    (savedGame.importMeta?.timeClass === 'bullet' ||
      savedGame.importMeta?.timeClass === 'blitz');
  // All review speech uses the independent 'review' channel exclusively.
  const voiceChannel = getReviewVoiceChannel();
  const {
    reviewVoiceEnabled,
    setReviewVoiceEnabled,
    toggleReviewVoice,
  } = useVoiceChannels();

  const gameHistory = useGameHistory();
  const { updateGameAnalysis, refreshFromStorage } = gameHistory;

  const parsed = useMemo(() => parseSavedGameMoves(savedGame), [savedGame]);
  const { history, fensByPly } = parsed;
  const totalPlies = history.length;

  const [coachSettings, setCoachSettings] = useState<CoachSettings>(() =>
    loadCoachSettings(),
  );
  const updateCoachSettings = useCallback((patch: Partial<CoachSettings>) => {
    setCoachSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCoachSettings(next);
      return next;
    });
  }, []);

  const [recordsByPly, setRecordsByPly] = useState<
    Record<number, ClassifiedMoveRecord>
  >(() => {
    const map: Record<number, ClassifiedMoveRecord> = {};
    for (const rec of savedGame.moveRecords) {
      map[rec.ply] = rec;
    }
    return map;
  });

  const [viewIndex, setViewIndex] = useState<number>(0);
  const [boardViewFilter, setBoardViewFilter] =
    useState<ReviewBoardViewFilter>('game');
  const [filterOverridesWalkthrough, setFilterOverridesWalkthrough] =
    useState(false);
  const [boardOrientation, setBoardOrientation] = useState<BoardOrientation>(
    isStudyBothSides ? 'white' : savedGame.playerColor === 'b' ? 'black' : 'white',
  );
  const [activeSideTab, setActiveSideTab] = useState<string>('coach');
  const [mobileTab, setMobileTab] = useState<MobileTabId>('coach');
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);
  const [bestMovePreview, setBestMovePreview] =
    useState<LinePreviewState | null>(null);
  const [bestMoveState, setBestMoveState] =
    useState<BestMoveOverlayState | null>(null);
  const [extendedByPly, setExtendedByPly] = useState<
    Record<number, { targetPlies: number; result: ExtendedLineResult }>
  >({});
  const [extendedBestByKey, setExtendedBestByKey] = useState<
    Record<string, ExtendedLineResult>
  >({});
  const [extendingKey, setExtendingKey] = useState<string | null>(null);
  const [extendingBestKey, setExtendingBestKey] = useState<string | null>(null);
  const [tryBetter, setTryBetter] = useState<TryBetterState | null>(null);
  const [solvedMap, setSolvedMap] = useState(() => gameHistory.solvedPractice);

  // Background analysis state for games missing MoveRecords
  const [isAnalyzingMissing, setIsAnalyzingMissing] = useState(false);
  const [analyzeDoneCount, setAnalyzeDoneCount] = useState(0);
  const [analyzeTotalCount, setAnalyzeTotalCount] = useState(0);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState<number>(480);

  // Lazy single dedicated Stockfish worker (spawned ONLY if needed, destroyed on unmount)
  const engineRef = useRef<Engine | null>(null);
  const engineInitRef = useRef<Promise<Engine | null> | null>(null);
  const unmountedRef = useRef(false);
  const analysisCancelRef = useRef(0);
  const bestMoveJobIdRef = useRef(0);

  const ensureEngine = useCallback(async (): Promise<Engine | null> => {
    if (unmountedRef.current) return null;
    if (engineRef.current) return engineRef.current;
    if (engineInitRef.current) return engineInitRef.current;

    const promise = (async () => {
      const eng = new Engine();
      try {
        await eng.init();
        if (unmountedRef.current) {
          eng.destroy();
          return null;
        }
        eng.setSkillLevel(20);
        engineRef.current = eng;
        return eng;
      } catch (err: unknown) {
        eng.destroy();
        if (!unmountedRef.current) {
          setAnalysisError(
            err instanceof Error
              ? err.message
              : 'Unable to load Stockfish analysis engine.',
          );
        }
        return null;
      } finally {
        engineInitRef.current = null;
      }
    })();

    engineInitRef.current = promise;
    return promise;
  }, []);

  const analyzeFen = useCallback(
    async (
      fen: string,
      options?: AnalyzeOptions,
    ): Promise<AnalysisLine[] | null> => {
      const depth = options?.depth ?? (coachSettings.analysisDepth || ANALYSIS_DEPTH);
      const multiPV = options?.multiPV ?? 3;
      const cached = getCachedFenAnalysis(fen, depth, multiPV);
      if (cached) return cached;

      const eng = await ensureEngine();
      if (!eng || unmountedRef.current) return null;
      const lines = await eng.analyze(fen, {
        depth,
        multiPV,
        timeoutMs: options?.timeoutMs ?? ANALYSIS_TIMEOUT_MS,
      });
      if (lines && lines.length > 0) {
        setCachedFenAnalysis(fen, depth, multiPV, lines);
      }
      return lines;
    },
    [coachSettings.analysisDepth, ensureEngine],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      analysisCancelRef.current += 1;
      bestMoveJobIdRef.current += 1;
      cancelActiveLineExtension();
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, []);

  // Measure board stage cleanly so desktop never scrolls
  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const computeSize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const evalAllowance = 34;
      const availW = Math.max(200, stage.clientWidth - evalAllowance);

      if (vw < 600) {
        const maxBoardH = Math.max(200, Math.floor(vh * 0.36));
        setBoardSizePx(Math.floor(Math.min(availW, maxBoardH)));
      } else if (vw < 900) {
        const maxBoardH = Math.max(220, Math.floor(vh * 0.4));
        setBoardSizePx(Math.floor(Math.min(availW, maxBoardH)));
      } else {
        const availH = Math.max(240, stage.clientHeight);
        setBoardSizePx(Math.floor(Math.min(availW, availH)));
      }
    };

    let rafId: number | null = null;
    const scheduleCompute = () => {
      computeSize();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        computeSize();
      });
    };

    scheduleCompute();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', scheduleCompute);
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', scheduleCompute);
      };
    }

    const observer = new ResizeObserver(scheduleCompute);
    observer.observe(stage);
    window.addEventListener('resize', scheduleCompute);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', scheduleCompute);
    };
  }, []);

  // Identify missing moves (both sides for Watch / Imported, player side for local Play)
  const missingMoves = useMemo(
    () =>
      history.filter((mv) => {
        if (!isStudyBothSides && !isImported && mv.color !== savedGame.playerColor) {
          return false;
        }
        return !recordsByPly[mv.ply];
      }),
    [history, isImported, isStudyBothSides, recordsByPly, savedGame.playerColor],
  );

  const runAnalyzeMissing = useCallback(async () => {
    if (isAnalyzingMissing || missingMoves.length === 0) return;
    const jobId = ++analysisCancelRef.current;
    setAnalysisError(null);
    setIsAnalyzingMissing(true);
    setAnalyzeDoneCount(0);
    setAnalyzeTotalCount(missingMoves.length);

    const eng = await ensureEngine();
    if (!eng || unmountedRef.current || analysisCancelRef.current !== jobId) {
      setIsAnalyzingMissing(false);
      return;
    }

    const updatedMap: Record<number, ClassifiedMoveRecord> = {
      ...recordsByPly,
    };

    const targetDepth = coachSettings.analysisDepth || ANALYSIS_DEPTH;

    for (let i = 0; i < missingMoves.length; i += 1) {
      if (unmountedRef.current || analysisCancelRef.current !== jobId) break;
      const mv = missingMoves[i];

      try {
        const linesBefore =
          getCachedFenAnalysis(mv.fenBefore, targetDepth, 3) ??
          (await eng.analyze(mv.fenBefore, {
            depth: targetDepth,
            multiPV: 3,
            timeoutMs: ANALYSIS_TIMEOUT_MS,
          }));
        if (unmountedRef.current || analysisCancelRef.current !== jobId) break;
        if (!linesBefore || linesBefore.length === 0) {
          setAnalyzeDoneCount(i + 1);
          continue;
        }
        setCachedFenAnalysis(mv.fenBefore, targetDepth, 3, linesBefore);

        const chessAfter = new Chess(mv.fenAfter);
        const terminalAfter =
          chessAfter.isCheckmate() || chessAfter.isDraw();
        const linesAfter = terminalAfter
          ? []
          : (getCachedFenAnalysis(mv.fenAfter, targetDepth, 1) ??
            (await eng.analyze(mv.fenAfter, {
              depth: targetDepth,
              multiPV: 1,
              timeoutMs: ANALYSIS_TIMEOUT_MS,
            })) ??
            []);
        if (linesAfter.length > 0) {
          setCachedFenAnalysis(mv.fenAfter, targetDepth, 1, linesAfter);
        }
        if (unmountedRef.current || analysisCancelRef.current !== jobId) break;

        const rec = classifyMove({
          ply: mv.ply,
          san: mv.san,
          uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
          color: mv.color,
          fenBefore: mv.fenBefore,
          fenAfter: mv.fenAfter,
          linesBefore,
          linesAfter,
        });
        if (rec) {
          updatedMap[rec.ply] = rec;
          setRecordsByPly((prev) => ({ ...prev, [rec.ply]: rec }));
        }
      } catch {
        // Skip failed ply and continue
      }

      setAnalyzeDoneCount(i + 1);
    }

    if (!unmountedRef.current && analysisCancelRef.current === jobId) {
      const allRecords = Object.values(updatedMap).sort(
        (a, b) => a.ply - b.ply,
      );
      const relevant = allRecords.filter((r) =>
        isStudyBothSides ? true : r.color === savedGame.playerColor,
      );
      if (allRecords.length > 0) {
        updateGameAnalysis(
          savedGame.id,
          isImported || isStudyBothSides ? allRecords : relevant,
          computeAverageAccuracy(relevant),
        );
        onGamesChanged();
      }
      setIsAnalyzingMissing(false);
    }
  }, [
    coachSettings.analysisDepth,
    ensureEngine,
    isAnalyzingMissing,
    isImported,
    isStudyBothSides,
    missingMoves,
    onGamesChanged,
    recordsByPly,
    savedGame.id,
    savedGame.playerColor,
    updateGameAnalysis,
  ]);

  // Auto-run analysis if opened via "Analyze now" on a game missing records
  const didAutoAnalyzeRef = useRef(false);
  useEffect(() => {
    if (autoAnalyze && !didAutoAnalyzeRef.current && missingMoves.length > 0) {
      didAutoAnalyzeRef.current = true;
      void runAnalyzeMissing();
    }
  }, [autoAnalyze, missingMoves.length, runAnalyzeMissing]);

  const extendedLinesByPly = useMemo(() => {
    const out: Record<number, string[]> = {};
    for (const [plyStr, entry] of Object.entries(extendedByPly)) {
      if (entry.targetPlies === coachSettings.movesAhead) {
        out[Number(plyStr)] = entry.result.uci;
      }
    }
    return out;
  }, [coachSettings.movesAhead, extendedByPly]);

  const walkthroughSteps = useMemo(
    () =>
      buildWalkthroughSteps({
        savedGame,
        history,
        recordsByPly,
        style: coachSettings.style,
        movesAhead: coachSettings.movesAhead,
        lessonLength: coachSettings.lessonLength,
        commentOn: coachSettings.reviewCommentOn,
        explainOpponent: coachSettings.reviewExplainOpponent,
        extendedLinesByPly,
      }),
    [
      coachSettings.lessonLength,
      coachSettings.movesAhead,
      coachSettings.reviewCommentOn,
      coachSettings.reviewExplainOpponent,
      coachSettings.style,
      extendedLinesByPly,
      history,
      recordsByPly,
      savedGame,
    ],
  );

  const handleSyncPlyFromWalkthrough = useCallback((ply: number) => {
    bestMoveJobIdRef.current += 1;
    setLinePreview(null);
    setBestMovePreview(null);
    setTryBetter(null);
    setBestMoveState(null);
    setFilterOverridesWalkthrough(false);
    setViewIndex(ply);
  }, []);

  const walkthrough = useWalkthrough({
    steps: walkthroughSteps,
    voiceChannel,
    coachSettings,
    pacing: coachSettings.reviewPacing,
    onSyncPly: handleSyncPlyFromWalkthrough,
  });

  const timelinePoints = useMemo(
    () =>
      buildReviewTimelinePoints(
        history,
        recordsByPly,
        savedGame.playerColor,
        isStudyBothSides,
      ),
    [history, isStudyBothSides, recordsByPly, savedGame.playerColor],
  );

  const mistakePlies = useMemo(
    () =>
      buildReviewMistakePlies(
        history,
        recordsByPly,
        savedGame.playerColor,
        isStudyBothSides,
      ),
    [history, isStudyBothSides, recordsByPly, savedGame.playerColor],
  );

  const summaryMetrics = useMemo(
    () =>
      computeReviewSummaryMetrics(
        history,
        recordsByPly,
        savedGame.playerColor,
        isStudyBothSides,
      ),
    [history, isStudyBothSides, recordsByPly, savedGame.playerColor],
  );

  const activeMove = viewIndex > 0 ? (history[viewIndex - 1] ?? null) : null;
  const activeRecord = activeMove ? (recordsByPly[activeMove.ply] ?? null) : null;

  const activeExtendKey = activeRecord
    ? `${activeRecord.ply}|${coachSettings.movesAhead}`
    : null;
  const needsActiveExtension =
    Boolean(activeRecord) &&
    !isAnalyzingMissing &&
    !tryBetter &&
    (activeRecord?.topLines[0]?.pv.length ?? 0) > 0 &&
    (activeRecord?.topLines[0]?.pv.length ?? 0) < coachSettings.movesAhead &&
    extendedByPly[activeRecord!.ply]?.targetPlies !== coachSettings.movesAhead;

  // Lazy line extension for the selected move when movesAhead > cached PV length
  useEffect(() => {
    if (!needsActiveExtension || !activeRecord || !activeExtendKey) {
      return;
    }
    const basePv = activeRecord.topLines[0]?.pv ?? [];
    const targetPlies = coachSettings.movesAhead;
    const key = activeExtendKey;

    let cancelled = false;
    const controller = new AbortController();

    void Promise.resolve().then(() => {
      if (!cancelled) setExtendingKey(key);
    });

    void extendLineLazily({
      baseFen: activeRecord.fenBefore,
      initialPvUci: basePv,
      targetPlies,
      perspectiveColor: activeRecord.color,
      analyzeFen,
      signal: controller.signal,
    }).then((res) => {
      if (cancelled) return;
      setExtendingKey((curr) => (curr === key ? null : curr));
      if (res) {
        setExtendedByPly((prev) => ({
          ...prev,
          [activeRecord.ply]: { targetPlies, result: res },
        }));
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      cancelActiveLineExtension();
    };
  }, [
    activeExtendKey,
    activeRecord,
    analyzeFen,
    coachSettings.movesAhead,
    needsActiveExtension,
  ]);

  const isExtendingLine =
    needsActiveExtension && extendingKey === activeExtendKey;

  const activeExtendedResult =
    activeRecord &&
    extendedByPly[activeRecord.ply]?.targetPlies === coachSettings.movesAhead
      ? extendedByPly[activeRecord.ply].result
      : null;

  const activeDisplayLine = useMemo(() => {
    if (!activeRecord) {
      return {
        uci: [] as string[],
        san: [] as string[],
        fens: [] as string[],
        summary: '',
        fullReadText: '',
      };
    }
    const rawPv =
      activeExtendedResult?.uci && activeExtendedResult.uci.length > 0
        ? activeExtendedResult.uci
        : (activeRecord.topLines[0]?.pv ?? []);

    if (rawPv.length === 0) {
      return {
        uci: [] as string[],
        san: activeRecord.bestLineSan.slice(0, coachSettings.movesAhead),
        fens: [] as string[],
        summary: '',
        fullReadText: '',
      };
    }

    const truncated = truncateLineAtLimitAndTerminal(
      activeRecord.fenBefore,
      rawPv,
      coachSettings.movesAhead,
    );
    const advice =
      activeRecord.topLines.length > 0
        ? buildBestMoveAdvice({
            fen: activeRecord.fenBefore,
            playerColor: activeRecord.color,
            lines: activeRecord.topLines,
            threat: null,
            style: coachSettings.style,
            movesAhead: coachSettings.movesAhead,
            overrideLineUci: truncated.uci,
          })
        : null;
    const spoken = summarizeSpokenLine({
      baseFen: activeRecord.fenBefore,
      lineUci: truncated.uci,
      perspectiveColor: activeRecord.color,
      targetPlies: coachSettings.movesAhead,
      finalEvalCp: activeExtendedResult?.finalEvalCp ?? activeRecord.evalBeforeCp,
      finalMate: activeExtendedResult?.finalMate ?? activeRecord.mateBefore,
    });

    return {
      uci: truncated.uci,
      san: truncated.san,
      fens: truncated.fens,
      summary: truncated.terminationNote ?? advice?.lineSummary ?? spoken.spokenSummary,
      fullReadText: spoken.fullReadText,
    };
  }, [
    activeExtendedResult,
    activeRecord,
    coachSettings.movesAhead,
    coachSettings.style,
  ]);

  // Active best-move overlay is derived strictly for the current viewIndex so
  // navigating to another ply NEVER leaves a stale best-move arrow behind.
  const activeBestMoveState =
    bestMoveState && bestMoveState.forPly === viewIndex ? bestMoveState : null;

  const currentBaseFen = fensByPly[viewIndex] ?? fensByPly[0];
  const currentBoardTargetFen =
    walkthrough.activeLessonStep?.previewFen ?? currentBaseFen;

  const currentPositionStatus = useMemo(
    () =>
      inspectPositionForBestMove(currentBoardTargetFen, viewIndex, 'current'),
    [currentBoardTargetFen, viewIndex],
  );

  const bestMoveHereLabel = useMemo(
    () =>
      formatBestMoveSideLabel({
        sideToMove: currentPositionStatus.turn,
        playerColor: savedGame.playerColor,
        isStudyBothSides,
        mode: 'current',
      }),
    [currentPositionStatus.turn, isStudyBothSides, savedGame.playerColor],
  );

  const canSuggestBestInstead = Boolean(
    activeMove &&
      activeRecord &&
      isReviewMistakeClass(activeRecord) &&
      inspectPositionForBestMove(
        activeRecord.fenBefore,
        activeMove.ply,
        'instead',
      ).canSuggest,
  );

  const bestMoveExtendKey =
    activeBestMoveState?.status === 'ready'
      ? `${activeBestMoveState.targetFen}|${coachSettings.movesAhead}`
      : null;

  const activeBestMoveExtended = bestMoveExtendKey
    ? (extendedBestByKey[bestMoveExtendKey] ?? null)
    : null;

  const bestMoveResult = useMemo(() => {
    if (!activeBestMoveState || activeBestMoveState.status !== 'ready') {
      return null;
    }
    return buildBestMoveHereResult({
      targetFen: activeBestMoveState.targetFen,
      targetPly: activeBestMoveState.forPly,
      mode: activeBestMoveState.mode,
      lines: activeBestMoveState.lines,
      style: coachSettings.style,
      movesAhead: coachSettings.movesAhead,
      playerColor: savedGame.playerColor,
      isStudyBothSides,
      replacedMoveSan: activeBestMoveState.replacedMoveSan,
      overrideLineUci: activeBestMoveExtended?.uci,
    });
  }, [
    activeBestMoveExtended?.uci,
    activeBestMoveState,
    coachSettings.movesAhead,
    coachSettings.style,
    isStudyBothSides,
    savedGame.playerColor,
  ]);

  // Lazy line extension for Best Move Here when movesAhead > cached PV length
  const needsBestMoveExtension =
    Boolean(activeBestMoveState?.status === 'ready') &&
    !isAnalyzingMissing &&
    !tryBetter &&
    Boolean(bestMoveExtendKey) &&
    !activeBestMoveExtended &&
    (activeBestMoveState?.lines[0]?.pv.length ?? 0) > 0 &&
    (activeBestMoveState?.lines[0]?.pv.length ?? 0) < coachSettings.movesAhead;

  useEffect(() => {
    if (
      !needsBestMoveExtension ||
      !activeBestMoveState ||
      !bestMoveExtendKey
    ) {
      return;
    }
    const basePv = activeBestMoveState.lines[0]?.pv ?? [];
    const targetPlies = coachSettings.movesAhead;
    const key = bestMoveExtendKey;
    let sideToMove: Color = 'w';
    try {
      sideToMove = new Chess(activeBestMoveState.targetFen).turn();
    } catch {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void Promise.resolve().then(() => {
      if (!cancelled) setExtendingBestKey(key);
    });

    void extendLineLazily({
      baseFen: activeBestMoveState.targetFen,
      initialPvUci: basePv,
      targetPlies,
      perspectiveColor: sideToMove,
      analyzeFen,
      signal: controller.signal,
    }).then((res) => {
      if (cancelled) return;
      setExtendingBestKey((curr) => (curr === key ? null : curr));
      if (res) {
        setExtendedBestByKey((prev) => ({ ...prev, [key]: res }));
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      cancelActiveLineExtension();
    };
  }, [
    activeBestMoveState,
    analyzeFen,
    bestMoveExtendKey,
    coachSettings.movesAhead,
    needsBestMoveExtension,
  ]);

  const isExtendingBestMoveLine =
    needsBestMoveExtension && extendingBestKey === bestMoveExtendKey;

  const runBestMoveLookup = useCallback(
    (params: {
      forPly: number;
      mode: BestMoveTargetMode;
      targetFen: string;
      replacedMoveSan: string | null;
      fallbackLines?: AnalysisLine[];
    }) => {
      const { forPly, mode, targetFen, replacedMoveSan, fallbackLines } = params;
      const targetDepth = coachSettings.analysisDepth || ANALYSIS_DEPTH;

      // Instant lookup from record.topLines or shared per-FEN cache
      const cached =
        (fallbackLines && fallbackLines.length > 0 ? fallbackLines : null) ??
        lookupCachedLinesForFen(targetFen, recordsByPly, targetDepth);

      const jobId = ++bestMoveJobIdRef.current;
      setBestMovePreview(null);

      if (cached && cached.length > 0) {
        setCachedFenAnalysis(targetFen, targetDepth, cached.length, cached);
        setBestMoveState({
          forPly,
          mode,
          targetFen,
          replacedMoveSan,
          status: 'ready',
          lines: cached,
          error: null,
        });
        return;
      }

      setBestMoveState({
        forPly,
        mode,
        targetFen,
        replacedMoveSan,
        status: 'loading',
        lines: [],
        error: null,
      });

      void analyzeFen(targetFen, {
        depth: targetDepth,
        multiPV: 3,
        timeoutMs: ANALYSIS_TIMEOUT_MS,
      })
        .then((lines) => {
          if (unmountedRef.current || bestMoveJobIdRef.current !== jobId) return;
          if (!lines || lines.length === 0) {
            setBestMoveState({
              forPly,
              mode,
              targetFen,
              replacedMoveSan,
              status: 'error',
              lines: [],
              error: 'No engine suggestion available for this position.',
            });
            return;
          }
          setCachedFenAnalysis(targetFen, targetDepth, 3, lines);
          setBestMoveState({
            forPly,
            mode,
            targetFen,
            replacedMoveSan,
            status: 'ready',
            lines,
            error: null,
          });
        })
        .catch(() => {
          if (unmountedRef.current || bestMoveJobIdRef.current !== jobId) return;
          setBestMoveState({
            forPly,
            mode,
            targetFen,
            replacedMoveSan,
            status: 'error',
            lines: [],
            error: 'Could not analyze this position right now.',
          });
        });
    },
    [analyzeFen, coachSettings.analysisDepth, recordsByPly],
  );

  const handleRequestBestMoveHere = useCallback(() => {
    if (!currentPositionStatus.canSuggest || tryBetter) return;
    setLinePreview(null);
    setFilterOverridesWalkthrough(false);
    runBestMoveLookup({
      forPly: viewIndex,
      mode: 'current',
      targetFen: currentBoardTargetFen,
      replacedMoveSan: null,
    });
  }, [
    currentBoardTargetFen,
    currentPositionStatus.canSuggest,
    runBestMoveLookup,
    tryBetter,
    viewIndex,
  ]);

  const handleRequestBestInstead = useCallback(() => {
    if (!activeMove || !activeRecord || !canSuggestBestInstead || tryBetter) {
      return;
    }
    setLinePreview(null);
    setFilterOverridesWalkthrough(false);
    runBestMoveLookup({
      forPly: viewIndex,
      mode: 'instead',
      targetFen: activeRecord.fenBefore,
      replacedMoveSan: activeMove.san,
      fallbackLines: activeRecord.topLines,
    });
  }, [
    activeMove,
    activeRecord,
    canSuggestBestInstead,
    runBestMoveLookup,
    tryBetter,
    viewIndex,
  ]);

  const handleChangeBoardViewFilter = useCallback(
    (next: ReviewBoardViewFilter) => {
      setBoardViewFilter(next);
      setFilterOverridesWalkthrough(true);
      if (next === 'game') {
        if (!coachSettings.alwaysShowBestMoveInReview) {
          bestMoveJobIdRef.current += 1;
          setBestMovePreview(null);
          setBestMoveState(null);
        }
        return;
      }
      // Switching to "Coach's idea": if no suggestion is active yet, load one right away
      if (!activeBestMoveState && !tryBetter) {
        if (canSuggestBestInstead && activeMove && activeRecord) {
          runBestMoveLookup({
            forPly: viewIndex,
            mode: 'instead',
            targetFen: activeRecord.fenBefore,
            replacedMoveSan: activeMove.san,
            fallbackLines: activeRecord.topLines,
          });
        } else if (currentPositionStatus.canSuggest) {
          runBestMoveLookup({
            forPly: viewIndex,
            mode: 'current',
            targetFen: currentBoardTargetFen,
            replacedMoveSan: null,
          });
        }
      }
    },
    [
      activeBestMoveState,
      activeMove,
      activeRecord,
      canSuggestBestInstead,
      coachSettings.alwaysShowBestMoveInReview,
      currentBoardTargetFen,
      currentPositionStatus.canSuggest,
      runBestMoveLookup,
      tryBetter,
      viewIndex,
    ],
  );

  const handleClearBestMoveHere = useCallback(() => {
    bestMoveJobIdRef.current += 1;
    setBestMovePreview(null);
    setBestMoveState(null);
  }, []);

  const handleToggleAlwaysShowBestMove = useCallback(() => {
    const nextValue = !coachSettings.alwaysShowBestMoveInReview;
    updateCoachSettings({ alwaysShowBestMoveInReview: nextValue });
    if (!nextValue) {
      bestMoveJobIdRef.current += 1;
      setBestMovePreview(null);
      setBestMoveState(null);
    }
  }, [coachSettings.alwaysShowBestMoveInReview, updateCoachSettings]);

  // Auto-show best move on every navigated position when "Always show the best move" is ON
  useEffect(() => {
    if (!coachSettings.alwaysShowBestMoveInReview) return;
    if (tryBetter || linePreview) return;
    if (!currentPositionStatus.canSuggest) return;
    if (activeBestMoveState) return;

    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || unmountedRef.current) return;
      runBestMoveLookup({
        forPly: viewIndex,
        mode: 'current',
        targetFen: currentBoardTargetFen,
        replacedMoveSan: null,
      });
    });

    return () => {
      cancelled = true;
      bestMoveJobIdRef.current += 1;
    };
  }, [
    activeBestMoveState,
    coachSettings.alwaysShowBestMoveInReview,
    currentBoardTargetFen,
    currentPositionStatus.canSuggest,
    linePreview,
    runBestMoveLookup,
    tryBetter,
    viewIndex,
  ]);

  // Best Move Here line preview controls
  const handleStartBestMovePreview = useCallback(() => {
    if (!bestMoveResult || bestMoveResult.lineFens.length <= 1) return;
    walkthrough.clearOverlayAndPause();
    setLinePreview(null);
    setBestMovePreview({
      baseFen: bestMoveResult.targetFen,
      fens: bestMoveResult.lineFens,
      lineSan: bestMoveResult.lineSan,
      step: 1,
    });
  }, [bestMoveResult, walkthrough]);

  const handlePrevBestMovePreview = useCallback(() => {
    setBestMovePreview((prev) =>
      prev ? { ...prev, step: Math.max(0, prev.step - 1) } : null,
    );
  }, []);

  const handleNextBestMovePreview = useCallback(() => {
    setBestMovePreview((prev) =>
      prev
        ? { ...prev, step: Math.min(prev.fens.length - 1, prev.step + 1) }
        : null,
    );
  }, []);

  const handleSelectBestMovePreviewStep = useCallback(
    (stepIndex: number) => {
      if (!bestMoveResult || bestMoveResult.lineFens.length <= 1) return;
      walkthrough.clearOverlayAndPause();
      setLinePreview(null);
      const clampedStep = Math.max(
        0,
        Math.min(bestMoveResult.lineFens.length - 1, stepIndex),
      );
      setBestMovePreview({
        baseFen: bestMoveResult.targetFen,
        fens: bestMoveResult.lineFens,
        lineSan: bestMoveResult.lineSan,
        step: clampedStep,
      });
    },
    [bestMoveResult, walkthrough],
  );

  const handleSpeakBestMove = useCallback(() => {
    if (!bestMoveResult) return;
    // Speaks via the game's voice channel without ever starting the walkthrough
    walkthrough.speakStandalone(bestMoveResult.spokenText);
  }, [bestMoveResult, walkthrough]);

  // Manual navigation helper: immediately clears walkthrough arrows/bubble,
  // stops speech, pauses walkthrough, cancels in-flight best-move analysis,
  // and clears transient overlays in the SAME render as the position change.
  const jumpToPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(totalPlies, ply));
      bestMoveJobIdRef.current += 1;
      walkthrough.clearOverlayAndPause();
      setLinePreview(null);
      setBestMovePreview(null);
      setTryBetter(null);
      setBestMoveState(null);
      setFilterOverridesWalkthrough(false);
      setBoardViewFilter('game');
      setViewIndex(clamped);
    },
    [totalPlies, walkthrough],
  );

  const prevMistakePly = useMemo(() => {
    for (let i = mistakePlies.length - 1; i >= 0; i -= 1) {
      if (mistakePlies[i] < viewIndex) return mistakePlies[i];
    }
    return null;
  }, [mistakePlies, viewIndex]);

  const nextMistakePly = useMemo(() => {
    for (let i = 0; i < mistakePlies.length; i += 1) {
      if (mistakePlies[i] > viewIndex) return mistakePlies[i];
    }
    return null;
  }, [mistakePlies, viewIndex]);

  const handlePrevMistake = useCallback(() => {
    if (prevMistakePly !== null) jumpToPly(prevMistakePly);
  }, [jumpToPly, prevMistakePly]);

  const handleNextMistake = useCallback(() => {
    if (nextMistakePly !== null) jumpToPly(nextMistakePly);
  }, [jumpToPly, nextMistakePly]);

  // Line preview controls inside Review
  const handleStartLinePreview = useCallback(() => {
    if (!activeRecord || activeDisplayLine.fens.length <= 1) return;
    walkthrough.clearOverlayAndPause();
    setBestMovePreview(null);
    setLinePreview({
      baseFen: activeRecord.fenBefore,
      fens: activeDisplayLine.fens,
      lineSan: activeDisplayLine.san,
      step: 1,
    });
  }, [activeDisplayLine.fens, activeDisplayLine.san, activeRecord, walkthrough]);

  const handlePrevPreview = useCallback(() => {
    setLinePreview((prev) =>
      prev ? { ...prev, step: Math.max(0, prev.step - 1) } : null,
    );
  }, []);

  const handleNextPreview = useCallback(() => {
    setLinePreview((prev) =>
      prev
        ? { ...prev, step: Math.min(prev.fens.length - 1, prev.step + 1) }
        : null,
    );
  }, []);

  const handleSelectPreviewStep = useCallback(
    (stepIndex: number) => {
      if (!activeRecord || activeDisplayLine.fens.length <= 1) return;
      walkthrough.clearOverlayAndPause();
      setBestMovePreview(null);
      const clampedStep = Math.max(
        0,
        Math.min(activeDisplayLine.fens.length - 1, stepIndex),
      );
      setLinePreview({
        baseFen: activeRecord.fenBefore,
        fens: activeDisplayLine.fens,
        lineSan: activeDisplayLine.san,
        step: clampedStep,
      });
    },
    [activeDisplayLine.fens, activeDisplayLine.san, activeRecord, walkthrough],
  );

  // "Try it yourself" handlers
  const handleStartTryBetter = useCallback(() => {
    if (!activeRecord) return;
    bestMoveJobIdRef.current += 1;
    walkthrough.clearOverlayAndPause();
    setLinePreview(null);
    setBestMovePreview(null);
    setBestMoveState(null);
    setTryBetter({
      record: activeRecord,
      attemptFen: activeRecord.fenBefore,
      selectedSquare: null,
      pendingPromotion: null,
      isJudging: false,
      feedback: null,
      hintLevel: 0,
      showingEngineAnswer: false,
    });
  }, [activeRecord, walkthrough]);

  const commitTryBetterMove = useCallback(
    async (
      from: Square,
      to: Square,
      promotion?: 'q' | 'r' | 'b' | 'n',
    ) => {
      if (!tryBetter) return;
      const record = tryBetter.record;
      const chess = new Chess(record.fenBefore);
      let played: ReturnType<Chess['move']>;
      try {
        played = chess.move({ from, to, promotion });
      } catch {
        return;
      }

      const afterFen = chess.fen();
      setTryBetter((prev) =>
        prev
          ? {
              ...prev,
              attemptFen: afterFen,
              selectedSquare: null,
              pendingPromotion: null,
              isJudging: true,
              feedback: null,
            }
          : null,
      );

      // Same mistake can be judged immediately without waiting for Stockfish
      const attemptUci = `${played.from}${played.to}${played.promotion ?? ''}`;
      if (attemptUci.toLowerCase() === record.uci.toLowerCase()) {
        const fb = judgeTryBetterAttempt({
          record,
          attemptFrom: from,
          attemptTo: to,
          attemptPromotion: promotion,
          linesBefore: record.topLines,
          linesAfter: [],
          style: coachSettings.style,
        });
        setTryBetter((prev) =>
          prev ? { ...prev, isJudging: false, feedback: fb } : null,
        );
        return;
      }

      const linesBefore =
        record.topLines.length > 0
          ? record.topLines
          : ((await analyzeFen(record.fenBefore, {
              depth: ANALYSIS_DEPTH,
              multiPV: 3,
              timeoutMs: ANALYSIS_TIMEOUT_MS,
            })) ?? []);

      const terminalAfter = chess.isCheckmate() || chess.isDraw();
      const linesAfter = terminalAfter
        ? []
        : ((await analyzeFen(afterFen, {
            depth: ANALYSIS_DEPTH,
            multiPV: 1,
            timeoutMs: ANALYSIS_TIMEOUT_MS,
          })) ?? []);

      if (unmountedRef.current) return;

      const fb = judgeTryBetterAttempt({
        record,
        attemptFrom: from,
        attemptTo: to,
        attemptPromotion: promotion,
        linesBefore,
        linesAfter,
        style: coachSettings.style,
      });

      if (fb.solved) {
        const updatedSolved = markPracticePositionSolved(
          record.fenBefore,
          fb.attemptSan,
        );
        setSolvedMap(updatedSolved);
        refreshFromStorage();
      }

      setTryBetter((prev) =>
        prev ? { ...prev, isJudging: false, feedback: fb } : null,
      );
    },
    [analyzeFen, coachSettings.style, refreshFromStorage, tryBetter],
  );

  const tryBetterLegalTargets = useMemo<LegalTarget[]>(() => {
    if (
      !tryBetter ||
      !tryBetter.selectedSquare ||
      tryBetter.isJudging ||
      tryBetter.attemptFen !== tryBetter.record.fenBefore
    ) {
      return [];
    }
    try {
      const chess = new Chess(tryBetter.record.fenBefore);
      const moves = chess.moves({
        square: tryBetter.selectedSquare,
        verbose: true,
      });
      return moves.map((m) => ({
        square: m.to as Square,
        isCapture: Boolean(m.captured),
      }));
    } catch {
      return [];
    }
  }, [tryBetter]);

  const handleTryCanDrag = useCallback(
    (square: Square | null): boolean => {
      if (
        !square ||
        !tryBetter ||
        tryBetter.isJudging ||
        tryBetter.attemptFen !== tryBetter.record.fenBefore
      ) {
        return false;
      }
      try {
        const chess = new Chess(tryBetter.record.fenBefore);
        const piece = chess.get(square);
        return Boolean(piece && piece.color === tryBetter.record.color);
      } catch {
        return false;
      }
    },
    [tryBetter],
  );

  const attemptBoardMove = useCallback(
    (from: Square, to: Square): boolean => {
      if (
        !tryBetter ||
        tryBetter.isJudging ||
        tryBetter.attemptFen !== tryBetter.record.fenBefore
      ) {
        return false;
      }
      try {
        const chess = new Chess(tryBetter.record.fenBefore);
        const legal = chess.moves({ square: from, verbose: true });
        const matching = legal.filter((m) => m.to === to);
        if (matching.length === 0) return false;
        if (matching.some((m) => m.promotion)) {
          setTryBetter((prev) =>
            prev
              ? {
                  ...prev,
                  selectedSquare: null,
                  pendingPromotion: {
                    from,
                    to,
                    color: tryBetter.record.color,
                  },
                }
              : null,
          );
          return true;
        }
        void commitTryBetterMove(from, to);
        return true;
      } catch {
        return false;
      }
    },
    [commitTryBetterMove, tryBetter],
  );

  const handleTryPieceDrop = useCallback(
    (source: Square, target: Square | null): boolean => {
      if (!target) return false;
      return attemptBoardMove(source, target);
    },
    [attemptBoardMove],
  );

  const handleTrySquareClick = useCallback(
    (square: Square) => {
      if (
        !tryBetter ||
        tryBetter.isJudging ||
        tryBetter.attemptFen !== tryBetter.record.fenBefore
      ) {
        return;
      }
      if (tryBetter.selectedSquare) {
        if (tryBetter.selectedSquare === square) {
          setTryBetter((prev) =>
            prev ? { ...prev, selectedSquare: null } : null,
          );
          return;
        }
        if (attemptBoardMove(tryBetter.selectedSquare, square)) {
          return;
        }
      }
      if (handleTryCanDrag(square)) {
        setTryBetter((prev) =>
          prev ? { ...prev, selectedSquare: square } : null,
        );
      } else {
        setTryBetter((prev) =>
          prev ? { ...prev, selectedSquare: null } : null,
        );
      }
    },
    [attemptBoardMove, handleTryCanDrag, tryBetter],
  );

  const handleTryAgain = useCallback(() => {
    setTryBetter((prev) =>
      prev
        ? {
            ...prev,
            attemptFen: prev.record.fenBefore,
            selectedSquare: null,
            pendingPromotion: null,
            isJudging: false,
            feedback: null,
          }
        : null,
    );
  }, []);

  const handleTryHint = useCallback(() => {
    setTryBetter((prev) => {
      if (!prev) return null;
      const nextLevel = Math.min(3, prev.hintLevel + 1) as 0 | 1 | 2 | 3;
      return { ...prev, hintLevel: nextLevel };
    });
  }, []);

  const handleTryShowAnswer = useCallback(() => {
    setTryBetter((prev) =>
      prev
        ? {
            ...prev,
            showingEngineAnswer: true,
            hintLevel: Math.max(prev.hintLevel, 2) as 0 | 1 | 2 | 3,
          }
        : null,
    );
  }, []);

  const tryBetterHint = useMemo(
    () =>
      tryBetter
        ? buildTryBetterHint(
            tryBetter.record,
            tryBetter.hintLevel,
            coachSettings.style,
          )
        : { level: 0 as const, text: null, arrows: [], highlights: [] },
    [coachSettings.style, tryBetter],
  );

  // Clean exit handler
  const handleCleanExit = useCallback(() => {
    analysisCancelRef.current += 1;
    bestMoveJobIdRef.current += 1;
    cancelActiveLineExtension();
    walkthrough.stop();
    onExitReview();
  }, [onExitReview, walkthrough]);

  // Keyboard shortcuts: Left/Right, Home/End, Space, N/P, B, M, Escape
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormInput) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        if (tryBetter) {
          setTryBetter(null);
          return;
        }
        if (bestMovePreview) {
          setBestMovePreview(null);
          return;
        }
        if (linePreview) {
          setLinePreview(null);
          return;
        }
        handleCleanExit();
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const lower = event.key.toLowerCase();
      if (lower === 'm') {
        event.preventDefault();
        toggleReviewVoice();
      } else if (lower === 'b') {
        event.preventDefault();
        handleRequestBestMoveHere();
      } else if (event.key === ' ' && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        if (walkthrough.waitingForNext) {
          walkthrough.nextSubStep();
        } else {
          walkthrough.togglePlayPause(viewIndex);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToPly(viewIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToPly(viewIndex + 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        jumpToPly(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        jumpToPly(totalPlies);
      } else if (lower === 'n') {
        event.preventDefault();
        handleNextMistake();
      } else if (lower === 'p') {
        event.preventDefault();
        handlePrevMistake();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    bestMovePreview,
    handleCleanExit,
    handleNextMistake,
    handlePrevMistake,
    handleRequestBestMoveHere,
    jumpToPly,
    linePreview,
    toggleReviewVoice,
    totalPlies,
    tryBetter,
    viewIndex,
    walkthrough,
  ]);

  const activeLinePreview = bestMovePreview ?? linePreview;

  // Derived board display state
  const displayedFen = useMemo(() => {
    if (tryBetter) return tryBetter.attemptFen;
    if (activeLinePreview) {
      return activeLinePreview.fens[activeLinePreview.step] ?? activeLinePreview.baseFen;
    }
    if (activeBestMoveState?.mode === 'instead') {
      return activeBestMoveState.targetFen;
    }
    if (walkthrough.activeLessonStep?.previewFen) {
      return walkthrough.activeLessonStep.previewFen;
    }
    return fensByPly[viewIndex] ?? fensByPly[0];
  }, [
    activeBestMoveState,
    activeLinePreview,
    fensByPly,
    tryBetter,
    viewIndex,
    walkthrough.activeLessonStep,
  ]);

  // Derived owned arrows, highlights, and bubble — NEVER stored in separate mutable state
  const bestMoveArrow = useMemo(
    () =>
      resolveBestMoveArrowForPly({
        result: bestMoveResult,
        currentPly: viewIndex,
        alwaysShowBestMove: coachSettings.alwaysShowBestMoveInReview,
      }),
    [bestMoveResult, coachSettings.alwaysShowBestMoveInReview, viewIndex],
  );

  const tryBetterOverlayInput = useMemo(() => {
    if (!tryBetter) return null;
    if (
      tryBetter.showingEngineAnswer &&
      tryBetter.record.bestMoveUci.length >= 4
    ) {
      const uci = tryBetter.record.bestMoveUci;
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promo =
        uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined;
      return {
        arrows: [
          buildCoachSuggestionArrowDescriptor({
            fen: tryBetter.record.fenBefore,
            from,
            to,
            san: tryBetter.record.bestMoveSan,
            promotion: promo,
            owner: 'tryBetter',
          }),
        ],
        highlights: tryBetterHint.highlights,
      };
    }
    return {
      arrows: tryBetterHint.arrows.map((a) =>
        buildCoachSuggestionArrowDescriptor({
          fen: tryBetter.record.fenBefore,
          from: a.from,
          to: a.to,
          san: tryBetter.record.bestMoveSan,
          owner: 'tryBetter',
        }),
      ),
      highlights: tryBetterHint.highlights,
    };
  }, [tryBetter, tryBetterHint.arrows, tryBetterHint.highlights]);

  const isWalkthroughShowingBoth =
    walkthrough.activeStepId !== null && !filterOverridesWalkthrough;

  const playedMoveArrow = useMemo(() => {
    if (!activeMove) return null;
    return buildPlayedMoveArrowDescriptor({
      from: activeMove.from as Square,
      to: activeMove.to as Square,
      san: activeMove.san,
      moveColor: activeMove.color,
      playerColor: savedGame.playerColor,
      isStudyBothSides,
      owner: 'played',
    });
  }, [activeMove, isStudyBothSides, savedGame.playerColor]);

  const linePreviewArrow = useMemo(() => {
    if (!activeLinePreview || activeLinePreview.step < 1) return null;
    const prevFen = activeLinePreview.fens[activeLinePreview.step - 1];
    const san = activeLinePreview.lineSan[activeLinePreview.step - 1];
    if (!prevFen || !san) return null;
    try {
      const c = new Chess(prevFen);
      const mv = c.move(san);
      if (!mv) return null;
      return {
        from: mv.from as Square,
        to: mv.to as Square,
        color: 'blue' as const,
        style: 'coach' as const,
        owner: 'linePreview' as const,
        label: `Coach's line: ${mv.san}`,
        ariaLabel: `Coach suggestion: Coach's line ${mv.san}`,
      };
    } catch {
      return null;
    }
  }, [activeLinePreview]);

  const overlayVisibility = useMemo(
    () => ({
      showPlayed:
        coachSettings.showPlayedMoveInReview &&
        (isWalkthroughShowingBoth || boardViewFilter === 'game'),
      showCoach:
        isWalkthroughShowingBoth ||
        boardViewFilter === 'coach' ||
        (!filterOverridesWalkthrough &&
          (coachSettings.alwaysShowBestMoveInReview ||
            activeBestMoveState !== null)),
      showThreat: isWalkthroughShowingBoth || boardViewFilter === 'coach',
    }),
    [
      activeBestMoveState,
      boardViewFilter,
      coachSettings.alwaysShowBestMoveInReview,
      coachSettings.showPlayedMoveInReview,
      filterOverridesWalkthrough,
      isWalkthroughShowingBoth,
    ],
  );

  const derivedOverlays = useMemo(
    () =>
      deriveReviewOverlays({
        playedMoveArrow,
        walkthroughStep:
          activeBestMoveState?.mode === 'instead'
            ? null
            : walkthrough.activeLessonStep,
        bestMoveArrow,
        tryBetter: tryBetterOverlayInput,
        isLinePreviewActive: activeLinePreview !== null,
        linePreviewArrow,
        visibility: overlayVisibility,
      }),
    [
      activeBestMoveState?.mode,
      activeLinePreview,
      bestMoveArrow,
      linePreviewArrow,
      overlayVisibility,
      playedMoveArrow,
      tryBetterOverlayInput,
      walkthrough.activeLessonStep,
    ],
  );

  const hintFromSquare = useMemo<Square | null>(() => {
    if (tryBetter && tryBetterHint.highlights.length > 0) {
      return tryBetterHint.highlights[0].square;
    }
    return null;
  }, [tryBetter, tryBetterHint.highlights]);

  const lastMove = useMemo<LastMove | null>(() => {
    if (
      tryBetter ||
      activeLinePreview ||
      activeBestMoveState?.mode === 'instead' ||
      walkthrough.activeLessonStep?.previewFen
    ) {
      return null;
    }
    if (!activeMove) return null;
    return {
      from: activeMove.from as Square,
      to: activeMove.to as Square,
    };
  }, [
    activeBestMoveState?.mode,
    activeLinePreview,
    activeMove,
    tryBetter,
    walkthrough.activeLessonStep?.previewFen,
  ]);

  const checkedKingSquare = useMemo<Square | null>(() => {
    try {
      const c = new Chess(displayedFen);
      if (!c.inCheck()) return null;
      return c.findPiece({ type: 'k', color: c.turn() })[0] ?? null;
    } catch {
      return null;
    }
  }, [displayedFen]);

  const displayedCheckmateWinner = useMemo<Color | null>(() => {
    try {
      const c = new Chess(displayedFen);
      if (!c.isCheckmate()) return null;
      return c.turn() === 'w' ? 'b' : 'w';
    } catch {
      return null;
    }
  }, [displayedFen]);

  // White-perspective evaluation for EvalBar at current viewIndex
  let evalWhite: EngineEvaluation = { cp: 0, mate: null };
  if (viewIndex > 0) {
    for (let p = viewIndex; p >= 1; p -= 1) {
      const rec = recordsByPly[p];
      if (rec) {
        const sign = rec.color === 'w' ? 1 : -1;
        evalWhite = {
          cp: rec.evalAfterCp * sign,
          mate: rec.mateAfter !== null ? rec.mateAfter * sign : null,
        };
        break;
      }
    }
  }

  const movePairs = useMemo<MovePair[]>(() => {
    const pairs: MovePair[] = [];
    for (const mv of history) {
      const last = pairs[pairs.length - 1];
      if (mv.color === 'w') {
        pairs.push({
          moveNumber: mv.moveNumber,
          white: mv,
        });
      } else if (last && last.moveNumber === mv.moveNumber && !last.black) {
        last.black = mv;
      } else {
        pairs.push({
          moveNumber: mv.moveNumber,
          white: mv,
        });
      }
    }
    return pairs;
  }, [history]);

  const captured = useMemo(
    () => computeCapturedUpToPly(history, viewIndex),
    [history, viewIndex],
  );

  const topSide: Color = boardOrientation === 'white' ? 'b' : 'w';
  const bottomSide: Color = boardOrientation === 'white' ? 'w' : 'b';

  const getSideName = (side: Color): string => {
    if (isWatch && savedGame.watchMeta) {
      return side === 'w'
        ? savedGame.watchMeta.whiteName || 'White'
        : savedGame.watchMeta.blackName || 'Black';
    }
    if (isImported && savedGame.importMeta) {
      const name =
        side === 'w'
          ? savedGame.importMeta.whiteName
          : savedGame.importMeta.blackName;
      if (!isImportedNeither && side === savedGame.playerColor) {
        return `${name} (You)`;
      }
      return name;
    }
    return side === savedGame.playerColor ? 'You' : 'Stockfish';
  };

  const getSideRole = (side: Color): string => {
    if (isWatch && savedGame.watchMeta) {
      return formatApproxRating(
        side === 'w'
          ? savedGame.watchMeta.whiteRating
          : savedGame.watchMeta.blackRating,
      );
    }
    if (isImported && savedGame.importMeta) {
      const rating =
        side === 'w'
          ? savedGame.importMeta.whiteRating
          : savedGame.importMeta.blackRating;
      return rating ? String(rating) : side === 'w' ? 'White' : 'Black';
    }
    return side === savedGame.playerColor
      ? side === 'w'
        ? 'White'
        : 'Black'
      : `Lvl ${savedGame.skillLevel}`;
  };

  const activeMistakeIdx = activeMove
    ? mistakePlies.indexOf(activeMove.ply) + 1
    : 0;
  const isCurrentSolved = Boolean(
    activeRecord && solvedMap[normalizeFenForPractice(activeRecord.fenBefore)],
  );

  const badgeSquare =
    !tryBetter &&
    !activeLinePreview &&
    activeBestMoveState?.mode !== 'instead' &&
    !walkthrough.activeLessonStep?.previewFen &&
    activeMove &&
    activeRecord
      ? (activeMove.to as Square)
      : null;
  const badgeClass = badgeSquare && activeRecord ? activeRecord.class : null;

  const handleClearTransientOverlaysForUi = useCallback(() => {
    walkthrough.clearOverlayAndPause();
    if (!coachSettings.alwaysShowBestMoveInReview) {
      bestMoveJobIdRef.current += 1;
      setBestMovePreview(null);
      setBestMoveState(null);
    }
  }, [coachSettings.alwaysShowBestMoveInReview, walkthrough]);

  const gamePracticePositions = useMemo(
    () => buildGamePracticePositions(savedGame, recordsByPly, solvedMap),
    [recordsByPly, savedGame, solvedMap],
  );

  const sideTabs = useMemo<SideTabDefinition[]>(
    () => [
      {
        id: 'coach',
        label: 'Walkthrough',
        icon: 'coach',
        render: () => (
          <div className="review-side-body" aria-label="Interactive game review">
            {/* Missing analysis banner ("Analyze now") */}
            {missingMoves.length > 0 && (
              <div
                id="review-missing-analysis-banner"
                className="review-analyze-banner"
                role="status"
              >
                <div className="review-analyze-banner__row">
                  <span className="review-analyze-banner__text">
                    {isAnalyzingMissing
                      ? `Analyzing moves… ${analyzeDoneCount} / ${analyzeTotalCount}`
                      : `${missingMoves.length} ${missingMoves.length === 1 ? 'move needs' : 'moves need'} analysis for full walkthrough.`}
                  </span>
                  {!isAnalyzingMissing && (
                    <button
                      id="review-analyze-now-btn"
                      type="button"
                      className="btn btn--accent btn--xs"
                      onClick={() => void runAnalyzeMissing()}
                    >
                      Analyze now
                    </button>
                  )}
                </div>
                {isAnalyzingMissing && analyzeTotalCount > 0 && (
                  <div className="review-progress-bar" aria-hidden="true">
                    <div
                      className="review-progress-bar__fill"
                      style={{
                        width: `${Math.round((analyzeDoneCount / analyzeTotalCount) * 100)}%`,
                      }}
                    />
                  </div>
                )}
                {analysisError && (
                  <p className="review-analyze-banner__err">{analysisError}</p>
                )}
              </div>
            )}

            {/* Fast time-control awareness note for Bullet & Blitz imported games */}
            {isFastTimeControl && (
              <div
                id="review-fast-game-note"
                className="review-fast-note"
                role="note"
              >
                <Icon name="zap" size={13} />
                <span>
                  Fast games often hide time-pressure mistakes.
                </span>
              </div>
            )}

            {/* Coach Walkthrough Control & Live Narration Card */}
            <section
              id="review-walkthrough-card"
              className="review-walkthrough-card"
              aria-label="Coach walkthrough"
            >
              <div className="review-walkthrough-card__head">
                <div className="review-walkthrough-card__title-group">
                  <Icon name="coach" size={14} />
                  <h3 className="watch-card-title">Coach walkthrough</h3>
                  <button
                    id="review-voice-toggle-chip"
                    type="button"
                    className={`coach-stat-chip review-voice-chip ${
                      !reviewVoiceEnabled ? 'voice-off-chip' : 'review-voice-chip--on'
                    }`}
                    aria-pressed={reviewVoiceEnabled}
                    aria-label={
                      reviewVoiceEnabled
                        ? 'Turn review voice off'
                        : 'Turn review voice on'
                    }
                    title={
                      reviewVoiceEnabled
                        ? 'Turn review voice off (M)'
                        : 'Turn review voice on (M)'
                    }
                    onClick={toggleReviewVoice}
                  >
                    <Icon
                      name={reviewVoiceEnabled ? 'volumeOn' : 'volumeOff'}
                      size={12}
                    />
                    <span>{reviewVoiceEnabled ? 'Voice on' : 'Voice off'}</span>
                  </button>
                </div>

                <div className="review-walkthrough-card__head-actions">
                  {walkthrough.status === 'playing' ? (
                    <button
                      id="review-walkthrough-pause-btn"
                      type="button"
                      className="btn btn--xs"
                      onClick={walkthrough.pause}
                    >
                      <Icon name="pause" size={12} />
                      <span>Pause</span>
                    </button>
                  ) : (
                    <button
                      id="review-coach-walkthrough-btn"
                      type="button"
                      className="btn btn--accent btn--xs"
                      disabled={walkthroughSteps.length === 0}
                      onClick={() =>
                        walkthrough.status === 'paused'
                          ? walkthrough.resume()
                          : walkthrough.startFromPly(
                              walkthrough.status === 'finished' ? 0 : viewIndex,
                            )
                      }
                    >
                      <Icon name="play" size={12} />
                      <span>
                        {walkthrough.status === 'paused'
                          ? 'Resume'
                          : 'Coach walkthrough'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {walkthrough.voiceStatus === 'blocked' && (
                <div
                  id="review-enable-voice-banner"
                  className="review-voice-notice"
                  role="status"
                >
                  <Icon name="volumeOn" size={13} />
                  <span>Browser blocked automatic voice playback.</span>
                  <button
                    id="review-enable-voice-btn"
                    type="button"
                    className="btn btn--accent btn--xs"
                    onClick={walkthrough.enableBlockedVoice}
                  >
                    Click to enable voice
                  </button>
                </div>
              )}

              {walkthrough.voiceStatus === 'unavailable' && (
                <div
                  id="review-voice-unavailable-notice"
                  className="review-voice-notice review-voice-notice--muted"
                  role="status"
                >
                  <Icon name="volumeOff" size={13} />
                  <span>Voice unavailable on this device</span>
                </div>
              )}

              {walkthrough.currentWalkthroughStep && walkthrough.activeLessonStep ? (
                <div className="review-walkthrough-card__active" aria-live="polite">
                  <div className="review-walkthrough-card__meta">
                    <span className="review-walkthrough-card__step-label">
                      {walkthrough.currentWalkthroughStep.title}
                    </span>
                    <span className="review-walkthrough-card__counter">
                      Step {walkthrough.stepIndex + 1} / {walkthroughSteps.length}
                    </span>
                  </div>

                  <p
                    id="review-walkthrough-text"
                    className="review-walkthrough-card__text"
                  >
                    {walkthrough.activeLessonStep.text}
                  </p>

                  <div className="review-walkthrough-card__subactions">
                    <button
                      id="review-walkthrough-prev-step-btn"
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={walkthrough.prevSubStep}
                      disabled={
                        walkthrough.stepIndex === 0 &&
                        walkthrough.subStepIndex === 0
                      }
                    >
                      <Icon name="chevronLeft" size={12} />
                      <span>Prev</span>
                    </button>

                    <button
                      id="review-walkthrough-replay-step-btn"
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={walkthrough.replayCurrent}
                    >
                      <Icon name="replay" size={12} />
                      <span>Replay</span>
                    </button>

                    <button
                      id="review-walkthrough-next-step-btn"
                      type="button"
                      className={`btn btn--xs ${
                        walkthrough.waitingForNext ? 'btn--accent' : 'btn--ghost'
                      }`}
                      onClick={walkthrough.nextSubStep}
                    >
                      <span>
                        {walkthrough.waitingForNext ? 'Next (waiting)' : 'Next'}
                      </span>
                      <Icon name="chevronRight" size={12} />
                    </button>

                    {walkthrough.currentWalkthroughStep.readFullLineText && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        onClick={() =>
                          walkthrough.speakFullLine(
                            walkthrough.currentWalkthroughStep!.readFullLineText!,
                          )
                        }
                      >
                        <Icon name="volumeOn" size={12} />
                        <span>Read whole line</span>
                      </button>
                    )}
                  </div>

                  {/* Summary ending actions */}
                  {(walkthrough.currentWalkthroughStep.kind === 'summary' ||
                    walkthrough.status === 'finished') && (
                    <div
                      id="review-summary-actions"
                      className="review-summary-actions"
                    >
                      {!isStudyBothSides && gamePracticePositions.length > 0 && (
                        <button
                          id="review-practice-game-btn"
                          type="button"
                          className="btn btn--accent btn--xs"
                          onClick={() => {
                            walkthrough.stop();
                            onStartPracticeFromGame(gamePracticePositions);
                          }}
                        >
                          <Icon name="target" size={12} />
                          <span>Practice my mistakes from this game</span>
                        </button>
                      )}
                      <button
                        id="review-again-btn"
                        type="button"
                        className="btn btn--xs"
                        onClick={walkthrough.restart}
                      >
                        <Icon name="replay" size={12} />
                        <span>Review again</span>
                      </button>
                      <button
                        id="review-new-game-btn"
                        type="button"
                        className="btn btn--ghost btn--xs"
                        onClick={() => {
                          walkthrough.stop();
                          onStartNewGame();
                        }}
                      >
                        <Icon name="plus" size={12} />
                        <span>New game</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : walkthrough.status === 'paused' ? (
                <p className="review-walkthrough-card__hint">
                  Walkthrough paused at step {walkthrough.stepIndex + 1} of{' '}
                  {walkthroughSteps.length}. Press <strong>Resume</strong> to
                  continue.
                </p>
              ) : (
                <p className="review-walkthrough-card__hint">
                  Press <strong>Coach walkthrough</strong> to hear a guided
                  breakdown of the opening, key moments, turning point, and
                  mistakes ({walkthroughSteps.length} stops).
                </p>
              )}
            </section>

            {/* Try It Yourself Banner when active */}
            {tryBetter && (
              <TryBetterBanner
                record={tryBetter.record}
                isJudging={tryBetter.isJudging}
                feedback={tryBetter.feedback}
                hint={tryBetterHint}
                showingEngineAnswer={tryBetter.showingEngineAnswer}
                onHint={handleTryHint}
                onShowAnswer={handleTryShowAnswer}
                onGiveUp={() => {
                  handleTryShowAnswer();
                }}
                onTryAgain={handleTryAgain}
                onBackToReview={() => setTryBetter(null)}
              />
            )}

            {/* Selected Move Card */}
            <MoveCard
              move={activeMove}
              record={activeRecord}
              playerColor={savedGame.playerColor}
              isStudyBothSides={isStudyBothSides}
              boardViewFilter={boardViewFilter}
              isWalkthroughShowingBoth={isWalkthroughShowingBoth}
              onChangeBoardViewFilter={handleChangeBoardViewFilter}
              isTurningPoint={
                activeMove !== null &&
                activeMove.ply === summaryMetrics.turningPointPly
              }
              mistakeIndex={activeMistakeIdx}
              totalMistakes={mistakePlies.length}
              movesAhead={coachSettings.movesAhead}
              displayLineSan={activeDisplayLine.san}
              lineSummary={activeDisplayLine.summary}
              isExtendingLine={isExtendingLine}
              preview={linePreview}
              isTryBetterActive={tryBetter !== null}
              isSolvedInReview={isCurrentSolved}
              clockSecondsLeft={
                activeMove && savedGame.importMeta?.clockSecondsByPly
                  ? (savedGame.importMeta.clockSecondsByPly[activeMove.ply] ??
                    null)
                  : null
              }
              canSuggestBestMoveHere={currentPositionStatus.canSuggest}
              bestMoveHereLabel={bestMoveHereLabel}
              canSuggestBestInstead={canSuggestBestInstead}
              alwaysShowBestMove={coachSettings.alwaysShowBestMoveInReview}
              isFindingBestMove={activeBestMoveState?.status === 'loading'}
              bestMoveResult={bestMoveResult}
              bestMoveError={
                activeBestMoveState?.status === 'error'
                  ? activeBestMoveState.error
                  : null
              }
              isExtendingBestMoveLine={isExtendingBestMoveLine}
              bestMovePreview={bestMovePreview}
              onRequestBestMoveHere={handleRequestBestMoveHere}
              onRequestBestInstead={handleRequestBestInstead}
              onClearBestMoveHere={handleClearBestMoveHere}
              onToggleAlwaysShowBestMove={handleToggleAlwaysShowBestMove}
              onSpeakBestMove={handleSpeakBestMove}
              onStartBestMovePreview={handleStartBestMovePreview}
              onPrevBestMovePreview={handlePrevBestMovePreview}
              onNextBestMovePreview={handleNextBestMovePreview}
              onEditPosition={
                onEditPosition
                  ? () =>
                      onEditPosition(
                        fensByPly[viewIndex] ??
                          savedGame.startFen ??
                          savedGame.finalFen,
                      )
                  : undefined
              }
              onSelectBestMovePreviewStep={handleSelectBestMovePreviewStep}
              onExitBestMovePreview={() => setBestMovePreview(null)}
              onReadWholeBestMoveLine={() => {
                if (bestMoveResult?.fullReadText) {
                  walkthrough.speakStandalone(bestMoveResult.fullReadText);
                }
              }}
              onStartPreview={handleStartLinePreview}
              onPrevPreview={handlePrevPreview}
              onNextPreview={handleNextPreview}
              onSelectPreviewStep={handleSelectPreviewStep}
              onExitPreview={() => setLinePreview(null)}
              onReadWholeLine={() =>
                walkthrough.speakFullLine(activeDisplayLine.fullReadText)
              }
              onTryBetterMove={handleStartTryBetter}
            />

            {/* Stage 5 Eval Graph */}
            <ReviewEvalGraph
              points={timelinePoints}
              activePly={viewIndex}
              onJumpToPly={jumpToPly}
            />
          </div>
        ),
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: 'settings',
        render: () => (
          <div className="settings-panel" aria-label="Review settings">
            <div className="settings-section">
              <h3 className="settings-section__title">Coach Walkthrough</h3>
              <MovesAheadSetting
                movesAhead={coachSettings.movesAhead}
                onMovesAheadChange={(movesAhead) =>
                  updateCoachSettings({ movesAhead })
                }
                lessonLength={coachSettings.lessonLength}
                onLessonLengthChange={(lessonLength: LessonLength) =>
                  updateCoachSettings({ lessonLength })
                }
                reviewPacing={coachSettings.reviewPacing}
                onReviewPacingChange={(reviewPacing: ReviewPacing) =>
                  updateCoachSettings({ reviewPacing })
                }
                reviewCommentOn={coachSettings.reviewCommentOn}
                onReviewCommentOnChange={(reviewCommentOn: ReviewCommentOn) =>
                  updateCoachSettings({ reviewCommentOn })
                }
                reviewExplainOpponent={coachSettings.reviewExplainOpponent}
                onReviewExplainOpponentChange={(
                  reviewExplainOpponent: ReviewOpponentComments,
                ) => updateCoachSettings({ reviewExplainOpponent })}
                idPrefix="review-tab"
              />

              <div className="setting-row">
                <span className="setting-row__label">Explanation style</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={`segmented__btn ${
                      coachSettings.style === 'simple'
                        ? 'segmented__btn--active'
                        : ''
                    }`}
                    aria-pressed={coachSettings.style === 'simple'}
                    onClick={() => updateCoachSettings({ style: 'simple' })}
                  >
                    Simple
                  </button>
                  <button
                    type="button"
                    className={`segmented__btn ${
                      coachSettings.style === 'detailed'
                        ? 'segmented__btn--active'
                        : ''
                    }`}
                    aria-pressed={coachSettings.style === 'detailed'}
                    onClick={() => updateCoachSettings({ style: 'detailed' })}
                  >
                    Detailed
                  </button>
                </div>
              </div>

              <div className="setting-row">
                <label
                  htmlFor="review-tab-bubble-switch"
                  className="setting-row__label"
                >
                  Board speech bubble
                </label>
                <button
                  id="review-tab-bubble-switch"
                  type="button"
                  role="switch"
                  aria-checked={coachSettings.showBoardBubble}
                  className={`toggle-switch ${
                    coachSettings.showBoardBubble ? 'toggle-switch--on' : ''
                  }`}
                  onClick={() =>
                    updateCoachSettings({
                      showBoardBubble: !coachSettings.showBoardBubble,
                    })
                  }
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="setting-row">
                <label
                  htmlFor="review-tab-always-best-switch"
                  className="setting-row__label"
                >
                  Always show the best move
                </label>
                <button
                  id="review-tab-always-best-switch"
                  type="button"
                  role="switch"
                  aria-checked={coachSettings.alwaysShowBestMoveInReview}
                  className={`toggle-switch ${
                    coachSettings.alwaysShowBestMoveInReview
                      ? 'toggle-switch--on'
                      : ''
                  }`}
                  onClick={handleToggleAlwaysShowBestMove}
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="setting-row">
                <label
                  htmlFor="review-tab-show-played-switch"
                  className="setting-row__label"
                >
                  Show what I played
                </label>
                <button
                  id="review-tab-show-played-switch"
                  type="button"
                  role="switch"
                  aria-checked={coachSettings.showPlayedMoveInReview}
                  className={`toggle-switch ${
                    coachSettings.showPlayedMoveInReview
                      ? 'toggle-switch--on'
                      : ''
                  }`}
                  onClick={() =>
                    updateCoachSettings({
                      showPlayedMoveInReview:
                        !coachSettings.showPlayedMoveInReview,
                    })
                  }
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="setting-row">
                <label
                  htmlFor="review-tab-voice-switch"
                  className="setting-row__label"
                >
                  Coach voice (Review)
                </label>
                <button
                  id="review-tab-voice-switch"
                  type="button"
                  role="switch"
                  aria-checked={reviewVoiceEnabled}
                  className={`toggle-switch ${
                    reviewVoiceEnabled ? 'toggle-switch--on' : ''
                  }`}
                  onClick={() => setReviewVoiceEnabled(!reviewVoiceEnabled)}
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        ),
      },
    ],
    [
      activeBestMoveState,
      activeDisplayLine.fullReadText,
      activeDisplayLine.san,
      activeDisplayLine.summary,
      activeMistakeIdx,
      activeMove,
      activeRecord,
      analysisError,
      analyzeDoneCount,
      analyzeTotalCount,
      bestMoveHereLabel,
      bestMovePreview,
      bestMoveResult,
      boardViewFilter,
      canSuggestBestInstead,
      coachSettings,
      currentPositionStatus.canSuggest,
      gamePracticePositions,
      handleChangeBoardViewFilter,
      handleClearBestMoveHere,
      handleNextBestMovePreview,
      handleNextPreview,
      handlePrevBestMovePreview,
      handlePrevPreview,
      handleRequestBestInstead,
      handleRequestBestMoveHere,
      handleSelectBestMovePreviewStep,
      handleSelectPreviewStep,
      handleSpeakBestMove,
      handleStartBestMovePreview,
      handleStartLinePreview,
      handleStartTryBetter,
      handleToggleAlwaysShowBestMove,
      handleTryAgain,
      handleTryHint,
      handleTryShowAnswer,
      isAnalyzingMissing,
      isCurrentSolved,
      isExtendingBestMoveLine,
      isExtendingLine,
      isFastTimeControl,
      isStudyBothSides,
      isWalkthroughShowingBoth,
      jumpToPly,
      linePreview,
      mistakePlies.length,
      missingMoves.length,
      onStartNewGame,
      onStartPracticeFromGame,
      reviewVoiceEnabled,
      runAnalyzeMissing,
      savedGame.importMeta,
      savedGame.playerColor,
      setReviewVoiceEnabled,
      summaryMetrics.turningPointPly,
      timelinePoints,
      toggleReviewVoice,
      tryBetter,
      tryBetterHint,
      updateCoachSettings,
      fensByPly,
      onEditPosition,
      savedGame.finalFen,
      savedGame.startFen,
      viewIndex,
      walkthrough,
      walkthroughSteps.length,
    ],
  );

  const railWidthPx = boardSizePx + 34;
  const railStyle = { width: `${railWidthPx}px`, maxWidth: '100%' };
  const noopVoid = useCallback(() => {}, []);

  return (
    <div className="app-shell" data-mobile-tab={mobileTab}>
      <header className="app-header">
        <div className="app-header__left">
          <button
            id="header-home-btn"
            type="button"
            className="header-btn header-btn--home"
            onClick={() => {
              walkthrough.stop();
              onGoHome();
            }}
            title="Return to Home screen"
          >
            <Icon name="home" size={14} />
            <span className="header-btn__label">Home</span>
          </button>

          <h1 className="app-title">Chess Coach</h1>

          <span id="review-mode-badge" className="review-header-badge">
            Review
          </span>

          <div className="status-chip status-chip--default" role="status">
            <span className="status-chip__text">
              {savedGame.title || savedGame.opening} ·{' '}
              {savedGame.accuracy !== null
                ? `${Math.round(savedGame.accuracy)}%`
                : savedGame.result.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="app-header__right">
          <button
            id="review-voice-btn"
            type="button"
            className={`header-icon-btn ${
              !reviewVoiceEnabled ? 'header-icon-btn--muted' : ''
            }`}
            aria-pressed={reviewVoiceEnabled}
            aria-label={
              reviewVoiceEnabled
                ? 'Turn review voice off'
                : 'Turn review voice on'
            }
            title={
              reviewVoiceEnabled
                ? 'Turn review voice off (M)'
                : 'Turn review voice on (M)'
            }
            onClick={toggleReviewVoice}
          >
            <Icon
              name={reviewVoiceEnabled ? 'volumeOn' : 'volumeOff'}
              size={15}
            />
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

          <button
            id="header-exit-review-btn"
            type="button"
            className="header-btn"
            onClick={handleCleanExit}
            title="Exit review (Escape)"
          >
            <Icon name="x" size={14} />
            <span className="header-btn__label">Exit review</span>
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="board-column" aria-label="Review chessboard">
          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={topSide}
              displayName={getSideName(topSide)}
              roleLabel={getSideRole(topSide)}
              capturedPieces={
                topSide === 'w' ? captured.byWhite : captured.byBlack
              }
              materialAdvantage={
                topSide === 'w'
                  ? Math.max(0, captured.materialAdvantage)
                  : Math.max(0, -captured.materialAdvantage)
              }
              isActiveTurn={false}
              isThinking={false}
            />
          </div>

          <div ref={boardStageRef} className="board-stage">
            <div className="board-row board-row--with-eval">
              <EvalBar
                evaluation={evalWhite}
                checkmateWinner={displayedCheckmateWinner}
                boardOrientation={boardOrientation}
                playerColor={isStudyBothSides ? 'w' : savedGame.playerColor}
                evalBarStyle={
                  isStudyBothSides ? 'white-black' : coachSettings.evalBarStyle
                }
                heightPx={boardSizePx}
              />

              <Board
                fen={displayedFen}
                boardOrientation={boardOrientation}
                boardSizePx={boardSizePx}
                isInteractive={Boolean(
                  tryBetter &&
                    !tryBetter.isJudging &&
                    tryBetter.attemptFen === tryBetter.record.fenBefore,
                )}
                lastMove={lastMove}
                checkedKingSquare={checkedKingSquare}
                selectedSquare={tryBetter?.selectedSquare ?? null}
                legalTargets={tryBetterLegalTargets}
                badgeSquare={badgeSquare}
                badgeClass={badgeClass}
                arrows={[]}
                hintFromSquare={hintFromSquare}
                lessonStep={derivedOverlays.lessonStep}
                lessonStepIndex={walkthrough.subStepIndex}
                lessonTotalSteps={
                  walkthrough.currentWalkthroughStep?.lessonSteps.length ?? 0
                }
                isLessonSpeaking={walkthrough.isSpeaking}
                showLessonBubble={
                  derivedOverlays.hasWalkthroughBubble &&
                  coachSettings.showBoardBubble
                }
                showBadgeWithOverlay
                isCoachPreviewActive={activeLinePreview !== null}
                onExitCoachPreview={() => {
                  setLinePreview(null);
                  setBestMovePreview(null);
                }}
                canDragPiece={handleTryCanDrag}
                onPieceDrop={handleTryPieceDrop}
                onPieceDragStart={noopVoid}
                onSquareClick={handleTrySquareClick}
              />
            </div>
          </div>

          <div className="board-rail" style={railStyle}>
            <CapturedPieces
              side={bottomSide}
              displayName={getSideName(bottomSide)}
              roleLabel={getSideRole(bottomSide)}
              capturedPieces={
                bottomSide === 'w' ? captured.byWhite : captured.byBlack
              }
              materialAdvantage={
                bottomSide === 'w'
                  ? Math.max(0, captured.materialAdvantage)
                  : Math.max(0, -captured.materialAdvantage)
              }
              isActiveTurn={false}
              isThinking={false}
            />
          </div>

          <div className="board-rail" style={railStyle}>
            <ReviewControls
              viewIndex={viewIndex}
              totalPlies={totalPlies}
              walkthroughStatus={walkthrough.status}
              speedMultiplier={walkthrough.speedMultiplier}
              canPrevMistake={prevMistakePly !== null}
              canNextMistake={nextMistakePly !== null}
              coachSettings={coachSettings}
              onUpdateCoachSettings={updateCoachSettings}
              onStart={() => jumpToPly(0)}
              onPrev={() => jumpToPly(viewIndex - 1)}
              onNext={() => jumpToPly(viewIndex + 1)}
              onEnd={() => jumpToPly(totalPlies)}
              onTogglePlayPause={() => walkthrough.togglePlayPause(viewIndex)}
              onSpeedChange={walkthrough.setSpeedMultiplier}
              onPrevMistake={handlePrevMistake}
              onNextMistake={handleNextMistake}
              onFlipBoard={() =>
                setBoardOrientation((prev) =>
                  prev === 'white' ? 'black' : 'white',
                )
              }
              onOpenSettingsPopover={handleClearTransientOverlaysForUi}
              onExitReview={handleCleanExit}
            />
            <ReviewArrowLegend />
          </div>
        </section>

        <aside className="side-column" aria-label="Review walkthrough and moves">
          <div className="side-slot side-slot--tabs">
            <SidePanel
              tabs={sideTabs}
              activeTabId={activeSideTab}
              onSelectTab={(tabId) => {
                if (tabId !== activeSideTab) {
                  handleClearTransientOverlaysForUi();
                }
                setActiveSideTab(tabId);
                if (tabId === 'coach' || tabId === 'settings') {
                  setMobileTab(tabId);
                }
              }}
            />
          </div>

          <div className="side-slot side-slot--moves review-moves-stack">
            <Timeline
              points={timelinePoints}
              activePly={viewIndex}
              mistakePlies={mistakePlies}
              onJumpToPly={jumpToPly}
            />
            <MoveList
              movePairs={movePairs}
              moveRecordsByPly={recordsByPly}
              viewIndex={viewIndex}
              isLive={viewIndex === totalPlies}
              onSelectMove={jumpToPly}
              onBackToLive={() => jumpToPly(totalPlies)}
            />
          </div>
        </aside>
      </main>

      <nav className="mobile-bottom-nav" aria-label="Review sections">
        <button
          type="button"
          className={`mobile-bottom-nav__btn ${
            mobileTab === 'coach' ? 'mobile-bottom-nav__btn--active' : ''
          }`}
          onClick={() => {
            setMobileTab('coach');
            setActiveSideTab('coach');
          }}
        >
          <Icon name="coach" size={16} />
          <span>Walkthrough</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-nav__btn ${
            mobileTab === 'moves' ? 'mobile-bottom-nav__btn--active' : ''
          }`}
          onClick={() => setMobileTab('moves')}
        >
          <Icon name="list" size={16} />
          <span>Moves</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-nav__btn ${
            mobileTab === 'settings' ? 'mobile-bottom-nav__btn--active' : ''
          }`}
          onClick={() => {
            if (mobileTab !== 'settings') {
              handleClearTransientOverlaysForUi();
            }
            setMobileTab('settings');
            setActiveSideTab('settings');
          }}
        >
          <Icon name="settings" size={16} />
          <span>Settings</span>
        </button>
      </nav>

      <PromotionDialog
        pendingPromotion={tryBetter?.pendingPromotion ?? null}
        onSelect={(piece) => {
          const p = tryBetter?.pendingPromotion;
          if (!p) return;
          void commitTryBetterMove(p.from, p.to, piece);
        }}
        onCancel={() =>
          setTryBetter((prev) =>
            prev ? { ...prev, pendingPromotion: null } : null,
          )
        }
      />
    </div>
  );
}

export default ReviewScreen;
