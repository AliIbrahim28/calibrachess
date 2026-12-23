import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess, type Color } from 'chess.js';
import type {
  AnalysisLine,
  AnalyzeOptions,
  EngineLifecycleStatus,
} from '../engine/types';
import { classifyMove, SETTLE_DEPTH } from './classify';
import type { MoveRecord } from './types';

const ANALYSIS_DEPTH = 14;
const ANALYSIS_TIMEOUT_MS = 5000;
/** The most the position before the move may take; the position after needs time too. */
const BEFORE_TIMEOUT_MS = 3000;

export interface PendingClassification {
  ply: number;
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  skipOpeningLeniency?: boolean;
  drewByRepetition?: boolean;
}

interface UseMoveAnalysisParams {
  engineStatus: EngineLifecycleStatus;
  analyzeFen: (
    fen: string,
    options?: AnalyzeOptions,
  ) => Promise<AnalysisLine[] | null>;
  setAnalysisBusy: (busy: boolean) => void;
  cancelAnalysisSearch: () => void;
}

export function useMoveAnalysis({
  engineStatus,
  analyzeFen,
  setAnalysisBusy,
  cancelAnalysisSearch,
}: UseMoveAnalysisParams) {
  const [recordsByPly, setRecordsByPly] = useState<Record<number, MoveRecord>>(
    {},
  );
  const [analyzingPlies, setAnalyzingPlies] = useState<number[]>([]);
  const [unclassifiedPlies, setUnclassifiedPlies] = useState<number[]>([]);

  const queueRef = useRef<PendingClassification[]>([]);
  const isDrainingRef = useRef(false);
  const activeTaskRef = useRef<PendingClassification | null>(null);
  const generationRef = useRef(0);
  const maxValidPlyRef = useRef(0);
  const engineStatusRef = useRef(engineStatus);

  useEffect(() => {
    engineStatusRef.current = engineStatus;
  }, [engineStatus]);

  const removeFromAnalyzing = useCallback((ply: number) => {
    setAnalyzingPlies((prev) => prev.filter((item) => item !== ply));
  }, []);

  const markUnclassified = useCallback((ply: number) => {
    setUnclassifiedPlies((prev) =>
      prev.includes(ply) ? prev : [...prev, ply],
    );
  }, []);

  const drainQueue = useCallback(async () => {
    if (isDrainingRef.current || engineStatusRef.current !== 'ready') {
      return;
    }

    isDrainingRef.current = true;
    setAnalysisBusy(true);

    try {
      while (queueRef.current.length > 0 && engineStatusRef.current === 'ready') {
        const task = queueRef.current.shift()!;
        activeTaskRef.current = task;
        const runGeneration = generationRef.current;
        const startedAt = performance.now();

        try {
          const linesBefore = await analyzeFen(task.fenBefore, {
            depth: ANALYSIS_DEPTH,
            multiPV: 3,
            timeoutMs: BEFORE_TIMEOUT_MS,
            settleDepth: SETTLE_DEPTH,
          });

          if (
            generationRef.current !== runGeneration ||
            task.ply > maxValidPlyRef.current
          ) {
            removeFromAnalyzing(task.ply);
            continue;
          }

          if (!linesBefore || linesBefore.length === 0) {
            markUnclassified(task.ply);
            removeFromAnalyzing(task.ply);
            continue;
          }

          const chessAfter = new Chess(task.fenAfter);
          const isTerminalAfter =
            Boolean(task.drewByRepetition) ||
            chessAfter.isCheckmate() ||
            chessAfter.isDraw();

          let linesAfter: AnalysisLine[] = [];
          if (!isTerminalAfter) {
            const elapsed = performance.now() - startedAt;
            const remaining = ANALYSIS_TIMEOUT_MS - elapsed;
            if (remaining <= 150) {
              markUnclassified(task.ply);
              removeFromAnalyzing(task.ply);
              continue;
            }

            const analyzedAfter = await analyzeFen(task.fenAfter, {
              depth: ANALYSIS_DEPTH,
              multiPV: 1,
              timeoutMs: remaining,
              settleDepth: SETTLE_DEPTH,
            });

            if (
              generationRef.current !== runGeneration ||
              task.ply > maxValidPlyRef.current
            ) {
              removeFromAnalyzing(task.ply);
              continue;
            }

            if (!analyzedAfter || analyzedAfter.length === 0) {
              markUnclassified(task.ply);
              removeFromAnalyzing(task.ply);
              continue;
            }

            linesAfter = analyzedAfter;
          }

          const record = classifyMove({
            ply: task.ply,
            san: task.san,
            uci: task.uci,
            color: task.color,
            fenBefore: task.fenBefore,
            fenAfter: task.fenAfter,
            linesBefore,
            linesAfter,
            skipOpeningLeniency: task.skipOpeningLeniency,
            drewByRepetition: task.drewByRepetition,
          });

          if (
            generationRef.current !== runGeneration ||
            task.ply > maxValidPlyRef.current
          ) {
            removeFromAnalyzing(task.ply);
            continue;
          }

          if (record) {
            setRecordsByPly((prev) => ({ ...prev, [record.ply]: record }));
          } else {
            markUnclassified(task.ply);
          }
          removeFromAnalyzing(task.ply);
        } catch {
          if (
            generationRef.current === runGeneration &&
            task.ply <= maxValidPlyRef.current
          ) {
            markUnclassified(task.ply);
          }
          removeFromAnalyzing(task.ply);
        } finally {
          if (activeTaskRef.current === task) {
            activeTaskRef.current = null;
          }
        }
      }
    } finally {
      isDrainingRef.current = false;
      activeTaskRef.current = null;
      setAnalysisBusy(false);
    }
  }, [analyzeFen, markUnclassified, removeFromAnalyzing, setAnalysisBusy]);

  useEffect(() => {
    if (engineStatus === 'ready' && queueRef.current.length > 0) {
      void drainQueue();
    }
  }, [drainQueue, engineStatus]);

  const enqueueMove = useCallback(
    (task: PendingClassification) => {
      maxValidPlyRef.current = Math.max(maxValidPlyRef.current, task.ply);

      if (engineStatusRef.current === 'error') {
        markUnclassified(task.ply);
        return;
      }

      queueRef.current = queueRef.current.filter(
        (existing) => existing.ply !== task.ply,
      );
      queueRef.current.push(task);

      setAnalyzingPlies((prev) =>
        prev.includes(task.ply) ? prev : [...prev, task.ply],
      );
      setUnclassifiedPlies((prev) => prev.filter((p) => p !== task.ply));

      if (engineStatusRef.current === 'ready') {
        void drainQueue();
      }
    },
    [drainQueue, markUnclassified],
  );

  const pruneAbovePly = useCallback(
    (maxPly: number) => {
      maxValidPlyRef.current = maxPly;
      queueRef.current = queueRef.current.filter((task) => task.ply <= maxPly);

      if (activeTaskRef.current && activeTaskRef.current.ply > maxPly) {
        generationRef.current += 1;
        cancelAnalysisSearch();
      }

      setRecordsByPly((prev) => {
        const next: Record<number, MoveRecord> = {};
        for (const [key, value] of Object.entries(prev)) {
          const ply = Number(key);
          if (ply <= maxPly) {
            next[ply] = value;
          }
        }
        return next;
      });
      setAnalyzingPlies((prev) => prev.filter((ply) => ply <= maxPly));
      setUnclassifiedPlies((prev) => prev.filter((ply) => ply <= maxPly));
    },
    [cancelAnalysisSearch],
  );

  const resetAnalysis = useCallback(() => {
    generationRef.current += 1;
    maxValidPlyRef.current = 0;
    queueRef.current = [];
    cancelAnalysisSearch();
    setRecordsByPly({});
    setAnalyzingPlies([]);
    setUnclassifiedPlies([]);
  }, [cancelAnalysisSearch]);

  const loadStoredRecords = useCallback(
    (records: MoveRecord[]) => {
      generationRef.current += 1;
      queueRef.current = [];
      cancelAnalysisSearch();
      const map: Record<number, MoveRecord> = {};
      let maxPly = 0;
      for (const rec of records) {
        map[rec.ply] = rec;
        if (rec.ply > maxPly) maxPly = rec.ply;
      }
      maxValidPlyRef.current = maxPly;
      setRecordsByPly(map);
      setAnalyzingPlies([]);
      setUnclassifiedPlies([]);
    },
    [cancelAnalysisSearch],
  );

  return {
    recordsByPly,
    analyzingPlies,
    unclassifiedPlies,
    enqueueMove,
    pruneAbovePly,
    resetAnalysis,
    loadStoredRecords,
  };
}
