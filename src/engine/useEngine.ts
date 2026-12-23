import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine } from './Engine';
import { applyStrengthPlanToEngine, BOT_RATING_MAX, clampBotRating } from './strength';
import {
  toWhitePerspective,
  type AnalysisLine,
  type AnalyzeOptions,
  type EngineEvaluation,
  type EngineLifecycleStatus,
} from './types';

const MIN_ENGINE_DELAY_MS = 400;
const DEFAULT_ANALYZE_DEPTH = 14;
const DEFAULT_EVAL_DEPTH = 12;

interface CachedAnalysis {
  lines: AnalysisLine[];
  multiPV: number;
  depth: number;
}

function getMoveTimeMs(rating: number): number {
  if (rating < 1400) return 150;
  if (rating < 1900) return 220;
  if (rating < 2400) return 320;
  return 420;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export interface UseEngineResult {
  status: EngineLifecycleStatus;
  error: string | null;
  /** Approximate rating the bot plays at. */
  botRating: number;
  isThinking: boolean;
  evaluation: EngineEvaluation;
  setBotRating: (rating: number) => void;
  requestBestMove: (fen: string) => Promise<string | null>;
  analyzeFen: (
    fen: string,
    options?: AnalyzeOptions,
  ) => Promise<AnalysisLine[] | null>;
  evaluatePosition: (fen: string, preferredMultiPV?: number) => void;
  syncDisplayedEvalFen: (fen: string) => void;
  setFixedEvaluation: (evaluation: EngineEvaluation) => void;
  setAnalysisBusy: (busy: boolean) => void;
  cancelMoveSearch: () => void;
  cancelAnalysisSearch: () => void;
  cancelAll: () => void;
  restartWorkers: () => void;
}

export function useEngine(initialBotRating: number = BOT_RATING_MAX): UseEngineResult {
  const playEngineRef = useRef<Engine | null>(null);
  const analysisEngineRef = useRef<Engine | null>(null);
  const analysisCacheRef = useRef<Map<string, CachedAnalysis>>(new Map());
  const moveTokenRef = useRef(0);
  const evalTokenRef = useRef(0);
  const analysisBusyRef = useRef(false);
  const displayedEvalFenRef = useRef<string | null>(null);
  const deferredEvalRef = useRef<{ fen: string; multiPV: number } | null>(null);

  const [status, setStatus] = useState<EngineLifecycleStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [botRating, setBotRatingState] = useState(initialBotRating);
  const [isThinking, setIsThinking] = useState(false);
  const [evaluation, setEvaluation] = useState<EngineEvaluation>({
    cp: 0,
    mate: null,
  });

  const botRatingRef = useRef(botRating);
  const depthCapRef = useRef<number | null>(null);

  const bootGenerationRef = useRef(0);

  const spawnWorkers = useCallback(() => {
    const gen = ++bootGenerationRef.current;

    playEngineRef.current?.destroy();
    analysisEngineRef.current?.destroy();
    playEngineRef.current = null;
    analysisEngineRef.current = null;
    analysisCacheRef.current.clear();

    const playEngine = new Engine();
    const analysisEngine = new Engine();
    playEngineRef.current = playEngine;
    analysisEngineRef.current = analysisEngine;

    void Promise.all([playEngine.init(), analysisEngine.init()])
      .then(() => {
        if (bootGenerationRef.current !== gen) {
          playEngine.destroy();
          analysisEngine.destroy();
          return;
        }
        depthCapRef.current = applyStrengthPlanToEngine(playEngine, botRatingRef.current).depthCap;
        analysisEngine.setSkillLevel(20);
        setStatus('ready');
        setError(null);
      })
      .catch((err: unknown) => {
        if (bootGenerationRef.current !== gen) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to initialize Stockfish engine.';
        setStatus('error');
        setError(message);
        setIsThinking(false);
      });
  }, []);

  useEffect(() => {
    spawnWorkers();

    const terminate = () => {
      bootGenerationRef.current += 1;
      playEngineRef.current?.destroy();
      analysisEngineRef.current?.destroy();
      playEngineRef.current = null;
      analysisEngineRef.current = null;
    };

    // Not on `pagehide`: the browser stops workers itself when a page is
    // really gone, and a page it only sets aside comes back with this state.
    return () => {
      moveTokenRef.current += 1;
      evalTokenRef.current += 1;
      terminate();
    };
  }, [spawnWorkers]);

  const restartWorkers = useCallback(() => {
    moveTokenRef.current += 1;
    evalTokenRef.current += 1;
    deferredEvalRef.current = null;
    setIsThinking(false);
    setStatus('loading');
    spawnWorkers();
  }, [spawnWorkers]);

  const setBotRating = useCallback(
    (rating: number) => {
      const clamped = clampBotRating(rating);
      botRatingRef.current = clamped;
      setBotRatingState(clamped);
      // A bot still starting up reads the ref once it is ready.
      if (playEngineRef.current && status === 'ready') {
        depthCapRef.current = applyStrengthPlanToEngine(playEngineRef.current, clamped).depthCap;
      }
    },
    [status],
  );

  const cancelMoveSearch = useCallback(() => {
    moveTokenRef.current += 1;
    playEngineRef.current?.cancel();
    setIsThinking(false);
  }, []);

  const cancelAnalysisSearch = useCallback(() => {
    evalTokenRef.current += 1;
    deferredEvalRef.current = null;
    analysisEngineRef.current?.cancel();
  }, []);

  const cancelAll = useCallback(() => {
    moveTokenRef.current += 1;
    evalTokenRef.current += 1;
    deferredEvalRef.current = null;
    playEngineRef.current?.cancel();
    analysisEngineRef.current?.cancel();
    setIsThinking(false);
  }, []);

  const requestBestMove = useCallback(
    async (fen: string): Promise<string | null> => {
      const engine = playEngineRef.current;
      if (!engine || status !== 'ready') {
        return null;
      }

      const token = ++moveTokenRef.current;
      setIsThinking(true);
      const startedAt = performance.now();

      try {
        const bestMove = await engine.getBestMove(fen, getMoveTimeMs(botRatingRef.current), {
          depthCap: depthCapRef.current,
        });

        if (moveTokenRef.current !== token) {
          return null;
        }

        const elapsed = performance.now() - startedAt;
        const remainingDelay = MIN_ENGINE_DELAY_MS - elapsed;
        if (remainingDelay > 0) {
          await sleep(remainingDelay);
        }

        if (moveTokenRef.current !== token) {
          return null;
        }

        setIsThinking(false);
        return bestMove;
      } catch (err) {
        if (moveTokenRef.current === token) {
          setIsThinking(false);
          setStatus('error');
          setError(
            err instanceof Error ? err.message : 'Engine search failed.',
          );
        }
        return null;
      }
    },
    [status],
  );

  const analyzeFen = useCallback(
    async (
      fen: string,
      options: AnalyzeOptions = {},
    ): Promise<AnalysisLine[] | null> => {
      const depth = options.depth ?? DEFAULT_ANALYZE_DEPTH;
      const multiPV = options.multiPV ?? 3;

      const cached = analysisCacheRef.current.get(fen);
      if (cached && cached.multiPV >= multiPV) {
        if (displayedEvalFenRef.current === fen && cached.lines[0]) {
          setEvaluation(toWhitePerspective(cached.lines[0], fen));
        }
        return cached.lines;
      }

      const engine = analysisEngineRef.current;
      if (!engine || status !== 'ready') {
        return null;
      }

      try {
        const lines = await engine.analyze(fen, {
          depth,
          multiPV,
          timeoutMs: options.timeoutMs,
          settleDepth: options.settleDepth,
        });

        if (!lines) {
          return null;
        }

        if (lines.length > 0) {
          const existing = analysisCacheRef.current.get(fen);
          if (!existing || existing.multiPV <= multiPV) {
            analysisCacheRef.current.set(fen, { lines, multiPV, depth });
          }

          if (displayedEvalFenRef.current === fen && lines[0]) {
            setEvaluation(toWhitePerspective(lines[0], fen));
          }
        }

        return lines;
      } catch {
        return null;
      }
    },
    [status],
  );

  const runEvalForFen = useCallback(
    (fen: string, preferredMultiPV: number) => {
      const cached = analysisCacheRef.current.get(fen);
      if (cached && cached.lines[0]) {
        setEvaluation(toWhitePerspective(cached.lines[0], fen));
        if (cached.multiPV >= preferredMultiPV) {
          return;
        }
      }

      const engine = analysisEngineRef.current;
      if (!engine || status !== 'ready') {
        return;
      }

      const token = ++evalTokenRef.current;
      const depth =
        preferredMultiPV > 1 ? DEFAULT_ANALYZE_DEPTH : DEFAULT_EVAL_DEPTH;

      void engine
        .analyze(fen, {
          depth,
          multiPV: preferredMultiPV,
          timeoutMs: 5000,
        })
        .then((lines) => {
          if (!lines || lines.length === 0 || evalTokenRef.current !== token) {
            return;
          }

          const existing = analysisCacheRef.current.get(fen);
          if (!existing || existing.multiPV <= preferredMultiPV) {
            analysisCacheRef.current.set(fen, {
              lines,
              multiPV: preferredMultiPV,
              depth,
            });
          }

          if (displayedEvalFenRef.current === fen) {
            setEvaluation(toWhitePerspective(lines[0], fen));
          }
        })
        .catch(() => {
          // Non-fatal: eval bar keeps its previous score.
        });
    },
    [status],
  );

  const evaluatePosition = useCallback(
    (fen: string, preferredMultiPV: number = 1) => {
      displayedEvalFenRef.current = fen;

      const cached = analysisCacheRef.current.get(fen);
      if (cached && cached.lines[0]) {
        setEvaluation(toWhitePerspective(cached.lines[0], fen));
        if (cached.multiPV >= preferredMultiPV) {
          deferredEvalRef.current = null;
          return;
        }
      }

      if (analysisBusyRef.current) {
        deferredEvalRef.current = { fen, multiPV: preferredMultiPV };
        return;
      }

      deferredEvalRef.current = null;
      runEvalForFen(fen, preferredMultiPV);
    },
    [runEvalForFen],
  );

  const syncDisplayedEvalFen = useCallback((fen: string) => {
    displayedEvalFenRef.current = fen;
    const cached = analysisCacheRef.current.get(fen);
    if (cached && cached.lines[0]) {
      setEvaluation(toWhitePerspective(cached.lines[0], fen));
    }
  }, []);

  const setAnalysisBusy = useCallback(
    (busy: boolean) => {
      analysisBusyRef.current = busy;
      if (!busy && deferredEvalRef.current) {
        const next = deferredEvalRef.current;
        deferredEvalRef.current = null;
        if (displayedEvalFenRef.current === next.fen) {
          runEvalForFen(next.fen, next.multiPV);
        }
      }
    },
    [runEvalForFen],
  );

  const setFixedEvaluation = useCallback((fixed: EngineEvaluation) => {
    displayedEvalFenRef.current = null;
    deferredEvalRef.current = null;
    evalTokenRef.current += 1;
    if (!analysisBusyRef.current) {
      analysisEngineRef.current?.cancel();
    }
    setEvaluation(fixed);
  }, []);

  return {
    status,
    error,
    botRating,
    isThinking,
    evaluation,
    setBotRating,
    requestBestMove,
    analyzeFen,
    evaluatePosition,
    syncDisplayedEvalFen,
    setFixedEvaluation,
    setAnalysisBusy,
    cancelMoveSearch,
    cancelAnalysisSearch,
    cancelAll,
    restartWorkers,
  };
}
