import { useSyncExternalStore } from 'react';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { classifyMove, SETTLE_DEPTH } from '../analysis/classify';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import { endedByRepetition } from '../analysis/repetition';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { computeAverageAccuracy } from '../coach/explain';
import { ANALYSIS_DEPTH_DEFAULT, clampAnalysisDepth } from '../coach/types';
import { Engine } from '../engine/Engine';
import type { AnalysisLine } from '../engine/types';
import {
  loadSavedGames,
  updateSavedGameAnalysis,
  type SavedGame,
} from '../history/storage';
import { parseSavedGameMoves } from '../review/walkthrough';

const ANALYSIS_TIMEOUT_MS = 5000;

type ImportQueueStatus =
  | 'idle'
  | 'waiting-for-game'
  | 'analyzing';

interface ImportQueueJob {
  game: SavedGame;
  depth: number;
  forceReanalyze: boolean;
  onFinished?: (updated: SavedGame) => void;
}

export interface ImportQueueSnapshot {
  status: ImportQueueStatus;
  currentGameId: string | null;
  currentGameTitle: string | null;
  doneMoves: number;
  totalMoves: number;
  queuedGames: number;
  completedGamesInBatch: number;
  totalGamesInBatch: number;
  errorMessage: string | null;
}

type Listener = () => void;

class ImportAnalysisQueue {
  private queue: ImportQueueJob[] = [];
  private activeJob: ImportQueueJob | null = null;
  private isGameInProgress = false;
  private engine: Engine | null = null;
  private generation = 0;
  private listeners = new Set<Listener>();
  private onHistoryUpdated: (() => void) | null = null;

  private snapshot: ImportQueueSnapshot = {
    status: 'idle',
    currentGameId: null,
    currentGameTitle: null,
    doneMoves: 0,
    totalMoves: 0,
    queuedGames: 0,
    completedGamesInBatch: 0,
    totalGamesInBatch: 0,
    errorMessage: null,
  };

  public setHistoryUpdatedCallback(cb: (() => void) | null): void {
    this.onHistoryUpdated = cb;
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): ImportQueueSnapshot => this.snapshot;

  private emit(patch: Partial<ImportQueueSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private getCached(
    fen: string,
    depth: number,
    multiPV: number,
  ): AnalysisLine[] | null {
    return getCachedFenAnalysis(fen, depth, multiPV);
  }

  private setCached(
    fen: string,
    depth: number,
    multiPV: number,
    lines: AnalysisLine[],
  ): void {
    setCachedFenAnalysis(fen, depth, multiPV, lines);
  }

  private async ensureEngine(): Promise<Engine | null> {
    if (this.engine) return this.engine;
    const eng = new Engine();
    try {
      await eng.init();
      eng.setSkillLevel(20);
      this.engine = eng;
      return eng;
    } catch (err: unknown) {
      eng.destroy();
      this.emit({
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Unable to initialize Stockfish engine for import analysis.',
      });
      return null;
    }
  }

  private destroyEngine(): void {
    if (this.engine) {
      this.engine.destroy();
      this.engine = null;
    }
  }

  /**
   * Pause import analysis while a live Play or Watch game is running, and resume
   * automatically when it finishes.
   */
  public setLiveGameInProgress(inProgress: boolean): void {
    if (this.isGameInProgress === inProgress) return;
    this.isGameInProgress = inProgress;

    if (inProgress) {
      if (this.activeJob) {
        // Put the in-progress job back at the front of the queue and pause cleanly
        this.generation += 1;
        this.engine?.cancel();
        this.queue.unshift(this.activeJob);
        this.activeJob = null;
        this.emit({
          status: 'waiting-for-game',
          queuedGames: this.queue.length,
        });
      } else if (this.queue.length > 0) {
        this.emit({
          status: 'waiting-for-game',
          queuedGames: this.queue.length,
        });
      }
      return;
    }

    if (this.queue.length > 0 && !this.activeJob) {
      void this.drain();
    }
  }

  public enqueue(
    games: SavedGame[],
    options?: {
      depth?: number;
      forceReanalyze?: boolean;
      onGameFinished?: (updated: SavedGame) => void;
    },
  ): void {
    if (games.length === 0) return;
    const depth = clampAnalysisDepth(options?.depth ?? ANALYSIS_DEPTH_DEFAULT);
    const forceReanalyze = Boolean(options?.forceReanalyze);

    const existingIds = new Set<string>([
      ...(this.activeJob ? [this.activeJob.game.id] : []),
      ...this.queue.map((j) => j.game.id),
    ]);

    let added = 0;
    for (const game of games) {
      if (existingIds.has(game.id)) continue;
      existingIds.add(game.id);
      this.queue.push({
        game,
        depth,
        forceReanalyze,
        onFinished: options?.onGameFinished,
      });
      added += 1;
    }

    if (added === 0) return;

    const resetBatch = this.snapshot.status === 'idle';
    this.emit({
      status: this.isGameInProgress ? 'waiting-for-game' : this.snapshot.status,
      queuedGames: this.queue.length,
      completedGamesInBatch: resetBatch
        ? 0
        : this.snapshot.completedGamesInBatch,
      totalGamesInBatch: resetBatch
        ? added
        : this.snapshot.totalGamesInBatch + added,
      errorMessage: null,
    });

    if (!this.isGameInProgress && !this.activeJob) {
      void this.drain();
    }
  }

  public cancelAll(): void {
    this.generation += 1;
    this.queue = [];
    this.activeJob = null;
    this.destroyEngine();
    this.emit({
      status: 'idle',
      currentGameId: null,
      currentGameTitle: null,
      doneMoves: 0,
      totalMoves: 0,
      queuedGames: 0,
      completedGamesInBatch: 0,
      totalGamesInBatch: 0,
      errorMessage: null,
    });
  }

  private async drain(): Promise<void> {
    if (this.activeJob || this.isGameInProgress) return;
    if (this.queue.length === 0) {
      this.destroyEngine();
      this.emit({
        status: 'idle',
        currentGameId: null,
        currentGameTitle: null,
        doneMoves: 0,
        totalMoves: 0,
        queuedGames: 0,
      });
      return;
    }

    const job = this.queue.shift()!;
    this.activeJob = job;
    const runGen = this.generation;
    const { game, depth, forceReanalyze } = job;
    const { history } = parseSavedGameMoves(game);

    const displayTitle =
      game.title ||
      (game.importMeta
        ? `${game.importMeta.whiteName} vs ${game.importMeta.blackName}`
        : game.opening);

    const recordsMap: Record<number, ClassifiedMoveRecord> = {};
    if (!forceReanalyze) {
      for (const rec of game.moveRecords) {
        recordsMap[rec.ply] = rec;
      }
    }

    const toAnalyze = history.filter((mv) => !recordsMap[mv.ply]);
    const totalMoves = history.length;
    let doneMoves = totalMoves - toAnalyze.length;

    this.emit({
      status: 'analyzing',
      currentGameId: game.id,
      currentGameTitle: displayTitle,
      doneMoves,
      totalMoves,
      queuedGames: this.queue.length,
      errorMessage: null,
    });

    if (toAnalyze.length > 0) {
      const eng = await this.ensureEngine();
      if (!eng || this.generation !== runGen || this.isGameInProgress) {
        this.activeJob = null;
        if (!eng) {
          this.cancelAll();
        }
        return;
      }

      const analyzeWithCache = async (
        fen: string,
        multiPV: number,
      ): Promise<AnalysisLine[] | null> => {
        const cached = this.getCached(fen, depth, multiPV);
        if (cached) return cached;
        const lines = await eng.analyze(fen, {
          depth,
          multiPV,
          timeoutMs: ANALYSIS_TIMEOUT_MS,
          settleDepth: SETTLE_DEPTH,
        });
        if (lines && lines.length > 0) {
          this.setCached(fen, depth, multiPV, lines);
        }
        return lines;
      };

      for (let i = 0; i < toAnalyze.length; i += 1) {
        if (this.generation !== runGen || this.isGameInProgress) {
          this.activeJob = null;
          return;
        }

        const mv = toAnalyze[i];
        try {
          const linesBefore = await analyzeWithCache(mv.fenBefore, 3);
          if (this.generation !== runGen || this.isGameInProgress) {
            this.activeJob = null;
            return;
          }

          if (linesBefore && linesBefore.length > 0) {
            const chessAfter = new Chess(mv.fenAfter);
            const drewByRepetition = endedByRepetition(history, mv.ply);
            const isTerminal =
              drewByRepetition || chessAfter.isCheckmate() || chessAfter.isDraw();
            const linesAfter = isTerminal
              ? []
              : ((await analyzeWithCache(mv.fenAfter, 1)) ?? []);

            if (this.generation !== runGen || this.isGameInProgress) {
              this.activeJob = null;
              return;
            }

            const rec = classifyMove({
              ply: mv.ply,
              san: mv.san,
              uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
              color: mv.color,
              fenBefore: mv.fenBefore,
              fenAfter: mv.fenAfter,
              linesBefore,
              linesAfter,
              skipOpeningLeniency: history[0]?.fenBefore !== DEFAULT_POSITION,
              drewByRepetition,
            });
            if (rec) {
              recordsMap[rec.ply] = rec;
            }
          }
        } catch {
          // Timed-out or failed ply stays unclassified without blocking
        }

        doneMoves += 1;

        // Persist partial results every 4 moves and on the final move
        if (i % 4 === 3 || i === toAnalyze.length - 1) {
          this.persistJobRecords(game, recordsMap, depth);
        }

        this.emit({
          doneMoves,
          totalMoves,
          queuedGames: this.queue.length,
        });
      }
    }

    if (this.generation !== runGen || this.isGameInProgress) {
      this.activeJob = null;
      return;
    }

    const updatedGame = this.persistJobRecords(game, recordsMap, depth);
    this.activeJob = null;

    this.emit({
      completedGamesInBatch: this.snapshot.completedGamesInBatch + 1,
      queuedGames: this.queue.length,
    });

    if (updatedGame && job.onFinished) {
      job.onFinished(updatedGame);
    }

    if (this.queue.length > 0 && !this.isGameInProgress) {
      void this.drain();
    } else {
      this.destroyEngine();
      this.emit({
        status: this.isGameInProgress ? 'waiting-for-game' : 'idle',
        currentGameId: null,
        currentGameTitle: null,
        doneMoves: 0,
        totalMoves: 0,
        queuedGames: this.queue.length,
      });
    }
  }

  private persistJobRecords(
    game: SavedGame,
    recordsMap: Record<number, ClassifiedMoveRecord>,
    depth: number,
  ): SavedGame | null {
    const allRecords = Object.values(recordsMap).sort((a, b) => a.ply - b.ply);
    const countBothSides =
      game.mode === 'watch' ||
      (game.mode === 'imported' && game.importMeta?.sideChoice === 'neither');
    const accuracyRecords = countBothSides
      ? allRecords
      : allRecords.filter((r) => r.color === game.playerColor);
    const accuracy = computeAverageAccuracy(accuracyRecords);

    updateSavedGameAnalysis(game.id, allRecords, accuracy, undefined, depth);
    this.onHistoryUpdated?.();

    const latest = loadSavedGames().find((g) => g.id === game.id) ?? null;
    return latest;
  }
}

export const sharedImportQueue = new ImportAnalysisQueue();

export function useImportQueue(): ImportQueueSnapshot {
  return useSyncExternalStore(
    sharedImportQueue.subscribe,
    sharedImportQueue.getSnapshot,
    sharedImportQueue.getSnapshot,
  );
}
