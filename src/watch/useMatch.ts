import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Chess,
  DEFAULT_POSITION,
  type Color,
  type PieceSymbol,
  type Square,
} from 'chess.js';
import { classifyMove } from '../analysis/classify';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { computeAverageAccuracy } from '../coach/explain';
import type { ExplanationStyle } from '../coach/types';
import { Engine } from '../engine/Engine';
import {
  applyStrengthPlanToEngine,
  type ResolvedBotEnginePlan,
} from '../engine/strength';
import {
  formatBotDisplayLabel,
  normalizeBotName,
} from './names';
import type { AnalysisLine, EngineEvaluation } from '../engine/types';
import type {
  BoardOrientation,
  CapturedPiecesState,
  GameStatus,
  LastMove,
  MovePair,
  MoveRecord,
  PromotionPiece,
} from '../game/types';
import { detectOpeningName } from '../history/openings';
import {
  createSavedGameId,
  type SavedGame,
  type SavedGameResult,
} from '../history/storage';
import { playSound, type SoundSettings } from '../utils/sounds';
import { getVoiceChannelEnabled } from '../voice/voiceStore';
import {
  buildWatchMoveCommentary,
  requestWatchGeminiCommentary,
  type WatchCommentaryItem,
  type WatchCommentarySettings,
} from './commentary';
import {
  checkMaxLengthDraw,
  checkStandardDraw,
  evaluateGoingNowhereDraw,
  getDrawReasonMeta,
  type AnalyzedPlyEval,
  type GoingNowhereStatus,
  type WatchDrawReason,
  type WatchDrawRulesSettings,
} from './drawRules';
import {
  pickRandomShortOpening,
  validateCustomFen,
  type WatchMatchConfig,
} from './openings';
import { detectPunishment, type PunishResult } from './punish';
import {
  buildAnnotatedWatchPgn,
  buildWatchMatchReport,
  requestWatchGeminiVerdict,
  type WatchMatchReport,
} from './report';
import {
  evaluateDecidedStreak,
  getWatchGameStatus,
  type WatchCustomTermination,
  type WhitePerspectiveEval,
} from './rules';

export type MatchState = 'idle' | 'running' | 'paused' | 'finished';
export type MatchSpeedMultiplier = 0.5 | 1 | 2 | 4;

const MAX_CACHE_ENTRIES = 500;
const MAX_WAIT_FOR_COACH_MS = 15_000;
const COACH_WAIT_POLL_MS = 120;

const PIECE_VALUES: Record<PieceSymbol, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
  k: 0,
};

const PIECE_SORT_ORDER: Record<PieceSymbol, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  k: 5,
};

function sortCaptured(pieces: PieceSymbol[]): PieceSymbol[] {
  return [...pieces].sort(
    (a, b) => PIECE_SORT_ORDER[a] - PIECE_SORT_ORDER[b],
  );
}

function getBoardMaterialAdvantage(chess: Chess): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const val = PIECE_VALUES[cell.type];
      score += cell.color === 'w' ? val : -val;
    }
  }
  return score;
}

function findCheckedKingSquare(chess: Chess): Square | null {
  if (!chess.isCheck()) return null;
  const kingSquares = chess.findPiece({ type: 'k', color: chess.turn() });
  return kingSquares[0] ?? null;
}

function getSideToMoveFromFen(fen: string): Color {
  const parts = fen.split(' ');
  return parts[1] === 'b' ? 'b' : 'w';
}

function lineToWhiteEval(
  fen: string,
  line: AnalysisLine | undefined,
): EngineEvaluation {
  if (!line) {
    return { cp: 0, mate: null };
  }
  const sideToMove = getSideToMoveFromFen(fen);
  const sign = sideToMove === 'w' ? 1 : -1;
  return {
    cp: line.cp !== null ? line.cp * sign : null,
    mate: line.mate !== null ? line.mate * sign : null,
  };
}

interface WatchSnapshot {
  initialFen: string;
  history: MoveRecord[];
  liveFen: string;
  turn: Color;
}

interface PendingAnalysisItem {
  ply: number;
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  playerLabel: string;
}

function buildSnapshotFromChess(
  chess: Chess,
  initialFen: string,
): WatchSnapshot {
  const verbose = chess.history({ verbose: true });
  const startMoveNum =
    Number.parseInt(initialFen.split(' ')[5] ?? '1', 10) || 1;
  const startTurn = getSideToMoveFromFen(initialFen);

  const history: MoveRecord[] = verbose.map((move, idx) => {
    const offset = startTurn === 'b' ? idx + 1 : idx;
    return {
      ply: idx + 1,
      moveNumber: startMoveNum + Math.floor(offset / 2),
      color: move.color,
      from: move.from,
      to: move.to,
      san: move.san,
      fenBefore: move.before,
      fenAfter: move.after,
      piece: move.piece,
      captured: move.captured,
      promotion: move.promotion,
    };
  });

  return {
    initialFen,
    history,
    liveFen: chess.fen(),
    turn: chess.turn(),
  };
}

function createInitialMatchSetup(
  config: WatchMatchConfig,
  excludeOpeningId: string | null,
  savedGame?: SavedGame | null,
): {
  chess: Chess;
  initialFen: string;
  openingTitle: string;
  pickedOpeningId: string | null;
  snapshot: WatchSnapshot;
  storedRecords: Record<number, ClassifiedMoveRecord>;
  storedEvalByFen: Record<string, EngineEvaluation>;
  initialTermination: WatchCustomTermination | null;
  initialDrawReason: WatchDrawReason | null;
  isSavedReview: boolean;
} {
  if (savedGame && savedGame.mode === 'watch') {
    const initialFen = savedGame.watchMeta?.initialFen || DEFAULT_POSITION;
    const chess = new Chess();
    let loadedPgn = false;
    if (savedGame.pgn.trim()) {
      try {
        chess.loadPgn(savedGame.pgn);
        loadedPgn = true;
      } catch {
        loadedPgn = false;
      }
    }
    if (!loadedPgn) {
      try {
        chess.load(savedGame.finalFen || initialFen);
      } catch {
        chess.reset();
      }
    }

    const snapshot = buildSnapshotFromChess(chess, initialFen);
    const storedRecords: Record<number, ClassifiedMoveRecord> = {};
    const storedEvalByFen: Record<string, EngineEvaluation> = {};

    for (const rec of savedGame.moveRecords) {
      storedRecords[rec.ply] = rec;
      const sign = rec.color === 'w' ? 1 : -1;
      storedEvalByFen[rec.fenAfter] = {
        cp: rec.evalAfterCp * sign,
        mate: rec.mateAfter !== null ? rec.mateAfter * sign : null,
      };
    }

    const drawReason = savedGame.drawReason ?? null;
    const winner = savedGame.watchMeta?.winner ?? null;
    let initialTermination: WatchCustomTermination | null = null;
    if (drawReason) {
      initialTermination = { kind: 'draw', reason: drawReason };
    } else if (winner === null && !chess.isGameOver()) {
      initialTermination = { kind: 'stopped' };
    } else if (winner !== null && !chess.isCheckmate()) {
      initialTermination = { kind: 'auto-stop', winner };
    }

    return {
      chess,
      initialFen,
      openingTitle: savedGame.opening || 'Standard start',
      pickedOpeningId: excludeOpeningId,
      snapshot,
      storedRecords,
      storedEvalByFen,
      initialTermination,
      initialDrawReason: drawReason,
      isSavedReview: true,
    };
  }

  const chess = new Chess();
  let initialFen = DEFAULT_POSITION;
  let openingTitle = 'Standard start';
  let pickedOpeningId = excludeOpeningId;

  if (config.openingMode === 'custom-fen') {
    const check = validateCustomFen(config.customFen);
    if (check.valid && check.normalizedFen) {
      chess.load(check.normalizedFen);
      initialFen = check.normalizedFen;
      openingTitle = 'Custom FEN';
    }
  } else if (config.openingMode === 'random-short') {
    const picked = pickRandomShortOpening(excludeOpeningId);
    pickedOpeningId = picked.id;
    openingTitle = picked.name;
    for (const san of picked.moves) {
      try {
        chess.move(san);
      } catch {
        break;
      }
    }
  }

  return {
    chess,
    initialFen,
    openingTitle,
    pickedOpeningId,
    snapshot: buildSnapshotFromChess(chess, initialFen),
    storedRecords: {},
    storedEvalByFen: {},
    initialTermination: null,
    initialDrawReason: null,
    isSavedReview: false,
  };
}

export interface UseMatchOptions {
  initialConfig: WatchMatchConfig;
  savedWatchGame?: SavedGame | null;
  analysisDepth: number;
  drawRules: WatchDrawRulesSettings;
  commentarySettings: WatchCommentarySettings;
  coachStyle: ExplanationStyle;
  showBoardBubble: boolean;
  isCoachSpeaking: boolean;
  soundSettings: SoundSettings;
  isMuted: boolean;
  onWorkerFailure: (message: string) => void;
  onLiveCommentary: (item: WatchCommentaryItem) => void;
  onUpdateLiveCommentaryText: (ply: number, text: string) => void;
  onSaveFinishedMatch: (game: SavedGame) => void;
}

export function useMatch({
  initialConfig,
  savedWatchGame = null,
  analysisDepth,
  drawRules,
  commentarySettings,
  coachStyle,
  showBoardBubble,
  isCoachSpeaking,
  soundSettings,
  isMuted,
  onWorkerFailure,
  onLiveCommentary,
  onUpdateLiveCommentaryText,
  onSaveFinishedMatch,
}: UseMatchOptions) {
  const [initialSetup] = useState(() =>
    createInitialMatchSetup(initialConfig, null, savedWatchGame),
  );
  const [config, setConfig] = useState<WatchMatchConfig>(() => {
    if (savedWatchGame?.watchMeta?.config) {
      return {
        ...savedWatchGame.watchMeta.config,
        whiteName: normalizeBotName(
          savedWatchGame.watchMeta.whiteName ??
            savedWatchGame.watchMeta.config.whiteName,
          'w',
        ),
        blackName: normalizeBotName(
          savedWatchGame.watchMeta.blackName ??
            savedWatchGame.watchMeta.config.blackName,
          'b',
        ),
      };
    }
    if (savedWatchGame?.watchMeta) {
      return {
        ...initialConfig,
        whiteName: normalizeBotName(savedWatchGame.watchMeta.whiteName, 'w'),
        blackName: normalizeBotName(savedWatchGame.watchMeta.blackName, 'b'),
        whiteRating: savedWatchGame.watchMeta.whiteRating,
        blackRating: savedWatchGame.watchMeta.blackRating,
      };
    }
    return {
      ...initialConfig,
      whiteName: normalizeBotName(initialConfig.whiteName, 'w'),
      blackName: normalizeBotName(initialConfig.blackName, 'b'),
    };
  });

  const [isSavedReviewMode, setIsSavedReviewMode] = useState(
    initialSetup.isSavedReview,
  );
  const [matchState, setMatchState] = useState<MatchState>(
    initialSetup.isSavedReview ? 'finished' : 'idle',
  );
  const [speedMultiplier, setSpeedMultiplier] =
    useState<MatchSpeedMultiplier>(1);
  const [boardOrientation, setBoardOrientation] =
    useState<BoardOrientation>('white');
  const [engineLoading, setEngineLoading] = useState(!initialSetup.isSavedReview);
  const [termination, setTermination] = useState<WatchCustomTermination | null>(
    initialSetup.initialTermination,
  );
  const [drawReason, setDrawReason] = useState<WatchDrawReason | null>(
    initialSetup.initialDrawReason,
  );
  const [openingTitle, setOpeningTitle] = useState<string>(
    initialSetup.openingTitle,
  );
  const [whitePlan, setWhitePlan] = useState<ResolvedBotEnginePlan | null>(null);
  const [blackPlan, setBlackPlan] = useState<ResolvedBotEnginePlan | null>(null);
  const [snapshot, setSnapshot] = useState<WatchSnapshot>(initialSetup.snapshot);
  const [viewIndex, setViewIndex] = useState(initialSetup.snapshot.history.length);
  const [recordsByPly, setRecordsByPly] = useState<
    Record<number, ClassifiedMoveRecord>
  >(initialSetup.storedRecords);
  const [analyzingPlies, setAnalyzingPlies] = useState<number[]>([]);
  const [evalByFen, setEvalByFen] = useState<Record<string, EngineEvaluation>>(
    initialSetup.storedEvalByFen,
  );
  const [goingNowhereStatus, setGoingNowhereStatus] =
    useState<GoingNowhereStatus>({
      isDraw: false,
      isBuilding: false,
      levelPlies: 0,
      levelFullMoves: 0,
      targetFullMoves: 12,
      quietPlies: 0,
      drawResult: null,
    });
  const [commentaryByPly, setCommentaryByPly] = useState<
    Record<number, WatchCommentaryItem>
  >({});
  const [punishByPly, setPunishByPly] = useState<Record<number, PunishResult>>(
    {},
  );
  const [latestCommentary, setLatestCommentary] =
    useState<WatchCommentaryItem | null>(null);
  const [geminiVerdictText, setGeminiVerdictText] = useState<string | null>(
    null,
  );
  const [sessionCounter, setSessionCounter] = useState(0);
  const [stepSignal, setStepSignal] = useState(0);
  const [isStepping, setIsStepping] = useState(false);
  const [matchStartedAt, setMatchStartedAt] = useState<string>(
    () => savedWatchGame?.dateIso ?? new Date().toISOString(),
  );
  const [queuedAnalysisCount, setQueuedAnalysisCount] = useState(0);

  const chessRef = useRef<Chess>(initialSetup.chess);
  const initialFenRef = useRef<string>(initialSetup.initialFen);
  const initialHistoryForAnalysisRef = useRef<MoveRecord[]>(
    initialSetup.snapshot.history,
  );
  const snapshotRef = useRef<WatchSnapshot>(initialSetup.snapshot);
  const recordsByPlyRef = useRef<Record<number, ClassifiedMoveRecord>>(
    initialSetup.storedRecords,
  );
  const whiteEngineRef = useRef<Engine | null>(null);
  const blackEngineRef = useRef<Engine | null>(null);
  const analysisEngineRef = useRef<Engine | null>(null);
  const whitePlanRef = useRef<ResolvedBotEnginePlan | null>(null);
  const blackPlanRef = useRef<ResolvedBotEnginePlan | null>(null);
  const analysisCacheRef = useRef<Map<string, AnalysisLine[]>>(new Map());
  const analysisQueueRef = useRef<PendingAnalysisItem[]>([]);
  const analysisProcessingRef = useRef(false);
  const sessionIdRef = useRef(0);
  const matchIdRef = useRef<string>(
    savedWatchGame?.id ?? createSavedGameId(),
  );
  const hasSavedCurrentMatchRef = useRef<boolean>(initialSetup.isSavedReview);
  const paceTimerRef = useRef<number | null>(null);
  const coachWaitIntervalRef = useRef<number | null>(null);
  const lastOpeningIdRef = useRef<string | null>(initialSetup.pickedOpeningId);
  const wasDrawBuildingRef = useRef(false);
  const isLiveRef = useRef(true);
  const matchStateRef = useRef<MatchState>(
    initialSetup.isSavedReview ? 'finished' : 'idle',
  );
  const configRef = useRef(config);
  const speedRef = useRef(speedMultiplier);
  const depthRef = useRef(analysisDepth);
  const drawRulesRef = useRef(drawRules);
  const commentarySettingsRef = useRef(commentarySettings);
  const coachStyleRef = useRef(coachStyle);
  const showBoardBubbleRef = useRef(showBoardBubble);
  const isCoachSpeakingRef = useRef(isCoachSpeaking);
  const lastCommentedSideRef = useRef<Color | null>(null);
  const activeBubbleUntilRef = useRef<number>(0);
  const soundSettingsRef = useRef(soundSettings);
  const isMutedRef = useRef(isMuted);
  const onWorkerFailureRef = useRef(onWorkerFailure);
  const onLiveCommentaryRef = useRef(onLiveCommentary);
  const onUpdateLiveCommentaryTextRef = useRef(onUpdateLiveCommentaryText);
  const onSaveFinishedMatchRef = useRef(onSaveFinishedMatch);
  const whiteEvalsByPlyRef = useRef<Map<number, WhitePerspectiveEval>>(
    new Map(),
  );
  const analyzedEvalsByPlyRef = useRef<Map<number, AnalyzedPlyEval>>(new Map());

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    recordsByPlyRef.current = recordsByPly;
  }, [recordsByPly]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    depthRef.current = analysisDepth;
  }, [analysisDepth]);

  useEffect(() => {
    drawRulesRef.current = drawRules;
  }, [drawRules]);

  useEffect(() => {
    commentarySettingsRef.current = commentarySettings;
  }, [commentarySettings]);

  useEffect(() => {
    coachStyleRef.current = coachStyle;
  }, [coachStyle]);

  useEffect(() => {
    showBoardBubbleRef.current = showBoardBubble;
  }, [showBoardBubble]);

  useEffect(() => {
    isCoachSpeakingRef.current = isCoachSpeaking;
  }, [isCoachSpeaking]);

  useEffect(() => {
    soundSettingsRef.current = soundSettings;
  }, [soundSettings]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    onWorkerFailureRef.current = onWorkerFailure;
  }, [onWorkerFailure]);

  useEffect(() => {
    onLiveCommentaryRef.current = onLiveCommentary;
  }, [onLiveCommentary]);

  useEffect(() => {
    onUpdateLiveCommentaryTextRef.current = onUpdateLiveCommentaryText;
  }, [onUpdateLiveCommentaryText]);

  useEffect(() => {
    onSaveFinishedMatchRef.current = onSaveFinishedMatch;
  }, [onSaveFinishedMatch]);

  useEffect(() => {
    matchStateRef.current = matchState;
  }, [matchState]);

  const whiteShortName = useMemo(
    () => normalizeBotName(config.whiteName, 'w'),
    [config.whiteName],
  );
  const blackShortName = useMemo(
    () => normalizeBotName(config.blackName, 'b'),
    [config.blackName],
  );
  const whiteBotName = useMemo(
    () => formatBotDisplayLabel(whiteShortName, config.whiteRating),
    [config.whiteRating, whiteShortName],
  );
  const blackBotName = useMemo(
    () => formatBotDisplayLabel(blackShortName, config.blackRating),
    [blackShortName, config.blackRating],
  );

  const clearPaceTimers = useCallback(() => {
    if (paceTimerRef.current !== null) {
      window.clearTimeout(paceTimerRef.current);
      paceTimerRef.current = null;
    }
    if (coachWaitIntervalRef.current !== null) {
      window.clearInterval(coachWaitIntervalRef.current);
      coachWaitIntervalRef.current = null;
    }
  }, []);

  const terminateBotWorkersOnly = useCallback(() => {
    clearPaceTimers();
    whiteEngineRef.current?.destroy();
    whiteEngineRef.current = null;
    blackEngineRef.current?.destroy();
    blackEngineRef.current = null;
  }, [clearPaceTimers]);

  const terminateAnalysisWorkerOnly = useCallback(() => {
    analysisQueueRef.current = [];
    analysisProcessingRef.current = false;
    analysisEngineRef.current?.destroy();
    analysisEngineRef.current = null;
  }, []);

  const destroyBotWorkers = useCallback(() => {
    terminateBotWorkersOnly();
    setIsStepping(false);
  }, [terminateBotWorkersOnly]);

  const destroyAnalysisWorker = useCallback(() => {
    terminateAnalysisWorkerOnly();
    setAnalyzingPlies([]);
    setQueuedAnalysisCount(0);
  }, [terminateAnalysisWorkerOnly]);

  const destroyAllWorkers = useCallback(() => {
    sessionIdRef.current += 1;
    terminateBotWorkersOnly();
    terminateAnalysisWorkerOnly();
  }, [terminateAnalysisWorkerOnly, terminateBotWorkersOnly]);

  const finishMatch = useCallback(
    (
      customTermination: WatchCustomTermination | null,
      resolvedDrawReason: WatchDrawReason | null = null,
      options?: { playDrawSound?: boolean },
    ) => {
      setTermination(customTermination);
      setDrawReason(resolvedDrawReason);
      setMatchState('finished');
      matchStateRef.current = 'finished';
      destroyBotWorkers();

      if (options?.playDrawSound) {
        playSound('draw', soundSettingsRef.current, isMutedRef.current);
      }

      if (
        !analysisProcessingRef.current &&
        analysisQueueRef.current.length === 0
      ) {
        destroyAnalysisWorker();
      }
    },
    [destroyAnalysisWorker, destroyBotWorkers],
  );

  const cacheAnalysisLines = useCallback((fen: string, lines: AnalysisLine[]) => {
    const cache = analysisCacheRef.current;
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
    cache.set(fen, lines);
    const whiteEval = lineToWhiteEval(fen, lines[0]);
    setEvalByFen((prev) => ({ ...prev, [fen]: whiteEval }));
  }, []);

  const analyzeFenCached = useCallback(
    async (
      fen: string,
      activeSessionId: number,
    ): Promise<AnalysisLine[] | null> => {
      const cached = analysisCacheRef.current.get(fen);
      if (cached) {
        return cached;
      }

      const engine = analysisEngineRef.current;
      if (!engine || sessionIdRef.current !== activeSessionId) {
        return null;
      }

      const lines = await engine.analyze(fen, {
        depth: depthRef.current,
        multiPV: 3,
        timeoutMs: 12000,
      });

      if (sessionIdRef.current !== activeSessionId || !lines) {
        return null;
      }

      cacheAnalysisLines(fen, lines);
      return lines;
    },
    [cacheAnalysisLines],
  );

  const processAnalysisQueue = useCallback(
    async (activeSessionId: number) => {
      if (analysisProcessingRef.current) return;
      analysisProcessingRef.current = true;

      try {
        while (
          analysisQueueRef.current.length > 0 &&
          sessionIdRef.current === activeSessionId
        ) {
          const item = analysisQueueRef.current.shift()!;
          setQueuedAnalysisCount(analysisQueueRef.current.length);
          setAnalyzingPlies((prev) =>
            prev.includes(item.ply) ? prev : [...prev, item.ply],
          );

          const linesBefore = await analyzeFenCached(
            item.fenBefore,
            activeSessionId,
          );
          if (sessionIdRef.current !== activeSessionId) break;

          let linesAfter: AnalysisLine[] = [];
          let isTerminalAfter = false;
          try {
            const afterChess = new Chess(item.fenAfter);
            isTerminalAfter = afterChess.isGameOver();
          } catch {
            isTerminalAfter = false;
          }

          if (!isTerminalAfter) {
            const fetchedAfter = await analyzeFenCached(
              item.fenAfter,
              activeSessionId,
            );
            if (sessionIdRef.current !== activeSessionId) break;
            linesAfter = fetchedAfter ?? [];
          }

          if (linesBefore && linesBefore.length > 0) {
            const baseRecord = classifyMove({
              ply: item.ply,
              san: item.san,
              uci: item.uci,
              color: item.color,
              fenBefore: item.fenBefore,
              fenAfter: item.fenAfter,
              linesBefore,
              linesAfter,
            });
            if (!baseRecord) {
              setAnalyzingPlies((prev) => prev.filter((p) => p !== item.ply));
              continue;
            }

            const record: ClassifiedMoveRecord = {
              ...baseRecord,
              playerLabel: item.playerLabel,
            };

            if (sessionIdRef.current !== activeSessionId) break;

            const nextRecordsMap = {
              ...recordsByPlyRef.current,
              [item.ply]: record,
            };
            recordsByPlyRef.current = nextRecordsMap;
            setRecordsByPly(nextRecordsMap);

            // Track White-perspective evaluation for auto-stop and going-nowhere draw rules
            const whiteEval: WhitePerspectiveEval = isTerminalAfter
              ? { cp: 0, mate: null }
              : lineToWhiteEval(item.fenAfter, linesAfter[0]);
            whiteEvalsByPlyRef.current.set(item.ply, whiteEval);
            analyzedEvalsByPlyRef.current.set(item.ply, {
              ply: item.ply,
              whiteCp: whiteEval.cp,
              whiteMate: whiteEval.mate,
            });

            // Evaluate "going nowhere" draw counter strictly on finished analyses
            const gnStatus = evaluateGoingNowhereDraw({
              history: snapshotRef.current.history,
              analyzedByPly: analyzedEvalsByPlyRef.current,
              currentFen: snapshotRef.current.liveFen,
              settings: drawRulesRef.current,
            });
            setGoingNowhereStatus(gnStatus);

            const drawCounterJustStarted =
              gnStatus.isBuilding && !wasDrawBuildingRef.current;
            if (gnStatus.isBuilding) {
              wasDrawBuildingRef.current = true;
            } else if (gnStatus.levelFullMoves === 0) {
              wasDrawBuildingRef.current = false;
            }

            // Punish detection & live commentary
            const gameMove = snapshotRef.current.history.find(
              (m) => m.ply === item.ply,
            );
            if (gameMove) {
              const prevMove =
                item.ply > 1
                  ? snapshotRef.current.history.find(
                      (m) => m.ply === item.ply - 1,
                    )
                  : undefined;
              const prevRec = prevMove ? nextRecordsMap[prevMove.ply] : undefined;
              const wShort = normalizeBotName(configRef.current.whiteName, 'w');
              const bShort = normalizeBotName(configRef.current.blackName, 'b');
              const botRatings = [
                configRef.current.whiteRating,
                configRef.current.blackRating,
              ];
              const sayNamesMode = commentarySettingsRef.current.sayNamesMode;
              const punish =
                prevMove && prevRec
                  ? detectPunishment({
                      previousMove: prevMove,
                      previousRecord: prevRec,
                      previousBotName: prevMove.color === 'w' ? wShort : bShort,
                      currentMove: gameMove,
                      currentRecord: record,
                      currentBotName: gameMove.color === 'w' ? wShort : bShort,
                      sayNamesMode,
                      botRatings,
                    })
                  : null;

              if (punish) {
                setPunishByPly((prev) => ({ ...prev, [item.ply]: punish }));
              }

              const commentaryItem = buildWatchMoveCommentary({
                move: gameMove,
                record,
                botName: gameMove.color === 'w' ? wShort : bShort,
                style: coachStyleRef.current,
                sayNamesMode,
                previousCommentedSide: lastCommentedSideRef.current,
                botRatings,
                punishResult: punish,
                drawCounterJustStarted,
              });

              setCommentaryByPly((prev) => ({
                ...prev,
                [item.ply]: commentaryItem,
              }));

              const mode = commentarySettingsRef.current.mode;
              const isLatestOrNearLive =
                item.ply >= snapshotRef.current.history.length - 1;
              const shouldEmitLive =
                matchStateRef.current === 'running' &&
                isLatestOrNearLive &&
                mode !== 'silent' &&
                (mode === 'every-move' || commentaryItem.isKeyMoment);

              if (shouldEmitLive) {
                const coachActivelySpeaking =
                  getVoiceChannelEnabled('watch') &&
                  isCoachSpeakingRef.current;
                if (!coachActivelySpeaking || commentaryItem.isCritical) {
                  lastCommentedSideRef.current = gameMove.color;
                  // Compute reading-time window for muted-voice silent bubble wait:
                  // capped at (words * 250 ms + 800 ms) and only when a bubble is visible.
                  const wordCount = commentaryItem.text
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean).length;
                  const readingMs = Math.min(
                    MAX_WAIT_FOR_COACH_MS,
                    wordCount * 250 + 800,
                  );
                  activeBubbleUntilRef.current = performance.now() + readingMs;

                  setLatestCommentary(commentaryItem);
                  onLiveCommentaryRef.current(commentaryItem);

                  // Optional non-blocking Gemini rewrite for key moments
                  if (commentaryItem.isKeyMoment) {
                    void requestWatchGeminiCommentary({
                      item: commentaryItem,
                      record,
                      style: coachStyleRef.current,
                      sayNamesMode,
                      botRatings,
                    }).then((rewritten) => {
                      if (
                        !rewritten ||
                        sessionIdRef.current !== activeSessionId
                      ) {
                        return;
                      }
                      setCommentaryByPly((prev) => {
                        const existing = prev[item.ply];
                        if (!existing) return prev;
                        return {
                          ...prev,
                          [item.ply]: {
                            ...existing,
                            text: rewritten,
                            isGemini: true,
                            lessonStep: {
                              ...existing.lessonStep,
                              text: rewritten,
                            },
                          },
                        };
                      });
                      setLatestCommentary((prev) =>
                        prev && prev.ply === item.ply
                          ? {
                              ...prev,
                              text: rewritten,
                              isGemini: true,
                              lessonStep: {
                                ...prev.lessonStep,
                                text: rewritten,
                              },
                            }
                          : prev,
                      );
                      onUpdateLiveCommentaryTextRef.current(
                        item.ply,
                        rewritten,
                      );
                    });
                  }
                }
              }
            }

            // Check going-nowhere draw trigger
            if (gnStatus.isDraw && matchStateRef.current !== 'finished') {
              finishMatch({ kind: 'draw', reason: 'agreement' }, 'agreement', {
                playDrawSound: true,
              });
            } else if (
              configRef.current.autoStopDecided &&
              matchStateRef.current !== 'finished'
            ) {
              const ordered = Array.from(whiteEvalsByPlyRef.current.entries())
                .sort(([a], [b]) => a - b)
                .map(([, ev]) => ev);
              const decided = evaluateDecidedStreak(ordered);
              if (decided.decided && decided.winner) {
                finishMatch({ kind: 'auto-stop', winner: decided.winner }, null);
              }
            }
          }

          setAnalyzingPlies((prev) => prev.filter((p) => p !== item.ply));
        }
      } finally {
        analysisProcessingRef.current = false;
        if (sessionIdRef.current === activeSessionId) {
          setAnalyzingPlies([]);
          if (
            matchStateRef.current === 'finished' &&
            analysisQueueRef.current.length === 0
          ) {
            destroyAnalysisWorker();
          }
        }
      }
    },
    [analyzeFenCached, destroyAnalysisWorker, finishMatch],
  );

  const enqueueMoveForAnalysis = useCallback(
    (item: PendingAnalysisItem, activeSessionId: number) => {
      analysisQueueRef.current.push(item);
      setQueuedAnalysisCount(analysisQueueRef.current.length);
      void processAnalysisQueue(activeSessionId);
    },
    [processAnalysisQueue],
  );

  // Initialize workers for a live Watch match session (skipped when reopening a saved Watch game).
  useEffect(() => {
    if (isSavedReviewMode) {
      return;
    }

    const activeSessionId = sessionIdRef.current + 1;
    sessionIdRef.current = activeSessionId;

    terminateBotWorkersOnly();
    terminateAnalysisWorkerOnly();
    analysisCacheRef.current.clear();
    whiteEvalsByPlyRef.current.clear();
    analyzedEvalsByPlyRef.current.clear();
    wasDrawBuildingRef.current = false;

    // Check immediate draw/terminal state on Custom FEN (e.g. stalemate or K vs K)
    const initialChess = chessRef.current;
    const immediateDraw = checkStandardDraw(initialChess, drawRulesRef.current);
    if (immediateDraw || initialChess.isCheckmate()) {
      const timer = window.setTimeout(() => {
        if (sessionIdRef.current !== activeSessionId) return;
        setEngineLoading(false);
        if (immediateDraw) {
          finishMatch(
            { kind: 'draw', reason: immediateDraw.reason },
            immediateDraw.reason,
            { playDrawSound: true },
          );
        } else {
          playSound('win', soundSettingsRef.current, isMutedRef.current);
          finishMatch(null, null);
        }
      }, 0);
      return () => {
        window.clearTimeout(timer);
      };
    }

    const whiteBot = new Engine();
    const blackBot = new Engine();
    const analyzer = new Engine();
    whiteEngineRef.current = whiteBot;
    blackEngineRef.current = blackBot;
    analysisEngineRef.current = analyzer;

    let cancelled = false;

    void Promise.all([whiteBot.init(), blackBot.init(), analyzer.init()])
      .then(() => {
        if (cancelled || sessionIdRef.current !== activeSessionId) {
          whiteBot.destroy();
          blackBot.destroy();
          analyzer.destroy();
          return;
        }

        const wPlan = applyStrengthPlanToEngine(whiteBot, config.whiteRating);
        const bPlan = applyStrengthPlanToEngine(blackBot, config.blackRating);
        whitePlanRef.current = wPlan;
        blackPlanRef.current = bPlan;
        setWhitePlan(wPlan);
        setBlackPlan(bPlan);

        const analyzerCaps = analyzer.getUciCapabilities();
        if (analyzerCaps.hasLimitStrength) {
          analyzer.setOption('UCI_LimitStrength', false);
        }
        analyzer.setSkillLevel(20);

        setEngineLoading(false);

        const wName = formatBotDisplayLabel(
          normalizeBotName(config.whiteName, 'w'),
          config.whiteRating,
        );
        const bName = formatBotDisplayLabel(
          normalizeBotName(config.blackName, 'b'),
          config.blackRating,
        );
        for (const move of initialHistoryForAnalysisRef.current) {
          enqueueMoveForAnalysis(
            {
              ply: move.ply,
              san: move.san,
              uci: `${move.from}${move.to}${move.promotion ?? ''}`,
              color: move.color,
              fenBefore: move.fenBefore,
              fenAfter: move.fenAfter,
              playerLabel: move.color === 'w' ? wName : bName,
            },
            activeSessionId,
          );
        }

        setMatchState('running');
        matchStateRef.current = 'running';
      })
      .catch((err: unknown) => {
        if (cancelled || sessionIdRef.current !== activeSessionId) {
          return;
        }
        destroyAllWorkers();
        setEngineLoading(false);
        setMatchState('idle');
        const detail =
          err instanceof Error && err.message
            ? err.message
            : 'Could not load the Stockfish engine worker.';
        onWorkerFailureRef.current(detail);
      });

    return () => {
      cancelled = true;
      destroyAllWorkers();
    };
  }, [
    config,
    destroyAllWorkers,
    enqueueMoveForAnalysis,
    finishMatch,
    isSavedReviewMode,
    sessionCounter,
    terminateAnalysisWorkerOnly,
    terminateBotWorkersOnly,
  ]);

  // Terminate all workers cleanly on pagehide / beforeunload
  useEffect(() => {
    const handleUnload = () => {
      destroyAllWorkers();
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [destroyAllWorkers]);

  const applyBotMove = useCallback(
    (uci: string, activeSessionId: number) => {
      if (sessionIdRef.current !== activeSessionId) return;
      const chess = chessRef.current;
      if (chess.isCheckmate() || chess.isStalemate()) {
        const stdDraw = checkStandardDraw(chess, drawRulesRef.current);
        finishMatch(
          stdDraw ? { kind: 'draw', reason: stdDraw.reason } : null,
          stdDraw?.reason ?? null,
          { playDrawSound: Boolean(stdDraw) },
        );
        return;
      }
      if (uci.length < 4) return;

      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promotion =
        uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined;

      try {
        const executed = chess.move({ from, to, promotion });
        const nextSnap = buildSnapshotFromChess(chess, initialFenRef.current);
        snapshotRef.current = nextSnap;

        // Check checkmate, standard Watch draw rules, and configurable max-length draw
        const isMate = chess.isCheckmate();
        const standardDraw = !isMate
          ? checkStandardDraw(chess, drawRulesRef.current)
          : null;
        const maxLengthDraw =
          !isMate && !standardDraw
            ? checkMaxLengthDraw(nextSnap.history.length, drawRulesRef.current)
            : null;
        const activeDraw = standardDraw ?? maxLengthDraw;

        if (isMate) {
          playSound('win', soundSettingsRef.current, isMutedRef.current);
        } else if (activeDraw) {
          playSound('draw', soundSettingsRef.current, isMutedRef.current);
        } else {
          playSound(
            executed.isCapture() ? 'capture' : 'move',
            soundSettingsRef.current,
            isMutedRef.current,
          );
          if (chess.isCheck()) {
            playSound('check', soundSettingsRef.current, isMutedRef.current);
          }
        }

        const wasLive = isLiveRef.current;
        setSnapshot(nextSnap);
        if (wasLive) {
          setViewIndex(nextSnap.history.length);
        }

        const wName = formatBotDisplayLabel(
          normalizeBotName(configRef.current.whiteName, 'w'),
          configRef.current.whiteRating,
        );
        const bName = formatBotDisplayLabel(
          normalizeBotName(configRef.current.blackName, 'b'),
          configRef.current.blackRating,
        );

        enqueueMoveForAnalysis(
          {
            ply: nextSnap.history.length,
            san: executed.san,
            uci: `${executed.from}${executed.to}${executed.promotion ?? ''}`,
            color: executed.color,
            fenBefore: executed.before,
            fenAfter: executed.after,
            playerLabel: executed.color === 'w' ? wName : bName,
          },
          activeSessionId,
        );

        if (isMate) {
          finishMatch(null, null);
          return;
        }

        if (activeDraw) {
          finishMatch(
            { kind: 'draw', reason: activeDraw.reason },
            activeDraw.reason,
          );
        }
      } catch {
        finishMatch({ kind: 'stopped' }, null);
      }
    },
    [enqueueMoveForAnalysis, finishMatch],
  );

  // Bot turn loop: runs one bot at a time when `running` OR during `stepSignal` while `paused`.
  // Respects "Wait for the coach to finish before the next move" (capped at 15s).
  useEffect(() => {
    if (engineLoading || isSavedReviewMode) return;
    const shouldPlayOne = matchState === 'paused' && stepSignal > 0;
    if (matchState !== 'running' && !shouldPlayOne) {
      return;
    }

    const activeSessionId = sessionIdRef.current;
    const chess = chessRef.current;
    if (
      chess.isCheckmate() ||
      checkStandardDraw(chess, drawRulesRef.current) !== null ||
      checkMaxLengthDraw(snapshot.history.length, drawRulesRef.current) !== null
    ) {
      return;
    }

    const turn = snapshot.turn;
    const botEngine =
      turn === 'w' ? whiteEngineRef.current : blackEngineRef.current;
    const plan = turn === 'w' ? whitePlanRef.current : blackPlanRef.current;
    if (!botEngine) return;

    let cancelled = false;
    const thinkMs = Math.round(configRef.current.thinkTimeSec * 1000);
    const paceMs = shouldPlayOne
      ? 0
      : Math.round((configRef.current.movePaceSec * 1000) / speedRef.current);
    const startTime = performance.now();

    void botEngine
      .getBestMove(snapshot.liveFen, thinkMs, { depthCap: plan?.depthCap })
      .then((uci) => {
        if (cancelled || sessionIdRef.current !== activeSessionId) {
          return;
        }

        const commitNow = () => {
          if (cancelled || sessionIdRef.current !== activeSessionId) {
            return;
          }
          clearPaceTimers();
          if (shouldPlayOne) {
            setIsStepping(false);
            setStepSignal(0);
          }
          if (!uci) {
            finishMatch(null, null);
            return;
          }
          applyBotMove(uci, activeSessionId);
        };

        const commitAfterCoachIfNeeded = () => {
          if (cancelled || sessionIdRef.current !== activeSessionId) return;
          const settingsNow = commentarySettingsRef.current;
          const shouldWait =
            !shouldPlayOne &&
            settingsNow.mode !== 'silent' &&
            settingsNow.waitForCoach;

          if (!shouldWait) {
            commitNow();
            return;
          }

          // When commentary voice is muted, NEVER wait for speech.
          // Wait only for the capped reading-time delay if a bubble is visible.
          if (!getVoiceChannelEnabled('watch')) {
            const bubbleRemainingMs = showBoardBubbleRef.current
              ? activeBubbleUntilRef.current - performance.now()
              : 0;
            if (bubbleRemainingMs > 30) {
              clearPaceTimers();
              paceTimerRef.current = window.setTimeout(() => {
                paceTimerRef.current = null;
                commitNow();
              }, Math.min(bubbleRemainingMs, MAX_WAIT_FOR_COACH_MS));
            } else {
              commitNow();
            }
            return;
          }

          if (!isCoachSpeakingRef.current) {
            commitNow();
            return;
          }

          const waitStart = performance.now();
          coachWaitIntervalRef.current = window.setInterval(() => {
            if (cancelled || sessionIdRef.current !== activeSessionId) {
              clearPaceTimers();
              return;
            }
            const waitedMs = performance.now() - waitStart;
            if (
              !getVoiceChannelEnabled('watch') ||
              !isCoachSpeakingRef.current ||
              waitedMs >= MAX_WAIT_FOR_COACH_MS
            ) {
              commitNow();
            }
          }, COACH_WAIT_POLL_MS);
        };

        const elapsed = performance.now() - startTime;
        const remaining = Math.max(0, paceMs - elapsed);

        if (remaining > 15 && !shouldPlayOne) {
          clearPaceTimers();
          paceTimerRef.current = window.setTimeout(() => {
            paceTimerRef.current = null;
            commitAfterCoachIfNeeded();
          }, remaining);
        } else {
          commitAfterCoachIfNeeded();
        }
      });

    return () => {
      cancelled = true;
      clearPaceTimers();
      botEngine.cancel();
    };
  }, [
    applyBotMove,
    clearPaceTimers,
    engineLoading,
    finishMatch,
    isSavedReviewMode,
    matchStartedAt,
    matchState,
    snapshot.history.length,
    snapshot.liveFen,
    snapshot.turn,
    stepSignal,
  ]);

  const clampedViewIndex = Math.min(
    Math.max(viewIndex, 0),
    snapshot.history.length,
  );
  const isLive = clampedViewIndex === snapshot.history.length;

  useEffect(() => {
    isLiveRef.current = isLive;
  }, [isLive]);

  const displayedFen = useMemo(() => {
    if (clampedViewIndex === 0) {
      return snapshot.initialFen;
    }
    return snapshot.history[clampedViewIndex - 1]?.fenAfter ?? snapshot.liveFen;
  }, [
    clampedViewIndex,
    snapshot.history,
    snapshot.initialFen,
    snapshot.liveFen,
  ]);

  const lastMove = useMemo<LastMove | null>(() => {
    if (clampedViewIndex === 0) return null;
    const move = snapshot.history[clampedViewIndex - 1];
    return move ? { from: move.from, to: move.to } : null;
  }, [clampedViewIndex, snapshot.history]);

  const movePairs = useMemo<MovePair[]>(() => {
    const pairs: MovePair[] = [];
    const hist = snapshot.history;
    if (hist.length === 0) return pairs;

    let idx = 0;
    if (hist[0].color === 'b') {
      const firstBlack = hist[0];
      pairs.push({
        moveNumber: firstBlack.moveNumber,
        white: {
          ...firstBlack,
          ply: 0,
          color: 'w',
          san: '…',
        },
        black: firstBlack,
      });
      idx = 1;
    }

    for (; idx < hist.length; idx += 2) {
      pairs.push({
        moveNumber: hist[idx].moveNumber,
        white: hist[idx],
        black: hist[idx + 1],
      });
    }
    return pairs;
  }, [snapshot.history]);

  const {
    checkedKingSquare,
    capturedPieces,
    displayedCheckmateWinner,
  } = useMemo<{
    checkedKingSquare: Square | null;
    capturedPieces: CapturedPiecesState;
    displayedCheckmateWinner: Color | null;
  }>(() => {
    const viewedChess = new Chess(displayedFen);
    const byWhite: PieceSymbol[] = [];
    const byBlack: PieceSymbol[] = [];

    for (let i = 0; i < clampedViewIndex; i += 1) {
      const move = snapshot.history[i];
      if (!move?.captured) continue;
      if (move.color === 'w') {
        byWhite.push(move.captured);
      } else {
        byBlack.push(move.captured);
      }
    }

    const checkmateWinner: Color | null = viewedChess.isCheckmate()
      ? viewedChess.turn() === 'w'
        ? 'b'
        : 'w'
      : null;

    return {
      checkedKingSquare: findCheckedKingSquare(viewedChess),
      capturedPieces: {
        byWhite: sortCaptured(byWhite),
        byBlack: sortCaptured(byBlack),
        materialAdvantage: getBoardMaterialAdvantage(viewedChess),
      },
      displayedCheckmateWinner: checkmateWinner,
    };
  }, [clampedViewIndex, displayedFen, snapshot.history]);

  const gameStatus = useMemo<GameStatus>(() => {
    const liveChess = new Chess(snapshot.liveFen);
    return getWatchGameStatus(
      liveChess,
      termination,
      whiteBotName,
      blackBotName,
    );
  }, [blackBotName, snapshot.liveFen, termination, whiteBotName]);

  const detectedOpening = useMemo(() => {
    if (isSavedReviewMode) return openingTitle;
    if (config.openingMode === 'custom-fen') return 'Custom FEN';
    if (config.openingMode === 'random-short') return openingTitle;
    if (snapshot.history.length === 0) return 'Standard start';
    return detectOpeningName(snapshot.history.map((m) => m.san));
  }, [
    config.openingMode,
    isSavedReviewMode,
    openingTitle,
    snapshot.history,
  ]);

  const activeMove = useMemo<MoveRecord | null>(() => {
    if (clampedViewIndex === 0) return null;
    return snapshot.history[clampedViewIndex - 1] ?? null;
  }, [clampedViewIndex, snapshot.history]);

  const activeRecord = activeMove
    ? (recordsByPly[activeMove.ply] ?? null)
    : null;
  const isActiveAnalyzing = activeMove
    ? analyzingPlies.includes(activeMove.ply)
    : false;

  const boardBadgeSquare: Square | null =
    activeMove && activeRecord ? activeMove.to : null;

  const evaluation = useMemo<EngineEvaluation>(() => {
    const direct = evalByFen[displayedFen];
    if (direct) return direct;
    for (let i = clampedViewIndex - 1; i >= 0; i -= 1) {
      const fen = snapshot.history[i]?.fenAfter;
      if (fen && evalByFen[fen]) {
        return evalByFen[fen];
      }
    }
    return evalByFen[snapshot.initialFen] ?? { cp: 0, mate: null };
  }, [
    clampedViewIndex,
    displayedFen,
    evalByFen,
    snapshot.history,
    snapshot.initialFen,
  ]);

  const liveEvaluation = useMemo<EngineEvaluation>(() => {
    const direct = evalByFen[snapshot.liveFen];
    if (direct) return direct;
    for (let i = snapshot.history.length - 1; i >= 0; i -= 1) {
      const fen = snapshot.history[i]?.fenAfter;
      if (fen && evalByFen[fen]) {
        return evalByFen[fen];
      }
    }
    return { cp: 0, mate: null };
  }, [evalByFen, snapshot.history, snapshot.liveFen]);

  // Analysis progress for full-game report
  const analyzedCount = Object.keys(recordsByPly).length;
  const totalPlies = snapshot.history.length;
  const isFinishingAnalysis =
    matchState === 'finished' &&
    !isSavedReviewMode &&
    totalPlies > 0 &&
    analyzedCount < totalPlies &&
    (analyzingPlies.length > 0 || queuedAnalysisCount > 0);

  // Build MatchReport once match is finished (or reuse stored report for saved Watch games)
  const report = useMemo<WatchMatchReport | null>(() => {
    if (matchState !== 'finished') return null;
    if (isSavedReviewMode && savedWatchGame?.watchMeta?.report) {
      const stored = savedWatchGame.watchMeta.report;
      // Rebuild keyMoments lessonSteps if needed (they are plain JSON objects too)
      if (stored.keyMoments.length > 0 || snapshot.history.length === 0) {
        return {
          ...stored,
          verdictText: geminiVerdictText || stored.verdictText,
        };
      }
    }
    const computed = buildWatchMatchReport({
      history: snapshot.history,
      recordsByPly,
      whiteBotName,
      blackBotName,
      whiteShortName,
      blackShortName,
      whiteRating: config.whiteRating,
      blackRating: config.blackRating,
      opening: detectedOpening,
      gameStatus,
      drawReason,
      finalEvalWhite: liveEvaluation,
      style: coachStyle,
      sayNamesMode: commentarySettings.sayNamesMode,
    });
    return geminiVerdictText
      ? { ...computed, verdictText: geminiVerdictText }
      : computed;
  }, [
    blackBotName,
    blackShortName,
    coachStyle,
    commentarySettings.sayNamesMode,
    config.blackRating,
    config.whiteRating,
    detectedOpening,
    drawReason,
    gameStatus,
    geminiVerdictText,
    isSavedReviewMode,
    liveEvaluation,
    matchState,
    recordsByPly,
    savedWatchGame,
    snapshot.history,
    whiteBotName,
    whiteShortName,
  ]);

  // Optional Gemini verdict rewrite once full analysis completes
  useEffect(() => {
    if (
      !report ||
      isFinishingAnalysis ||
      isSavedReviewMode ||
      geminiVerdictText
    ) {
      return;
    }
    const controller = new AbortController();
    void requestWatchGeminiVerdict({
      report,
      signal: controller.signal,
    }).then((rewritten) => {
      if (rewritten && !controller.signal.aborted) {
        setGeminiVerdictText(rewritten);
      }
    });
    return () => controller.abort();
  }, [geminiVerdictText, isFinishingAnalysis, isSavedReviewMode, report]);

  // Auto-save finished Watch match into History (v3 schema, mode: 'watch')
  useEffect(() => {
    if (matchState !== 'finished' || !report || isSavedReviewMode) {
      return;
    }
    // Wait for final analysis queue to drain unless 0 moves (e.g. Custom FEN draw)
    if (isFinishingAnalysis) return;
    if (snapshot.history.length === 0 && !drawReason) return;

    const allRecords = Object.values(recordsByPly).sort((a, b) => a.ply - b.ply);
    const pgn = buildAnnotatedWatchPgn({
      history: snapshot.history,
      recordsByPly,
      whiteBotName,
      blackBotName,
      opening: detectedOpening,
      winner: gameStatus.winner,
      drawReason,
      initialFen: snapshot.initialFen,
      dateIso: matchStartedAt,
    });

    const result: SavedGameResult =
      gameStatus.winner === 'w'
        ? 'win'
        : gameStatus.winner === 'b'
          ? 'loss'
          : 'draw';

    const totalBlunders =
      report.white.counts.blunder + report.black.counts.blunder;
    const totalMistakes =
      report.white.counts.mistake + report.black.counts.mistake;
    const totalInaccuracies =
      report.white.counts.inaccuracy + report.black.counts.inaccuracy;

    const saved: SavedGame = {
      id: matchIdRef.current,
      dateIso: matchStartedAt,
      title: '',
      pgn,
      finalFen: snapshot.liveFen,
      playerColor: 'w',
      skillLevel: 20,
      mode: 'watch',
      result,
      outcome: gameStatus.outcome,
      resultMessage: report.resultDetail,
      moveCount: report.totalMoves,
      opening: detectedOpening,
      accuracy: computeAverageAccuracy(allRecords),
      blunders: totalBlunders,
      mistakes: totalMistakes,
      inaccuracies: totalInaccuracies,
      takeBacks: 0,
      moveRecords: allRecords,
      drawReason,
      drawReasonLabel: drawReason ? getDrawReasonMeta(drawReason).shortLabel : null,
      watchMeta: {
        whiteName: whiteShortName,
        blackName: blackShortName,
        whiteRating: config.whiteRating,
        blackRating: config.blackRating,
        whiteBotName,
        blackBotName,
        winner: gameStatus.winner,
        initialFen: snapshot.initialFen,
        config,
        report,
      },
    };

    hasSavedCurrentMatchRef.current = true;
    onSaveFinishedMatchRef.current(saved);
  }, [
    blackBotName,
    blackShortName,
    config,
    detectedOpening,
    drawReason,
    gameStatus.outcome,
    gameStatus.winner,
    isFinishingAnalysis,
    isSavedReviewMode,
    matchStartedAt,
    matchState,
    recordsByPly,
    report,
    snapshot.history,
    snapshot.initialFen,
    snapshot.liveFen,
    whiteBotName,
    whiteShortName,
  ]);

  const thinkingSide: Color | null =
    !engineLoading &&
    !isSavedReviewMode &&
    !gameStatus.isGameOver &&
    (matchState === 'running' || isStepping)
      ? snapshot.turn
      : null;

  const prepareNewSessionState = useCallback((nextConfig: WatchMatchConfig) => {
    const setup = createInitialMatchSetup(nextConfig, lastOpeningIdRef.current);
    lastOpeningIdRef.current = setup.pickedOpeningId;
    chessRef.current = setup.chess;
    initialFenRef.current = setup.initialFen;
    initialHistoryForAnalysisRef.current = setup.snapshot.history;
    snapshotRef.current = setup.snapshot;
    recordsByPlyRef.current = {};
    matchIdRef.current = createSavedGameId();
    setMatchStartedAt(new Date().toISOString());
    hasSavedCurrentMatchRef.current = false;
    wasDrawBuildingRef.current = false;
    lastCommentedSideRef.current = null;
    activeBubbleUntilRef.current = 0;
    isLiveRef.current = true;
    matchStateRef.current = 'idle';

    setIsSavedReviewMode(false);
    setSnapshot(setup.snapshot);
    setViewIndex(setup.snapshot.history.length);
    setRecordsByPly({});
    setAnalyzingPlies([]);
    setEvalByFen({});
    setCommentaryByPly({});
    setPunishByPly({});
    setLatestCommentary(null);
    setGeminiVerdictText(null);
    setGoingNowhereStatus({
      isDraw: false,
      isBuilding: false,
      levelPlies: 0,
      levelFullMoves: 0,
      targetFullMoves: 12,
      quietPlies: 0,
      drawResult: null,
    });
    setTermination(null);
    setDrawReason(null);
    setOpeningTitle(setup.openingTitle);
    setEngineLoading(true);
    setMatchState('idle');
    setIsStepping(false);
    setStepSignal(0);
  }, []);

  const togglePlayPause = useCallback(() => {
    if (engineLoading || matchState === 'finished') return;
    if (matchState === 'running') {
      clearPaceTimers();
      whiteEngineRef.current?.cancel();
      blackEngineRef.current?.cancel();
      setIsStepping(false);
      setMatchState('paused');
      matchStateRef.current = 'paused';
    } else if (matchState === 'paused') {
      setStepSignal(0);
      setIsStepping(false);
      setMatchState('running');
      matchStateRef.current = 'running';
    }
  }, [clearPaceTimers, engineLoading, matchState]);

  const stepOnce = useCallback(() => {
    if (engineLoading || matchState !== 'paused' || isStepping) return;
    setIsStepping(true);
    setStepSignal((prev) => prev + 1);
  }, [engineLoading, isStepping, matchState]);

  const stopMatch = useCallback(() => {
    if (matchState === 'finished') return;
    finishMatch({ kind: 'stopped' }, null);
    destroyAnalysisWorker();
  }, [destroyAnalysisWorker, finishMatch, matchState]);

  /**
   * Ends the match cleanly and runs full-game analysis for any unanalyzed moves
   * using the shared per-FEN cache before presenting the Match Report.
   */
  const endMatchAndReview = useCallback(() => {
    if (matchState === 'finished') return;
    const activeSessionId = sessionIdRef.current;
    finishMatch({ kind: 'stopped' }, null);

    // Enqueue any unanalyzed plies that aren't already in recordsByPly or queued
    const wName = formatBotDisplayLabel(
      normalizeBotName(configRef.current.whiteName, 'w'),
      configRef.current.whiteRating,
    );
    const bName = formatBotDisplayLabel(
      normalizeBotName(configRef.current.blackName, 'b'),
      configRef.current.blackRating,
    );
    const queuedPlies = new Set(analysisQueueRef.current.map((q) => q.ply));

    let added = 0;
    for (const move of snapshotRef.current.history) {
      if (recordsByPlyRef.current[move.ply] || queuedPlies.has(move.ply)) {
        continue;
      }
      analysisQueueRef.current.push({
        ply: move.ply,
        san: move.san,
        uci: `${move.from}${move.to}${move.promotion ?? ''}`,
        color: move.color,
        fenBefore: move.fenBefore,
        fenAfter: move.fenAfter,
        playerLabel: move.color === 'w' ? wName : bName,
      });
      added += 1;
    }

    if (added > 0) {
      setQueuedAnalysisCount(analysisQueueRef.current.length);
      // Ensure an analysis engine exists if it was already torn down
      if (!analysisEngineRef.current) {
        const analyzer = new Engine();
        analysisEngineRef.current = analyzer;
        void analyzer.init().then(() => {
          if (sessionIdRef.current !== activeSessionId) {
            analyzer.destroy();
            return;
          }
          const caps = analyzer.getUciCapabilities();
          if (caps.hasLimitStrength) {
            analyzer.setOption('UCI_LimitStrength', false);
          }
          analyzer.setSkillLevel(20);
          void processAnalysisQueue(activeSessionId);
        });
      } else {
        void processAnalysisQueue(activeSessionId);
      }
    }
  }, [finishMatch, matchState, processAnalysisQueue]);

  const restartMatch = useCallback(() => {
    prepareNewSessionState(configRef.current);
    setSessionCounter((prev) => prev + 1);
  }, [prepareNewSessionState]);

  const rematchSwapped = useCallback(() => {
    const swapped: WatchMatchConfig = {
      ...configRef.current,
      whiteName: configRef.current.blackName,
      blackName: configRef.current.whiteName,
      whiteRating: configRef.current.blackRating,
      blackRating: configRef.current.whiteRating,
    };
    prepareNewSessionState(swapped);
    setConfig(swapped);
  }, [prepareNewSessionState]);

  const flipBoard = useCallback(() => {
    setBoardOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
  }, []);

  const goToMove = useCallback(
    (ply: number) => {
      const clamped = Math.min(Math.max(ply, 0), snapshot.history.length);
      setViewIndex(clamped);
    },
    [snapshot.history.length],
  );

  const stepBack = useCallback(() => {
    setViewIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const stepForward = useCallback(() => {
    setViewIndex((prev) => Math.min(snapshot.history.length, prev + 1));
  }, [snapshot.history.length]);

  const goToStart = useCallback(() => {
    setViewIndex(0);
  }, []);

  const goToLive = useCallback(() => {
    setViewIndex(snapshot.history.length);
  }, [snapshot.history.length]);

  const isInProgress =
    !isSavedReviewMode &&
    (matchState === 'running' || matchState === 'paused' || engineLoading);

  const annotatedPgn = useMemo(() => {
    if (matchState !== 'finished') return '';
    return buildAnnotatedWatchPgn({
      history: snapshot.history,
      recordsByPly,
      whiteBotName,
      blackBotName,
      opening: detectedOpening,
      winner: gameStatus.winner,
      drawReason,
      initialFen: snapshot.initialFen,
      dateIso: matchStartedAt,
    });
  }, [
    blackBotName,
    detectedOpening,
    drawReason,
    gameStatus.winner,
    matchStartedAt,
    matchState,
    recordsByPly,
    snapshot.history,
    snapshot.initialFen,
    whiteBotName,
  ]);

  return {
    config,
    isSavedReviewMode,
    matchStartedAt,
    matchState,
    isInProgress,
    engineLoading,
    thinkingSide,
    isStepping,
    speedMultiplier,
    setSpeedMultiplier,
    boardOrientation,
    flipBoard,
    whiteShortName,
    blackShortName,
    whiteBotName,
    blackBotName,
    whitePlan,
    blackPlan,
    openingName: detectedOpening,
    history: snapshot.history,
    initialFen: snapshot.initialFen,
    movePairs,
    moveRecordsByPly: recordsByPly,
    analyzingPlies,
    analyzedCount,
    totalPlies,
    isFinishingAnalysis,
    viewIndex: clampedViewIndex,
    isLive,
    displayedFen,
    lastMove,
    checkedKingSquare,
    capturedPieces,
    displayedCheckmateWinner,
    evaluation,
    liveEvaluation,
    gameStatus,
    drawReason,
    goingNowhereStatus,
    commentaryByPly,
    punishByPly,
    latestCommentary,
    report,
    annotatedPgn,
    activeMove,
    activeRecord,
    isActiveAnalyzing,
    boardBadgeSquare,
    boardBadgeRecord: activeRecord,
    turn: snapshot.turn,
    togglePlayPause,
    stepOnce,
    stopMatch,
    endMatchAndReview,
    restartMatch,
    rematchSwapped,
    goToMove,
    stepBack,
    stepForward,
    goToStart,
    goToLive,
    destroyAllWorkers,
  };
}
