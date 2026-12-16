import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  buildTemplateReviewSummary,
  explainBestMoveWithGemini,
  explainMoveWithGemini,
  explainReviewSummaryWithGemini,
  explainThreatWithGemini,
  getCachedBestMoveExplanation,
  getCachedMoveExplanation,
  getCachedThreatExplanation,
  isEligibleForGeminiMoveExplanation,
  isMistakeForBatchExplain,
} from '../ai/explainWithGemini';
import { sharedGeminiClient } from '../ai/gemini';
import type {
  GeminiExplanationFields,
  GeminiReviewSummaryFields,
  ReviewSummaryPromptData,
} from '../ai/prompts';
import { useGeminiStatus } from '../ai/useGeminiStatus';
import { scoreToCp } from '../analysis/classify';
import type { MoveClass, MoveRecord } from '../analysis/types';
import type {
  AnalysisLine,
  AnalyzeOptions,
  EngineEvaluation,
  EngineLifecycleStatus,
} from '../engine/types';
import { useLessonPlayer } from '../hooks/useLessonPlayer';
import { sharedSpeaker } from '../voice/speech';
import { getVoiceChannel } from '../voice/voiceStore';
import {
  cancelActiveLineExtension,
  extendLineLazily,
  summarizeSpokenLine,
  type ExtendedLineResult,
} from './lineExtend';
import {
  buildBestMoveAdvice,
  buildWarningExplanation,
  computeAverageAccuracy,
  describeEvalPlain,
  formatEvalNumber,
  getPraiseMessage,
  type WarningExplanationText,
} from './explain';
import {
  buildBestMoveLesson,
  buildPraiseLesson,
  buildStrategyLesson,
  buildThreatLesson,
  buildWarningLesson,
} from './lessons';
import { detectPrimaryPattern, PATTERN_LABELS } from './patterns';
import { generateStrategyPlan } from './strategy';
import { buildNullMoveFen, createNoThreat, detectThreat } from './threats';
import {
  loadCoachSettings,
  saveCoachSettings,
  type BestMoveAdvice,
  type CoachSettings,
  type CoachStats,
  type CoachWarning,
  type DetectedThreat,
  type StrategyPlan,
  type TacticalPattern,
  type WarnThreshold,
} from './types';

const COACH_DEPTH = 14;
const THREAT_DEPTH = 12;
const COACH_TIMEOUT_MS = 5000;
const WARNING_VOICE_WAIT_MS = 2000;

export function shouldTriggerWarning(
  moveClass: MoveClass,
  warnFor: WarnThreshold,
): boolean {
  if (warnFor === 'blunders') {
    return moveClass === 'blunder';
  }
  if (warnFor === 'mistakes') {
    return moveClass === 'mistake' || moveClass === 'blunder';
  }
  return (
    moveClass === 'inaccuracy' ||
    moveClass === 'mistake' ||
    moveClass === 'blunder'
  );
}

interface MoveRefutationInfo {
  opponentReplySan: string | null;
  opponentReplyTargetPiece: PieceSymbol | null;
  opponentReplyTargetSquare: Square | null;
  pattern: TacticalPattern | null;
}

function extractMoveRefutation(
  record: MoveRecord,
  playerColor: Color,
): MoveRefutationInfo {
  let opponentReplySan: string | null = null;
  let opponentReplyTargetPiece: PieceSymbol | null = null;
  let opponentReplyTargetSquare: Square | null = null;

  if (record.opponentReplyUci && record.opponentReplyUci.length >= 4) {
    try {
      const chessAfter = new Chess(record.fenAfter);
      const reply = chessAfter.move({
        from: record.opponentReplyUci.slice(0, 2) as Square,
        to: record.opponentReplyUci.slice(2, 4) as Square,
        promotion:
          record.opponentReplyUci.length >= 5
            ? (record.opponentReplyUci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });
      opponentReplySan = reply.san;
      opponentReplyTargetPiece = reply.captured ?? null;
      opponentReplyTargetSquare = reply.captured ? reply.to : null;
    } catch {
      // Ignore invalid reply UCI
    }
  }

  const pattern = detectPrimaryPattern({
    fenAfter: record.fenAfter,
    playerColor,
    opponentReplyUci: record.opponentReplyUci,
    isMateFlag: record.flags.allowedMate || record.flags.missedMate,
    isHungPiece: record.flags.hungPiece,
  });

  return {
    opponentReplySan,
    opponentReplyTargetPiece,
    opponentReplyTargetSquare,
    pattern,
  };
}

export interface LinePreviewState {
  baseFen: string;
  fens: string[];
  lineSan: string[];
  step: number;
}

export interface CarriedHint {
  fen: string;
  level: 1 | 2 | 3;
  from: Square;
  to: Square;
  moveSan: string;
  explanation: string;
}

export interface ReviewMoveDetails {
  record: MoveRecord;
  moveLabel: string;
  headline: string;
  whatWentWrong: string;
  whyBestMoveIsBetter: string | null;
  whereTheLineLeads: string | null;
  lookForNextTime: string | null;
  strategyTip: string | null;
  patternLabel: string | null;
  isGeminiEnhanced: boolean;
  isLoadingGemini: boolean;
  canSpeakLesson: boolean;
}

export interface ReviewSummaryView {
  overview: string;
  mainHabits: string;
  isGeminiEnhanced: boolean;
}

export interface BatchExplainProgress {
  running: boolean;
  completed: number;
  total: number;
  currentMoveSan: string | null;
  finished: boolean;
}

interface UseCoachParams {
  engineStatus: EngineLifecycleStatus;
  liveFen: string;
  turn: Color;
  playerColor: Color;
  historyLength: number;
  viewIndex: number;
  pgn: string;
  isLive: boolean;
  isGameOver: boolean;
  gameOverMessage: string;
  isNewGameDialogOpen: boolean;
  evaluationWhite: EngineEvaluation;
  recordsByPly: Record<number, MoveRecord>;
  analyzingPlies: number[];
  unclassifiedPlies: number[];
  analyzeFen: (
    fen: string,
    options?: AnalyzeOptions,
  ) => Promise<AnalysisLine[] | null>;
}

export function useCoach({
  engineStatus,
  liveFen,
  turn,
  playerColor,
  historyLength,
  viewIndex,
  pgn,
  isLive,
  isGameOver,
  gameOverMessage,
  isNewGameDialogOpen,
  evaluationWhite,
  recordsByPly,
  analyzingPlies,
  unclassifiedPlies,
  analyzeFen,
}: UseCoachParams) {
  const [settings, setSettings] = useState<CoachSettings>(() =>
    loadCoachSettings(),
  );

  const updateSettings = useCallback((patch: Partial<CoachSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCoachSettings(next);
      return next;
    });
  }, []);

  const gemini = useGeminiStatus();
  const geminiActive = gemini.status.isActive;
  const geminiModel = gemini.status.config.model;

  const lesson = useLessonPlayer(settings, getVoiceChannel('play'));
  const {
    play: playLesson,
    updateStepsText: updateLessonStepsText,
    skip: skipLesson,
    stopSpeech,
  } = lesson;

  const lastPlayedWarningPlyRef = useRef<number>(-1);
  const lastPlayedThreatFenRef = useRef<string | null>(null);
  const lastPlayedPraisePlyRef = useRef<number>(-1);
  const activeLessonTagRef = useRef<string | null>(null);

  // Pre-computed coach data for the current player-turn FEN
  const [positionState, setPositionState] = useState<{
    fen: string;
    lines: AnalysisLine[];
    threat: DetectedThreat;
  } | null>(null);
  const [timedOutFen, setTimedOutFen] = useState<string | null>(null);

  const [extendedBestLine, setExtendedBestLine] = useState<{
    fen: string;
    targetPlies: number;
    result: ExtendedLineResult;
  } | null>(null);
  const [extendingBestKey, setExtendingBestKey] = useState<string | null>(null);

  // Per-turn reveal & preview state
  const [revealedFen, setRevealedFen] = useState<string | null>(null);
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);

  // Live warning & hint state
  const [acceptedWarningPly, setAcceptedWarningPly] = useState<number | null>(
    null,
  );
  const [warningHint, setWarningHint] = useState<{
    ply: number;
    level: 0 | 1 | 2 | 3;
  }>({ ply: -1, level: 0 });
  const [carriedHint, setCarriedHint] = useState<CarriedHint | null>(null);
  const [takeBacks, setTakeBacks] = useState(0);

  // Praise toast state
  const [praiseToast, setPraiseToast] = useState<{
    ply: number;
    text: string;
    isGemini?: boolean;
  } | null>(null);
  const lastToastedPlyRef = useRef<number>(-1);
  const toastTimerRef = useRef<number | null>(null);

  // Gemini explanation caches in React state (keyed by position + move + style + model)
  const [geminiMoveMap, setGeminiMoveMap] = useState<
    Record<string, GeminiExplanationFields>
  >({});
  const [geminiBestMap, setGeminiBestMap] = useState<
    Record<string, GeminiExplanationFields>
  >({});
  const [geminiThreatMap, setGeminiThreatMap] = useState<
    Record<string, GeminiExplanationFields>
  >({});
  const [geminiSummaryMap, setGeminiSummaryMap] = useState<
    Record<string, GeminiReviewSummaryFields>
  >({});
  const [loadingReviewKey, setLoadingReviewKey] = useState<string | null>(null);

  // Batch "Explain all mistakes" progress state
  const [batchExplain, setBatchExplain] = useState<BatchExplainProgress>({
    running: false,
    completed: 0,
    total: 0,
    currentMoveSan: null,
    finished: false,
  });
  const batchAbortRef = useRef<AbortController | null>(null);

  // Pre-compute best-move lines and opponent null-move threat on player's turn
  useEffect(() => {
    if (
      !settings.enabled ||
      engineStatus !== 'ready' ||
      isGameOver ||
      isNewGameDialogOpen ||
      turn !== playerColor
    ) {
      return;
    }

    let cancelled = false;

    const run = async () => {
      const lines = await analyzeFen(liveFen, {
        depth: COACH_DEPTH,
        multiPV: 3,
        timeoutMs: COACH_TIMEOUT_MS,
      });

      if (cancelled) return;

      if (!lines) {
        setTimedOutFen(liveFen);
        return;
      }

      // Compute null-move opponent threat (skipped automatically if player is in check)
      const nullFen = buildNullMoveFen(liveFen);
      let threat: DetectedThreat = createNoThreat();

      if (nullFen) {
        const nullLines = await analyzeFen(nullFen, {
          depth: THREAT_DEPTH,
          multiPV: 2,
          timeoutMs: COACH_TIMEOUT_MS,
        });

        if (cancelled) return;

        if (nullLines) {
          threat = detectThreat(liveFen, nullLines);
        }
      }

      setTimedOutFen(null);
      setPositionState({ fen: liveFen, lines, threat });
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [
    analyzeFen,
    engineStatus,
    isGameOver,
    isNewGameDialogOpen,
    liveFen,
    playerColor,
    settings.enabled,
    turn,
  ]);

  const activeLinePreview =
    linePreview && linePreview.baseFen === liveFen ? linePreview : null;
  const activeCarriedHint =
    carriedHint && carriedHint.fen === liveFen ? carriedHint : null;

  // Active post-move warning detection
  const latestMovePly = historyLength;
  const isWaitingForPlayerMoveClassification =
    settings.enabled &&
    engineStatus === 'ready' &&
    !isGameOver &&
    !isNewGameDialogOpen &&
    turn !== playerColor &&
    latestMovePly > 0 &&
    !recordsByPly[latestMovePly] &&
    !unclassifiedPlies.includes(latestMovePly) &&
    analyzingPlies.includes(latestMovePly);

  const activeWarning = useMemo<CoachWarning | null>(() => {
    if (
      !settings.enabled ||
      isGameOver ||
      isNewGameDialogOpen ||
      turn === playerColor ||
      latestMovePly <= 0 ||
      acceptedWarningPly === latestMovePly
    ) {
      return null;
    }

    const record = recordsByPly[latestMovePly];
    if (!record || record.color !== playerColor) {
      return null;
    }

    if (!shouldTriggerWarning(record.class, settings.warnFor)) {
      return null;
    }

    const refutation = extractMoveRefutation(record, playerColor);

    const bestFrom =
      record.bestMoveUci.length >= 4
        ? (record.bestMoveUci.slice(0, 2) as Square)
        : null;
    const bestTo =
      record.bestMoveUci.length >= 4
        ? (record.bestMoveUci.slice(2, 4) as Square)
        : null;

    const hintLevel =
      warningHint.ply === latestMovePly ? warningHint.level : 0;

    return {
      ply: latestMovePly,
      moveRecord: record,
      hintLevel,
      bestMoveFrom: bestFrom,
      bestMoveTo: bestTo,
      opponentReplySan: refutation.opponentReplySan,
      opponentReplyTargetPiece: refutation.opponentReplyTargetPiece,
      opponentReplyTargetSquare: refutation.opponentReplyTargetSquare,
      pattern: refutation.pattern,
    };
  }, [
    acceptedWarningPly,
    isGameOver,
    isNewGameDialogOpen,
    latestMovePly,
    playerColor,
    recordsByPly,
    settings.enabled,
    settings.warnFor,
    turn,
    warningHint.level,
    warningHint.ply,
  ]);

  const warningStateKey = activeWarning
    ? `${activeWarning.moveRecord.fenBefore}|${activeWarning.moveRecord.uci}|${settings.style}|${geminiModel}`
    : null;

  const activeWarningGemini = useMemo<GeminiExplanationFields | null>(() => {
    if (!activeWarning || !warningStateKey) return null;
    if (geminiMoveMap[warningStateKey]) {
      return geminiMoveMap[warningStateKey];
    }
    return getCachedMoveExplanation({
      record: activeWarning.moveRecord,
      opponentReplySan: activeWarning.opponentReplySan,
      opponentReplyTargetSquare: activeWarning.opponentReplyTargetSquare,
      pattern: activeWarning.pattern,
      style: settings.style,
    });
  }, [activeWarning, geminiMoveMap, settings.style, warningStateKey]);

  // Stop any running lesson when Coach is turned OFF
  useEffect(() => {
    if (!settings.enabled) {
      skipLesson();
      sharedGeminiClient.cancelChannel('warning');
      sharedGeminiClient.cancelChannel('best-move');
      sharedGeminiClient.cancelChannel('threat');
    }
  }, [settings.enabled, skipLesson]);

  // Fetch Gemini for active warning and handle auto-spoken lesson with 2-second wait
  useEffect(() => {
    if (!settings.enabled || !activeWarning || !warningStateKey) {
      return;
    }

    const alreadyPlayed = lastPlayedWarningPlyRef.current === activeWarning.ply;
    const shouldSpeak = settings.autoSpeak !== 'manual';
    const lessonTag = `warn-${activeWarning.ply}-${warningStateKey}`;

    const cached =
      geminiMoveMap[warningStateKey] ??
      getCachedMoveExplanation({
        record: activeWarning.moveRecord,
        opponentReplySan: activeWarning.opponentReplySan,
        opponentReplyTargetSquare: activeWarning.opponentReplyTargetSquare,
        pattern: activeWarning.pattern,
        style: settings.style,
      });

    if (cached) {
      if (!alreadyPlayed) {
        lastPlayedWarningPlyRef.current = activeWarning.ply;
        activeLessonTagRef.current = lessonTag;
        const steps = buildWarningLesson(activeWarning, settings.style, cached, {
          movesAhead: settings.movesAhead,
          lessonLength: settings.lessonLength,
        });
        if (steps.length > 0) {
          playLesson(steps, { speak: shouldSpeak });
        }
      }
      return;
    }

    if (!geminiActive) {
      if (!alreadyPlayed) {
        lastPlayedWarningPlyRef.current = activeWarning.ply;
        activeLessonTagRef.current = lessonTag;
        const steps = buildWarningLesson(activeWarning, settings.style, null, {
          movesAhead: settings.movesAhead,
          lessonLength: settings.lessonLength,
        });
        if (steps.length > 0) {
          playLesson(steps, { speak: shouldSpeak });
        }
      }
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    let voiceStarted = alreadyPlayed;
    let waitTimer: number | null = null;

    if (!alreadyPlayed) {
      lastPlayedWarningPlyRef.current = activeWarning.ply;
      activeLessonTagRef.current = lessonTag;
    }

    const startLessonWith = (fields: GeminiExplanationFields | null) => {
      if (cancelled || voiceStarted) return;
      voiceStarted = true;
      const steps = buildWarningLesson(activeWarning, settings.style, fields, {
        movesAhead: settings.movesAhead,
        lessonLength: settings.lessonLength,
      });
      if (steps.length > 0) {
        playLesson(steps, { speak: shouldSpeak });
      }
    };

    if (!shouldSpeak && !voiceStarted) {
      // Visual-only mode starts immediately with template and upgrades text smoothly when Gemini arrives
      startLessonWith(null);
    } else if (!voiceStarted) {
      // Auto-spoken warning: wait up to 2 seconds for Gemini before speaking template
      waitTimer = window.setTimeout(() => {
        startLessonWith(null);
      }, WARNING_VOICE_WAIT_MS);
    }

    void explainMoveWithGemini({
      record: activeWarning.moveRecord,
      opponentReplySan: activeWarning.opponentReplySan,
      opponentReplyTargetSquare: activeWarning.opponentReplyTargetSquare,
      pattern: activeWarning.pattern,
      style: settings.style,
      channel: 'warning',
      signal: controller.signal,
    }).then((outcome) => {
      if (waitTimer !== null) {
        window.clearTimeout(waitTimer);
        waitTimer = null;
      }
      if (cancelled) return;

      if (outcome.fields) {
        setGeminiMoveMap((prev) => ({
          ...prev,
          [warningStateKey]: outcome.fields!,
        }));
      }

      if (!voiceStarted) {
        startLessonWith(outcome.fields);
      } else if (outcome.fields && activeLessonTagRef.current === lessonTag) {
        // Keep Gemini text for Replay button and Transcript without interrupting current utterance
        const updatedSteps = buildWarningLesson(
          activeWarning,
          settings.style,
          outcome.fields,
          {
            movesAhead: settings.movesAhead,
            lessonLength: settings.lessonLength,
          },
        );
        updateLessonStepsText(updatedSteps);
      }
    });

    return () => {
      cancelled = true;
      if (waitTimer !== null) {
        window.clearTimeout(waitTimer);
      }
      controller.abort();
      sharedGeminiClient.cancelChannel('warning');
    };
  }, [
    activeWarning,
    geminiActive,
    geminiMoveMap,
    playLesson,
    settings.autoSpeak,
    settings.enabled,
    settings.lessonLength,
    settings.movesAhead,
    settings.style,
    updateLessonStepsText,
    warningStateKey,
  ]);

  // Show brief praise toast (and call Gemini ONLY for Great moves, never ordinary Good moves)
  useEffect(() => {
    if (!settings.enabled || latestMovePly <= 0) {
      return;
    }

    const record = recordsByPly[latestMovePly];
    if (!record || record.color !== playerColor) {
      return;
    }

    if (
      (record.class === 'great' ||
        record.class === 'best' ||
        record.class === 'good') &&
      lastToastedPlyRef.current !== latestMovePly
    ) {
      lastToastedPlyRef.current = latestMovePly;
      setPraiseToast({
        ply: latestMovePly,
        text: getPraiseMessage(record.class),
        isGemini: false,
      });

      const toSq = record.uci.slice(2, 4) as Square;
      const praiseLessonTag = `praise-${latestMovePly}`;
      const shouldSpeakPraise =
        settings.autoSpeak === 'everything' &&
        lastPlayedPraisePlyRef.current !== latestMovePly;

      if (shouldSpeakPraise) {
        lastPlayedPraisePlyRef.current = latestMovePly;
        activeLessonTagRef.current = praiseLessonTag;
        playLesson(buildPraiseLesson(record.san, toSq, record.class), {
          speak: true,
        });
      }

      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setPraiseToast(null);
      }, 2800);

      // Only call Gemini for Great moves (never ordinary Good moves or engine moves)
      if (record.class === 'great' && geminiActive) {
        const key = `${record.fenBefore}|${record.uci}|${settings.style}|${geminiModel}`;
        void explainMoveWithGemini({
          record,
          opponentReplySan: null,
          pattern: null,
          style: settings.style,
          channel: 'praise',
        }).then((outcome) => {
          if (!outcome.fields?.whyBestMoveIsBetter) return;
          setGeminiMoveMap((prev) => ({
            ...prev,
            [key]: outcome.fields!,
          }));
          const text = outcome.fields.whyBestMoveIsBetter;
          setPraiseToast((current) =>
            current && current.ply === latestMovePly
              ? { ply: latestMovePly, text, isGemini: true }
              : current,
          );
          if (activeLessonTagRef.current === praiseLessonTag) {
            updateLessonStepsText(
              buildPraiseLesson(record.san, toSq, record.class, outcome.fields),
            );
          }
        });
      }
    }
  }, [
    geminiActive,
    geminiModel,
    latestMovePly,
    playLesson,
    playerColor,
    recordsByPly,
    settings.autoSpeak,
    settings.enabled,
    settings.style,
    updateLessonStepsText,
  ]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (batchAbortRef.current) {
        batchAbortRef.current.abort();
      }
      sharedGeminiClient.cancelAll();
    };
  }, []);

  // Derive current turn's threat, best-move advice, and strategy plan
  const currentPosData =
    positionState && positionState.fen === liveFen ? positionState : null;

  const rawThreat = currentPosData?.threat ?? null;

  const matchingExtendedBest =
    extendedBestLine &&
    extendedBestLine.fen === liveFen &&
    extendedBestLine.targetPlies === settings.movesAhead
      ? extendedBestLine.result
      : null;

  const rawBestMoveAdvice = useMemo<BestMoveAdvice | null>(() => {
    if (!currentPosData || turn !== playerColor) {
      return null;
    }
    return buildBestMoveAdvice({
      fen: liveFen,
      playerColor,
      lines: currentPosData.lines,
      threat: currentPosData.threat,
      style: settings.style,
      movesAhead: settings.movesAhead,
      overrideLineUci: matchingExtendedBest?.uci,
    });
  }, [
    currentPosData,
    liveFen,
    matchingExtendedBest?.uci,
    playerColor,
    settings.movesAhead,
    settings.style,
    turn,
  ]);

  const isBestMoveVisible =
    settings.revealMode === 'always' || revealedFen === liveFen;

  const currentBestExtendKey = `${liveFen}|${settings.movesAhead}`;
  const needsBestExtension =
    settings.enabled &&
    isBestMoveVisible &&
    Boolean(currentPosData) &&
    turn === playerColor &&
    !isGameOver &&
    engineStatus === 'ready' &&
    (currentPosData?.lines[0]?.pv.length ?? 0) > 0 &&
    (currentPosData?.lines[0]?.pv.length ?? 0) < settings.movesAhead &&
    !matchingExtendedBest;

  // Lazily extend the Best Move PV line when movesAhead > cached PV length
  useEffect(() => {
    if (!needsBestExtension || !currentPosData) {
      return;
    }
    const basePv = currentPosData.lines[0]?.pv ?? [];
    if (basePv.length === 0) return;

    let cancelled = false;
    const controller = new AbortController();
    const key = currentBestExtendKey;

    void Promise.resolve().then(() => {
      if (!cancelled) setExtendingBestKey(key);
    });

    void extendLineLazily({
      baseFen: liveFen,
      initialPvUci: basePv,
      targetPlies: settings.movesAhead,
      perspectiveColor: playerColor,
      analyzeFen,
      signal: controller.signal,
    }).then((res) => {
      if (cancelled) return;
      setExtendingBestKey((curr) => (curr === key ? null : curr));
      if (res) {
        setExtendedBestLine({
          fen: liveFen,
          targetPlies: settings.movesAhead,
          result: res,
        });
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      cancelActiveLineExtension();
    };
  }, [
    analyzeFen,
    currentBestExtendKey,
    currentPosData,
    liveFen,
    needsBestExtension,
    playerColor,
    settings.movesAhead,
  ]);

  const isExtendingBestLine =
    needsBestExtension && extendingBestKey === currentBestExtendKey;

  // Player-perspective eval for "What is happening" & Strategy card
  const playerEval = useMemo<{ cp: number; mate: number | null }>(() => {
    if (currentPosData && currentPosData.lines[0] && turn === playerColor) {
      const top = currentPosData.lines[0];
      return {
        cp: scoreToCp(top, false),
        mate: top.mate,
      };
    }

    const sign = playerColor === 'w' ? 1 : -1;
    const cp =
      evaluationWhite.mate !== null
        ? evaluationWhite.mate > 0
          ? 10000 * sign
          : evaluationWhite.mate < 0
            ? -10000 * sign
            : 0
        : (evaluationWhite.cp ?? 0) * sign;
    const mate =
      evaluationWhite.mate !== null ? evaluationWhite.mate * sign : null;
    return { cp, mate };
  }, [currentPosData, evaluationWhite, playerColor, turn]);

  // Gemini for Opponent Threat (NEVER passes best move so "Ask first" cannot leak)
  const threatKey =
    rawThreat?.hasThreat && turn === playerColor
      ? `${liveFen}|${rawThreat.moveUci ?? rawThreat.moveSan ?? 'threat'}|${settings.style}|${geminiModel}`
      : null;

  const currentThreatGemini = useMemo<GeminiExplanationFields | null>(() => {
    if (!rawThreat?.hasThreat || !threatKey) return null;
    if (geminiThreatMap[threatKey]) {
      return geminiThreatMap[threatKey];
    }
    return getCachedThreatExplanation({
      fen: liveFen,
      threat: rawThreat,
      evalBeforeCp: playerEval.cp,
      mateBefore: playerEval.mate,
      style: settings.style,
    });
  }, [
    geminiThreatMap,
    liveFen,
    playerEval.cp,
    playerEval.mate,
    rawThreat,
    settings.style,
    threatKey,
  ]);

  useEffect(() => {
    if (
      !settings.enabled ||
      !geminiActive ||
      isGameOver ||
      activeWarning ||
      turn !== playerColor ||
      !rawThreat?.hasThreat ||
      !threatKey ||
      currentThreatGemini
    ) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void explainThreatWithGemini({
      fen: liveFen,
      threat: rawThreat,
      evalBeforeCp: playerEval.cp,
      mateBefore: playerEval.mate,
      style: settings.style,
      channel: 'threat',
      signal: controller.signal,
    }).then((outcome) => {
      if (cancelled || !outcome.fields) return;
      setGeminiThreatMap((prev) => ({
        ...prev,
        [threatKey]: outcome.fields!,
      }));
      if (activeLessonTagRef.current === `threat-${liveFen}`) {
        updateLessonStepsText(buildThreatLesson(rawThreat, outcome.fields));
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      sharedGeminiClient.cancelChannel('threat');
    };
  }, [
    activeWarning,
    currentThreatGemini,
    geminiActive,
    isGameOver,
    liveFen,
    playerColor,
    playerEval.cp,
    playerEval.mate,
    rawThreat,
    settings.enabled,
    settings.style,
    threatKey,
    turn,
    updateLessonStepsText,
  ]);

  const currentThreat = useMemo<DetectedThreat | null>(() => {
    if (!rawThreat) return null;
    if (rawThreat.hasThreat && currentThreatGemini?.whatWentWrong) {
      return {
        ...rawThreat,
        summary: currentThreatGemini.whatWentWrong,
      };
    }
    return rawThreat;
  }, [currentThreatGemini, rawThreat]);

  // Gemini for Best Move — STRICTLY gated by isBestMoveVisible ("Ask first" never requests or leaks before click!)
  const bestMoveKey =
    rawBestMoveAdvice && isBestMoveVisible
      ? `${liveFen}|${rawBestMoveAdvice.moveUci}|${settings.style}|${geminiModel}`
      : null;

  const bestMoveGemini = useMemo<GeminiExplanationFields | null>(() => {
    if (!rawBestMoveAdvice || !isBestMoveVisible || !bestMoveKey) return null;
    if (geminiBestMap[bestMoveKey]) {
      return geminiBestMap[bestMoveKey];
    }
    return getCachedBestMoveExplanation({
      fen: liveFen,
      advice: rawBestMoveAdvice,
      threat: rawThreat,
      style: settings.style,
    });
  }, [
    bestMoveKey,
    geminiBestMap,
    isBestMoveVisible,
    liveFen,
    rawBestMoveAdvice,
    rawThreat,
    settings.style,
  ]);

  useEffect(() => {
    if (
      !settings.enabled ||
      !geminiActive ||
      isGameOver ||
      activeWarning ||
      turn !== playerColor ||
      !isBestMoveVisible ||
      !rawBestMoveAdvice ||
      !bestMoveKey ||
      bestMoveGemini
    ) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void explainBestMoveWithGemini({
      fen: liveFen,
      advice: rawBestMoveAdvice,
      threat: rawThreat,
      style: settings.style,
      channel: 'best-move',
      signal: controller.signal,
    }).then((outcome) => {
      if (cancelled || !outcome.fields) return;
      setGeminiBestMap((prev) => ({
        ...prev,
        [bestMoveKey]: outcome.fields!,
      }));
      if (activeLessonTagRef.current === `best-${liveFen}`) {
        updateLessonStepsText(
          buildBestMoveLesson(
            liveFen,
            rawBestMoveAdvice,
            settings.style,
            outcome.fields,
            {
              movesAhead: settings.movesAhead,
              lessonLength: settings.lessonLength,
            },
          ),
        );
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      sharedGeminiClient.cancelChannel('best-move');
    };
  }, [
    activeWarning,
    bestMoveGemini,
    bestMoveKey,
    geminiActive,
    isBestMoveVisible,
    isGameOver,
    liveFen,
    playerColor,
    rawBestMoveAdvice,
    rawThreat,
    settings.enabled,
    settings.lessonLength,
    settings.movesAhead,
    settings.style,
    turn,
    updateLessonStepsText,
  ]);

  const bestMoveAdvice = useMemo<BestMoveAdvice | null>(() => {
    if (!rawBestMoveAdvice) return null;
    if (!isBestMoveVisible || !bestMoveGemini) {
      return rawBestMoveAdvice;
    }
    return {
      ...rawBestMoveAdvice,
      explanation:
        bestMoveGemini.whyBestMoveIsBetter || rawBestMoveAdvice.explanation,
      lineSummary:
        bestMoveGemini.whereTheLineLeads || rawBestMoveAdvice.lineSummary,
    };
  }, [bestMoveGemini, isBestMoveVisible, rawBestMoveAdvice]);

  const evalPlainSummary = useMemo(
    () => describeEvalPlain(playerEval.cp, playerEval.mate),
    [playerEval.cp, playerEval.mate],
  );

  const evalFormatted = useMemo(
    () => formatEvalNumber(playerEval.cp, playerEval.mate),
    [playerEval.cp, playerEval.mate],
  );

  // Strategy tip from Gemini ONLY when best move has been revealed (never leaks best move in Ask-first)
  const geminiStrategyTip =
    isBestMoveVisible && bestMoveGemini?.strategyTip
      ? bestMoveGemini.strategyTip
      : null;

  const strategyPlan = useMemo<StrategyPlan>(() => {
    const base = generateStrategyPlan(liveFen, playerColor, playerEval.cp);
    if (geminiStrategyTip) {
      return {
        ...base,
        evalTip: {
          ...base.evalTip,
          text: geminiStrategyTip,
        },
      };
    }
    return base;
  }, [geminiStrategyTip, liveFen, playerColor, playerEval.cp]);

  const warningExplanation = useMemo<
    (WarningExplanationText & { isGemini?: boolean }) | null
  >(() => {
    if (!activeWarning) return null;
    const base = buildWarningExplanation({
      record: activeWarning.moveRecord,
      opponentReplySan: activeWarning.opponentReplySan,
      opponentReplyTargetPiece: activeWarning.opponentReplyTargetPiece,
      opponentReplyTargetSquare: activeWarning.opponentReplyTargetSquare,
      pattern: activeWarning.pattern,
      style: settings.style,
    });
    if (!activeWarningGemini) {
      return base;
    }
    return {
      ...base,
      body: activeWarningGemini.whatWentWrong || base.body,
      nextTimeTip:
        activeWarningGemini.lookForNextTime || base.nextTimeTip,
      isGemini: Boolean(
        activeWarningGemini.whatWentWrong ||
          activeWarningGemini.lookForNextTime,
      ),
    };
  }, [activeWarning, activeWarningGemini, settings.style]);

  // Explanation for step 3 of the Warning "Show hint" flow
  const warningHintExplanation = useMemo<string | null>(() => {
    if (!activeWarning) return null;
    if (activeWarningGemini?.whyBestMoveIsBetter) {
      return activeWarningGemini.whyBestMoveIsBetter;
    }
    const rec = activeWarning.moveRecord;
    if (rec.topLines.length > 0) {
      const advice = buildBestMoveAdvice({
        fen: rec.fenBefore,
        playerColor: rec.color,
        lines: rec.topLines,
        threat: null,
        style: settings.style,
      });
      if (advice) {
        return advice.explanation;
      }
    }
    return `${rec.bestMoveSan} keeps your position stronger than ${rec.san}.`;
  }, [activeWarning, activeWarningGemini, settings.style]);

  // Accuracy, streaks, blunder/mistake counts
  const orderedPlayerRecords = useMemo(
    () =>
      Object.values(recordsByPly)
        .filter((rec) => rec.color === playerColor)
        .sort((a, b) => a.ply - b.ply),
    [playerColor, recordsByPly],
  );

  const stats = useMemo<CoachStats>(() => {
    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    let currentStreak = 0;
    let longestStreak = 0;

    for (const rec of orderedPlayerRecords) {
      if (rec.class === 'blunder') blunders += 1;
      else if (rec.class === 'mistake') mistakes += 1;
      else if (rec.class === 'inaccuracy') inaccuracies += 1;

      if (
        rec.class === 'great' ||
        rec.class === 'best' ||
        rec.class === 'good'
      ) {
        currentStreak += 1;
        if (currentStreak > longestStreak) {
          longestStreak = currentStreak;
        }
      } else {
        currentStreak = 0;
      }
    }

    return {
      accuracy: computeAverageAccuracy(orderedPlayerRecords),
      blunders,
      mistakes,
      inaccuracies,
      cleanStreak: currentStreak,
      longestCleanStreak: longestStreak,
      takeBacks,
    };
  }, [orderedPlayerRecords, takeBacks]);

  // =========================================================================
  // REVIEW MODE: Post-game Review Summary + Lazy Selected Move + Batch Explain
  // (Never runs Gemini during live play!)
  // =========================================================================
  const isReviewContext = isGameOver || !isLive;

  const reviewSummaryInput = useMemo<ReviewSummaryPromptData | null>(() => {
    if (!isGameOver) return null;

    let great = 0;
    let best = 0;
    let good = 0;
    const patternsSet = new Set<string>();
    const flagCounts = {
      hungPiece: 0,
      missedMate: 0,
      allowedMate: 0,
      missedOpportunity: 0,
    };

    for (const rec of orderedPlayerRecords) {
      if (rec.class === 'great') great += 1;
      else if (rec.class === 'best') best += 1;
      else if (rec.class === 'good') good += 1;

      if (rec.flags.hungPiece) flagCounts.hungPiece += 1;
      if (rec.flags.missedMate) flagCounts.missedMate += 1;
      if (rec.flags.allowedMate) flagCounts.allowedMate += 1;
      if (rec.flags.missedOpportunity) flagCounts.missedOpportunity += 1;

      if (isMistakeForBatchExplain(rec)) {
        const refutation = extractMoveRefutation(rec, playerColor);
        if (refutation.pattern) {
          patternsSet.add(PATTERN_LABELS[refutation.pattern]);
        }
      }
    }

    return {
      resultMessage: gameOverMessage,
      accuracy: stats.accuracy,
      totalPlayerMoves: orderedPlayerRecords.length,
      counts: {
        great,
        best,
        good,
        inaccuracies: stats.inaccuracies,
        mistakes: stats.mistakes,
        blunders: stats.blunders,
        takeBacks: stats.takeBacks,
        longestCleanStreak: stats.longestCleanStreak,
      },
      mistakePatterns: Array.from(patternsSet),
      flagCounts,
      style: settings.style,
      playerLevel: 'beginner to intermediate',
    };
  }, [
    gameOverMessage,
    isGameOver,
    orderedPlayerRecords,
    playerColor,
    settings.style,
    stats,
  ]);

  const reviewSummaryKey =
    isGameOver && reviewSummaryInput
      ? `${pgn || liveFen}|${orderedPlayerRecords.length}|${settings.style}|${geminiModel}`
      : null;

  useEffect(() => {
    if (
      !isGameOver ||
      !geminiActive ||
      !reviewSummaryInput ||
      !reviewSummaryKey ||
      orderedPlayerRecords.length === 0 ||
      geminiSummaryMap[reviewSummaryKey]
    ) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void explainReviewSummaryWithGemini({
      gameKey: pgn || liveFen,
      data: reviewSummaryInput,
      channel: 'review-summary',
      signal: controller.signal,
    }).then((outcome) => {
      if (cancelled || !outcome.fields) return;
      setGeminiSummaryMap((prev) => ({
        ...prev,
        [reviewSummaryKey]: outcome.fields!,
      }));
    });

    return () => {
      cancelled = true;
      controller.abort();
      sharedGeminiClient.cancelChannel('review-summary');
    };
  }, [
    geminiActive,
    geminiSummaryMap,
    isGameOver,
    liveFen,
    orderedPlayerRecords.length,
    pgn,
    reviewSummaryInput,
    reviewSummaryKey,
  ]);

  const reviewSummary = useMemo<ReviewSummaryView | null>(() => {
    if (!isGameOver || !reviewSummaryInput) return null;
    const template = buildTemplateReviewSummary(reviewSummaryInput);
    const geminiSummary = reviewSummaryKey
      ? geminiSummaryMap[reviewSummaryKey]
      : null;
    if (geminiSummary) {
      return {
        overview: geminiSummary.overview || template.overview,
        mainHabits: geminiSummary.mainHabits || template.mainHabits,
        isGeminiEnhanced: true,
      };
    }
    return {
      overview: template.overview,
      mainHabits: template.mainHabits,
      isGeminiEnhanced: false,
    };
  }, [geminiSummaryMap, isGameOver, reviewSummaryInput, reviewSummaryKey]);

  // Selected move in Review mode (lazy Gemini fetch ONLY when user selects a move while reviewing)
  const selectedReviewRecord = useMemo<MoveRecord | null>(() => {
    if (!isReviewContext || viewIndex <= 0) return null;
    const rec = recordsByPly[viewIndex];
    if (!rec || rec.color !== playerColor) return null;
    return rec;
  }, [isReviewContext, playerColor, recordsByPly, viewIndex]);

  const selectedReviewRefutation = useMemo<MoveRefutationInfo | null>(() => {
    if (!selectedReviewRecord) return null;
    return extractMoveRefutation(selectedReviewRecord, playerColor);
  }, [playerColor, selectedReviewRecord]);

  const selectedReviewKey = selectedReviewRecord
    ? `${selectedReviewRecord.fenBefore}|${selectedReviewRecord.uci}|${settings.style}|${geminiModel}`
    : null;

  const selectedReviewGemini = useMemo<GeminiExplanationFields | null>(() => {
    if (!selectedReviewRecord || !selectedReviewKey || !selectedReviewRefutation) {
      return null;
    }
    if (geminiMoveMap[selectedReviewKey]) {
      return geminiMoveMap[selectedReviewKey];
    }
    return getCachedMoveExplanation({
      record: selectedReviewRecord,
      opponentReplySan: selectedReviewRefutation.opponentReplySan,
      opponentReplyTargetSquare:
        selectedReviewRefutation.opponentReplyTargetSquare,
      pattern: selectedReviewRefutation.pattern,
      style: settings.style,
    });
  }, [
    geminiMoveMap,
    selectedReviewKey,
    selectedReviewRecord,
    selectedReviewRefutation,
    settings.style,
  ]);

  // Lazy Gemini fetch for selected move in Review mode
  useEffect(() => {
    if (
      !isReviewContext ||
      !geminiActive ||
      !selectedReviewRecord ||
      !selectedReviewRefutation ||
      !selectedReviewKey ||
      selectedReviewGemini ||
      !isEligibleForGeminiMoveExplanation(selectedReviewRecord)
    ) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const run = async () => {
      setLoadingReviewKey(selectedReviewKey);
      const outcome = await explainMoveWithGemini({
        record: selectedReviewRecord,
        opponentReplySan: selectedReviewRefutation.opponentReplySan,
        opponentReplyTargetSquare:
          selectedReviewRefutation.opponentReplyTargetSquare,
        pattern: selectedReviewRefutation.pattern,
        style: settings.style,
        channel: 'review-move',
        signal: controller.signal,
      });

      if (cancelled) return;
      setLoadingReviewKey((curr) => (curr === selectedReviewKey ? null : curr));
      if (outcome.fields) {
        setGeminiMoveMap((prev) => ({
          ...prev,
          [selectedReviewKey]: outcome.fields!,
        }));
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
      sharedGeminiClient.cancelChannel('review-move');
    };
  }, [
    geminiActive,
    isReviewContext,
    selectedReviewGemini,
    selectedReviewKey,
    selectedReviewRecord,
    selectedReviewRefutation,
    settings.style,
  ]);

  const selectedReviewMove = useMemo<ReviewMoveDetails | null>(() => {
    if (!selectedReviewRecord || !selectedReviewRefutation || !selectedReviewKey) {
      return null;
    }

    const moveNum = Math.floor((selectedReviewRecord.ply - 1) / 2) + 1;
    const moveLabel = `${moveNum}.${selectedReviewRecord.color === 'b' ? '..' : ''} ${selectedReviewRecord.san}`;

    const isMistakeLike = isMistakeForBatchExplain(selectedReviewRecord);

    if (isMistakeLike) {
      const warnText = buildWarningExplanation({
        record: selectedReviewRecord,
        opponentReplySan: selectedReviewRefutation.opponentReplySan,
        opponentReplyTargetPiece:
          selectedReviewRefutation.opponentReplyTargetPiece,
        opponentReplyTargetSquare:
          selectedReviewRefutation.opponentReplyTargetSquare,
        pattern: selectedReviewRefutation.pattern,
        style: settings.style,
      });
      const bestAdvice =
        selectedReviewRecord.topLines.length > 0
          ? buildBestMoveAdvice({
              fen: selectedReviewRecord.fenBefore,
              playerColor: selectedReviewRecord.color,
              lines: selectedReviewRecord.topLines,
              threat: null,
              style: settings.style,
            })
          : null;

      return {
        record: selectedReviewRecord,
        moveLabel,
        headline: warnText.headline,
        whatWentWrong:
          selectedReviewGemini?.whatWentWrong || warnText.body,
        whyBestMoveIsBetter:
          selectedReviewGemini?.whyBestMoveIsBetter ||
          bestAdvice?.explanation ||
          `Playing ${selectedReviewRecord.bestMoveSan} kept the position stronger.`,
        whereTheLineLeads:
          selectedReviewGemini?.whereTheLineLeads ||
          bestAdvice?.lineSummary ||
          null,
        lookForNextTime:
          selectedReviewGemini?.lookForNextTime || warnText.nextTimeTip,
        strategyTip: selectedReviewGemini?.strategyTip || null,
        patternLabel: selectedReviewRefutation.pattern
          ? PATTERN_LABELS[selectedReviewRefutation.pattern]
          : null,
        isGeminiEnhanced: Boolean(selectedReviewGemini),
        isLoadingGemini: loadingReviewKey === selectedReviewKey,
        canSpeakLesson: true,
      };
    }

    const praise = getPraiseMessage(selectedReviewRecord.class);
    return {
      record: selectedReviewRecord,
      moveLabel,
      headline: praise,
      whatWentWrong:
        selectedReviewGemini?.whyBestMoveIsBetter ||
        `${selectedReviewRecord.san} was a ${selectedReviewRecord.class} move.`,
      whyBestMoveIsBetter: null,
      whereTheLineLeads: null,
      lookForNextTime: null,
      strategyTip: null,
      patternLabel: null,
      isGeminiEnhanced: Boolean(selectedReviewGemini),
      isLoadingGemini: loadingReviewKey === selectedReviewKey,
      canSpeakLesson: false,
    };
  }, [
    loadingReviewKey,
    selectedReviewGemini,
    selectedReviewKey,
    selectedReviewRecord,
    selectedReviewRefutation,
    settings.style,
  ]);

  // Eligible mistake moves for "Explain all mistakes" batch queue
  const reviewableMistakes = useMemo(
    () => orderedPlayerRecords.filter((rec) => isMistakeForBatchExplain(rec)),
    [orderedPlayerRecords],
  );

  const cancelExplainAllMistakes = useCallback(() => {
    if (batchAbortRef.current) {
      batchAbortRef.current.abort();
      batchAbortRef.current = null;
    }
    sharedGeminiClient.cancelChannel('review-batch');
    setBatchExplain((prev) => ({ ...prev, running: false, currentMoveSan: null }));
  }, []);

  const explainAllMistakes = useCallback(() => {
    if (reviewableMistakes.length === 0) return;

    if (batchAbortRef.current) {
      batchAbortRef.current.abort();
    }
    const controller = new AbortController();
    batchAbortRef.current = controller;

    const total = reviewableMistakes.length;
    setBatchExplain({
      running: true,
      completed: 0,
      total,
      currentMoveSan: reviewableMistakes[0]?.san ?? null,
      finished: false,
    });

    const runBatch = async () => {
      let completed = 0;
      for (const rec of reviewableMistakes) {
        if (controller.signal.aborted) break;

        setBatchExplain({
          running: true,
          completed,
          total,
          currentMoveSan: rec.san,
          finished: false,
        });

        const refutation = extractMoveRefutation(rec, playerColor);
        const key = `${rec.fenBefore}|${rec.uci}|${settings.style}|${geminiModel}`;

        const outcome = await explainMoveWithGemini({
          record: rec,
          opponentReplySan: refutation.opponentReplySan,
          opponentReplyTargetSquare: refutation.opponentReplyTargetSquare,
          pattern: refutation.pattern,
          style: settings.style,
          channel: 'review-batch',
          signal: controller.signal,
        });

        if (controller.signal.aborted) break;

        if (outcome.fields) {
          setGeminiMoveMap((prev) => ({
            ...prev,
            [key]: outcome.fields!,
          }));
        }

        completed += 1;
        setBatchExplain({
          running: completed < total,
          completed,
          total,
          currentMoveSan: completed < total ? rec.san : null,
          finished: completed >= total,
        });

        // Stop early if client entered cooldown or fatal error mid-batch
        if (!sharedGeminiClient.getStatus().isActive && !outcome.fromCache) {
          setBatchExplain({
            running: false,
            completed,
            total,
            currentMoveSan: null,
            finished: false,
          });
          break;
        }
      }

      if (!controller.signal.aborted) {
        setBatchExplain((prev) => ({
          ...prev,
          running: false,
          currentMoveSan: null,
        }));
      }
    };

    void runBatch();
  }, [geminiModel, playerColor, reviewableMistakes, settings.style]);

  const speakReviewMove = useCallback(() => {
    if (!selectedReviewRecord || !selectedReviewRefutation) return;
    const bestFrom =
      selectedReviewRecord.bestMoveUci.length >= 4
        ? (selectedReviewRecord.bestMoveUci.slice(0, 2) as Square)
        : null;
    const bestTo =
      selectedReviewRecord.bestMoveUci.length >= 4
        ? (selectedReviewRecord.bestMoveUci.slice(2, 4) as Square)
        : null;

    const warningObj: CoachWarning = {
      ply: selectedReviewRecord.ply,
      moveRecord: selectedReviewRecord,
      hintLevel: 3,
      bestMoveFrom: bestFrom,
      bestMoveTo: bestTo,
      opponentReplySan: selectedReviewRefutation.opponentReplySan,
      opponentReplyTargetPiece:
        selectedReviewRefutation.opponentReplyTargetPiece,
      opponentReplyTargetSquare:
        selectedReviewRefutation.opponentReplyTargetSquare,
      pattern: selectedReviewRefutation.pattern,
    };

    activeLessonTagRef.current = `review-${selectedReviewRecord.ply}`;
    const steps = buildWarningLesson(
      warningObj,
      settings.style,
      selectedReviewGemini,
    );
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [
    playLesson,
    selectedReviewGemini,
    selectedReviewRecord,
    selectedReviewRefutation,
    settings.style,
  ]);

  // Auto-speak opponent threat only when Auto-speak is Everything
  useEffect(() => {
    if (
      !settings.enabled ||
      settings.autoSpeak !== 'everything' ||
      turn !== playerColor ||
      isGameOver ||
      activeWarning ||
      !currentThreat?.hasThreat ||
      lastPlayedThreatFenRef.current === liveFen
    ) {
      return;
    }
    lastPlayedThreatFenRef.current = liveFen;
    activeLessonTagRef.current = `threat-${liveFen}`;
    const steps = buildThreatLesson(currentThreat, currentThreatGemini);
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [
    activeWarning,
    currentThreat,
    currentThreatGemini,
    isGameOver,
    liveFen,
    playLesson,
    playerColor,
    settings.autoSpeak,
    settings.enabled,
    turn,
  ]);

  // Actions
  const revealBestMove = useCallback(() => {
    setRevealedFen(liveFen);
    if (rawBestMoveAdvice) {
      const cached = getCachedBestMoveExplanation({
        fen: liveFen,
        advice: rawBestMoveAdvice,
        threat: rawThreat,
        style: settings.style,
      });
      activeLessonTagRef.current = `best-${liveFen}`;
      const steps = buildBestMoveLesson(
        liveFen,
        rawBestMoveAdvice,
        settings.style,
        cached,
      );
      if (steps.length > 0) {
        playLesson(steps, { speak: true });
      }
    }
  }, [liveFen, playLesson, rawBestMoveAdvice, rawThreat, settings.style]);

  const speakBestMove = useCallback(() => {
    if (!rawBestMoveAdvice) return;
    setRevealedFen(liveFen);
    activeLessonTagRef.current = `best-${liveFen}`;
    const steps = buildBestMoveLesson(
      liveFen,
      rawBestMoveAdvice,
      settings.style,
      bestMoveGemini,
      {
        movesAhead: settings.movesAhead,
        lessonLength: settings.lessonLength,
      },
    );
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [
    bestMoveGemini,
    liveFen,
    playLesson,
    rawBestMoveAdvice,
    settings.lessonLength,
    settings.movesAhead,
    settings.style,
  ]);

  const readWholeBestLine = useCallback(() => {
    if (!rawBestMoveAdvice || rawBestMoveAdvice.lineUci.length === 0) return;
    const summary = summarizeSpokenLine({
      baseFen: liveFen,
      lineUci: rawBestMoveAdvice.lineUci,
      perspectiveColor: playerColor,
      targetPlies: settings.movesAhead,
      finalEvalCp: rawBestMoveAdvice.evalCp,
      finalMate: rawBestMoveAdvice.mate,
    });
    if (!summary.fullReadText) return;
    sharedSpeaker.speak(
      summary.fullReadText,
      { channel: getVoiceChannel('play') },
      {
        channel: getVoiceChannel('play'),
        voiceName: settings.voiceName,
        rate: settings.voiceRate,
        volume: settings.voiceVolume,
      },
    );
  }, [
    liveFen,
    playerColor,
    rawBestMoveAdvice,
    settings.movesAhead,
    settings.voiceName,
    settings.voiceRate,
    settings.voiceVolume,
  ]);

  const speakThreat = useCallback(() => {
    if (!currentThreat?.hasThreat) return;
    activeLessonTagRef.current = `threat-${liveFen}`;
    const steps = buildThreatLesson(currentThreat, currentThreatGemini);
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [currentThreat, currentThreatGemini, liveFen, playLesson]);

  const speakStrategy = useCallback(() => {
    activeLessonTagRef.current = `strategy-${liveFen}`;
    const steps = buildStrategyLesson(
      liveFen,
      playerColor,
      strategyPlan,
      settings.style,
      geminiStrategyTip,
    );
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [
    geminiStrategyTip,
    liveFen,
    playLesson,
    playerColor,
    settings.style,
    strategyPlan,
  ]);

  const speakWarning = useCallback(() => {
    if (!activeWarning) return;
    activeLessonTagRef.current = `warn-${activeWarning.ply}-${warningStateKey ?? ''}`;
    const steps = buildWarningLesson(
      activeWarning,
      settings.style,
      activeWarningGemini,
      {
        movesAhead: settings.movesAhead,
        lessonLength: settings.lessonLength,
      },
    );
    if (steps.length > 0) {
      playLesson(steps, { speak: true });
    }
  }, [
    activeWarning,
    activeWarningGemini,
    playLesson,
    settings.lessonLength,
    settings.movesAhead,
    settings.style,
    warningStateKey,
  ]);

  const startLinePreview = useCallback(() => {
    if (!bestMoveAdvice || bestMoveAdvice.lineUci.length === 0) {
      return;
    }

    const chess = new Chess(liveFen);
    const fens: string[] = [liveFen];
    const lineSan: string[] = [];

    for (const uci of bestMoveAdvice.lineUci) {
      if (uci.length < 4) break;
      try {
        const moved = chess.move({
          from: uci.slice(0, 2) as Square,
          to: uci.slice(2, 4) as Square,
          promotion:
            uci.length >= 5
              ? (uci[4] as 'q' | 'r' | 'b' | 'n')
              : undefined,
        });
        fens.push(chess.fen());
        lineSan.push(moved.san);
      } catch {
        break;
      }
    }

    if (fens.length > 1) {
      setLinePreview({
        baseFen: liveFen,
        fens,
        lineSan,
        step: 1,
      });
    }
  }, [bestMoveAdvice, liveFen]);

  const nextPreviewStep = useCallback(() => {
    setLinePreview((prev) =>
      prev
        ? { ...prev, step: Math.min(prev.fens.length - 1, prev.step + 1) }
        : null,
    );
  }, []);

  const prevPreviewStep = useCallback(() => {
    setLinePreview((prev) =>
      prev ? { ...prev, step: Math.max(0, prev.step - 1) } : null,
    );
  }, []);

  const exitLinePreview = useCallback(() => {
    setLinePreview(null);
  }, []);

  const advanceWarningHint = useCallback(() => {
    if (!activeWarning) return;
    setWarningHint((prev) => {
      const current = prev.ply === activeWarning.ply ? prev.level : 0;
      const next = Math.min(3, current + 1) as 0 | 1 | 2 | 3;
      return { ply: activeWarning.ply, level: next };
    });
  }, [activeWarning]);

  const continueAfterWarning = useCallback(() => {
    if (!activeWarning) return;
    skipLesson();
    sharedGeminiClient.cancelChannel('warning');
    setAcceptedWarningPly(activeWarning.ply);
    setWarningHint({ ply: -1, level: 0 });
  }, [activeWarning, skipLesson]);

  const recordTakeBack = useCallback(() => {
    skipLesson();
    sharedGeminiClient.cancelChannel('warning');
    sharedGeminiClient.cancelChannel('best-move');
    sharedGeminiClient.cancelChannel('threat');
    if (
      activeWarning &&
      activeWarning.hintLevel >= 1 &&
      activeWarning.bestMoveFrom &&
      activeWarning.bestMoveTo
    ) {
      setCarriedHint({
        fen: activeWarning.moveRecord.fenBefore,
        level: activeWarning.hintLevel as 1 | 2 | 3,
        from: activeWarning.bestMoveFrom,
        to: activeWarning.bestMoveTo,
        moveSan: activeWarning.moveRecord.bestMoveSan,
        explanation:
          warningHintExplanation ??
          `${activeWarning.moveRecord.bestMoveSan} is stronger here.`,
      });
    }
    setTakeBacks((n) => n + 1);
    setAcceptedWarningPly(null);
    setWarningHint({ ply: -1, level: 0 });
    lastPlayedWarningPlyRef.current = -1;
  }, [activeWarning, skipLesson, warningHintExplanation]);

  const resetCoachForNewGame = useCallback(() => {
    skipLesson();
    cancelExplainAllMistakes();
    sharedGeminiClient.cancelAll();
    setPositionState(null);
    setTimedOutFen(null);
    setRevealedFen(null);
    setLinePreview(null);
    setAcceptedWarningPly(null);
    setWarningHint({ ply: -1, level: 0 });
    setCarriedHint(null);
    setTakeBacks(0);
    setPraiseToast(null);
    setBatchExplain({
      running: false,
      completed: 0,
      total: 0,
      currentMoveSan: null,
      finished: false,
    });
    lastToastedPlyRef.current = -1;
    lastPlayedWarningPlyRef.current = -1;
    lastPlayedThreatFenRef.current = null;
    lastPlayedPraisePlyRef.current = -1;
    activeLessonTagRef.current = null;
  }, [cancelExplainAllMistakes, skipLesson]);

  const clearTransientOnUndo = useCallback(() => {
    skipLesson();
    cancelExplainAllMistakes();
    sharedGeminiClient.cancelChannel('warning');
    sharedGeminiClient.cancelChannel('best-move');
    sharedGeminiClient.cancelChannel('threat');
    setLinePreview(null);
    setAcceptedWarningPly(null);
    setWarningHint({ ply: -1, level: 0 });
    setCarriedHint(null);
    setPraiseToast(null);
    lastToastedPlyRef.current = -1;
    lastPlayedWarningPlyRef.current = -1;
    lastPlayedThreatFenRef.current = null;
    lastPlayedPraisePlyRef.current = -1;
    activeLessonTagRef.current = null;
  }, [cancelExplainAllMistakes, skipLesson]);

  // Arrows and hint highlight for the Board (only when Coach is ON and viewing live position)
  const { boardArrows, hintFromSquare } = useMemo<{
    boardArrows: { startSquare: Square; endSquare: Square; color: string }[];
    hintFromSquare: Square | null;
  }>(() => {
    if (!settings.enabled || !isLive || activeLinePreview || lesson.currentStep) {
      return { boardArrows: [], hintFromSquare: null };
    }

    // Active warning hint takes priority
    if (activeWarning) {
      const arrows: { startSquare: Square; endSquare: Square; color: string }[] =
        [];
      const fromSq =
        activeWarning.hintLevel >= 1 ? activeWarning.bestMoveFrom : null;
      if (
        activeWarning.hintLevel >= 2 &&
        activeWarning.bestMoveFrom &&
        activeWarning.bestMoveTo
      ) {
        arrows.push({
          startSquare: activeWarning.bestMoveFrom,
          endSquare: activeWarning.bestMoveTo,
          color: 'rgba(74, 163, 255, 0.88)',
        });
      }
      return { boardArrows: arrows, hintFromSquare: fromSq };
    }

    // Carried hint right after taking back
    if (activeCarriedHint && turn === playerColor) {
      const arrows: { startSquare: Square; endSquare: Square; color: string }[] =
        [];
      if (activeCarriedHint.level >= 2) {
        arrows.push({
          startSquare: activeCarriedHint.from,
          endSquare: activeCarriedHint.to,
          color: 'rgba(74, 163, 255, 0.88)',
        });
      }
      return { boardArrows: arrows, hintFromSquare: activeCarriedHint.from };
    }

    if (isGameOver || turn !== playerColor) {
      return { boardArrows: [], hintFromSquare: null };
    }

    const arrows: { startSquare: Square; endSquare: Square; color: string }[] =
      [];

    // Red opponent threat arrow
    if (currentThreat?.hasThreat && currentThreat.from && currentThreat.to) {
      arrows.push({
        startSquare: currentThreat.from,
        endSquare: currentThreat.to,
        color: 'rgba(235, 87, 87, 0.85)',
      });
    }

    // Blue best-move arrow (ONLY when revealed or Always show)
    if (isBestMoveVisible && bestMoveAdvice) {
      arrows.push({
        startSquare: bestMoveAdvice.from,
        endSquare: bestMoveAdvice.to,
        color: 'rgba(74, 163, 255, 0.88)',
      });
    }

    return { boardArrows: arrows, hintFromSquare: null };
  }, [
    activeCarriedHint,
    activeLinePreview,
    activeWarning,
    bestMoveAdvice,
    currentThreat,
    isBestMoveVisible,
    isGameOver,
    isLive,
    lesson.currentStep,
    playerColor,
    settings.enabled,
    turn,
  ]);

  const coachTimedOut = timedOutFen === liveFen;
  const isCoachThinking =
    settings.enabled &&
    engineStatus === 'ready' &&
    !isGameOver &&
    !isNewGameDialogOpen &&
    turn === playerColor &&
    !currentPosData &&
    !coachTimedOut;

  // Should the opponent engine wait before replying?
  const shouldPauseOpponentEngine =
    settings.enabled &&
    (isWaitingForPlayerMoveClassification || activeWarning !== null);

  return {
    settings,
    updateSettings,
    gemini,
    isCoachThinking,
    coachTimedOut,
    currentThreat,
    isThreatGemini: Boolean(currentThreatGemini?.whatWentWrong),
    bestMoveAdvice,
    isBestMoveGemini: Boolean(bestMoveGemini && isBestMoveVisible),
    isBestMoveVisible,
    isExtendingBestLine,
    revealBestMove,
    speakBestMove,
    readWholeBestLine,
    speakThreat,
    speakStrategy,
    speakWarning,
    lesson,
    stopLesson: skipLesson,
    stopSpeech,
    strategyPlan,
    isStrategyGemini: Boolean(geminiStrategyTip),
    evalPlainSummary,
    evalFormatted,
    playerEval,
    linePreview: activeLinePreview,
    startLinePreview,
    nextPreviewStep,
    prevPreviewStep,
    exitLinePreview,
    activeWarning,
    warningExplanation,
    warningHintExplanation,
    carriedHint: activeCarriedHint,
    advanceWarningHint,
    continueAfterWarning,
    recordTakeBack,
    praiseToast,
    stats,
    reviewSummary,
    selectedReviewMove,
    speakReviewMove,
    reviewableMistakeCount: reviewableMistakes.length,
    batchExplain,
    explainAllMistakes,
    cancelExplainAllMistakes,
    boardArrows,
    hintFromSquare,
    shouldPauseOpponentEngine,
    resetCoachForNewGame,
    clearTransientOnUndo,
  };
}
