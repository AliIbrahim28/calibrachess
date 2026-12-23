import type { AnalysisLine, AnalyzeOptions, EngineEvaluation } from './types';

const DEFAULT_WORKER_URL = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`;
const INIT_TIMEOUT_MS = 20000;
/** How long past its own time limit a bot move may take before the worker counts as dead. */
const MOVE_GRACE_MS = 5000;
/** A healthy worker answers `stop` almost at once; this long without an answer means it is dead. */
const STOP_GRACE_MS = 4000;
/** Restarts allowed per minute, so a worker that dies on every start can't loop forever. */
const MAX_RESTARTS_PER_MINUTE = 3;

export interface UciStrengthCapabilities {
  hasLimitStrength: boolean;
  eloMin: number | null;
  eloMax: number | null;
}

export interface BestMoveOptions {
  depthCap?: number | null;
}

interface TaskBase {
  /** Set once the task has been run again after a crash; a second crash gives up on it. */
  retried?: boolean;
}

interface BestMoveTask extends TaskBase {
  kind: 'bestmove';
  fen: string;
  movetimeMs: number;
  depthCap: number | null;
  resolve: (move: string | null) => void;
}

interface EvaluateTask extends TaskBase {
  kind: 'evaluate';
  fen: string;
  depth: number;
  resolve: (evaluation: EngineEvaluation | null) => void;
}

interface AnalyzeTask extends TaskBase {
  kind: 'analyze';
  fen: string;
  depth: number;
  multiPV: number;
  timeoutMs?: number;
  settleDepth?: number;
  resolve: (lines: AnalysisLine[] | null) => void;
}

type SearchTask = BestMoveTask | EvaluateTask | AnalyzeTask;

interface CapturedLine extends AnalysisLine {
  isExact: boolean;
  depth: number;
}

interface ActiveSearch {
  task: SearchTask;
  cancelled: boolean;
  stopSent: boolean;
  latestEval: EngineEvaluation;
  multiPVLines: Map<number, CapturedLine>;
  timeoutId: number | null;
}

const SCORE_CP_REGEX = /\bscore cp (-?\d+)\b/;
const SCORE_MATE_REGEX = /\bscore mate (-?\d+)\b/;
const SCORE_BOUND_REGEX = /\b(?:lowerbound|upperbound)\b/;
const DEPTH_REGEX = /\bdepth (\d+)\b/;
const MULTIPV_REGEX = /\bmultipv (\d+)\b/;
const PV_REGEX = /\bpv\s+(.+)$/;
const BESTMOVE_REGEX = /^bestmove\s+(\S+)/;
const UCI_LIMIT_STRENGTH_OPTION_REGEX = /^option\s+name\s+UCI_LimitStrength\b/i;
const UCI_ELO_OPTION_REGEX =
  /^option\s+name\s+UCI_Elo\b.*\bmin\s+(\d+)\b.*\bmax\s+(\d+)\b/i;

/** The engine's lines, best first. */
function capturedLines(search: ActiveSearch, multiPV: number): AnalysisLine[] {
  return Array.from(search.multiPVLines.entries())
    .sort(([a], [b]) => a - b)
    .slice(0, multiPV)
    .map(([, { move, cp, mate, pv }]) => ({ move, cp, mate, pv }));
}

/**
 * What an analysis found before its time ran out, or null when that is not
 * enough. Two lines with the same move mean a new depth was half written.
 */
function linesSoFar(search: ActiveSearch, task: AnalyzeTask): AnalysisLine[] | null {
  const found = [...search.multiPVLines.values()];
  if (!task.settleDepth || found.length === 0) return null;
  if (found.some((line) => line.depth < task.settleDepth!)) return null;
  if (new Set(found.map((line) => line.move)).size < found.length) return null;
  return capturedLines(search, task.multiPV);
}

export class Engine {
  private readonly workerUrl: string;
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private isReady = false;
  private destroyed = false;

  private initStage: 'none' | 'uci' | 'ready' = 'none';
  private initResolve: (() => void) | null = null;
  private initReject: ((error: Error) => void) | null = null;
  private initTimer: number | null = null;

  private activeSearch: ActiveSearch | null = null;
  private queuedSearch: SearchTask | null = null;
  private pendingSkillLevel: number | null = null;
  private pendingOptions = new Map<string, string | number | boolean>();
  /** Everything the engine has been told, so a restarted worker plays the same. */
  private readonly savedOptions = new Map<string, string | number | boolean>();
  private savedSkillLevel: number | null = null;
  private watchdog: number | null = null;
  private restartTimes: number[] = [];
  private currentMultiPV = 1;
  private uciCapabilities: UciStrengthCapabilities = {
    hasLimitStrength: false,
    eloMin: null,
    eloMax: null,
  };

  constructor(workerUrl: string = DEFAULT_WORKER_URL) {
    this.workerUrl = workerUrl;
  }

  public init(): Promise<void> {
    if (this.destroyed) {
      return Promise.reject(new Error('Engine instance has been destroyed.'));
    }
    if (this.isReady) {
      return Promise.resolve();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = new Promise<void>((resolve, reject) => {
      this.initResolve = resolve;
      this.initReject = reject;

      try {
        const worker = new Worker(this.workerUrl);
        this.worker = worker;

        worker.onmessage = (event: MessageEvent<unknown>) => {
          const data = event.data;
          if (typeof data !== 'string') return;
          for (const rawLine of data.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (line) {
              this.handleLine(line);
            }
          }
        };

        worker.onerror = (event: ErrorEvent) => {
          const detail = event.message || 'Failed to load Stockfish Web Worker.';
          this.handleFatalError(new Error(detail));
        };

        worker.onmessageerror = () => {
          this.handleFatalError(
            new Error('Failed to decode message from Stockfish Web Worker.'),
          );
        };

        this.initTimer = window.setTimeout(() => {
          this.handleFatalError(
            new Error('Timed out while initializing the Stockfish engine.'),
          );
        }, INIT_TIMEOUT_MS);

        this.initStage = 'uci';
        worker.postMessage('uci');
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to create Stockfish Web Worker.';
        this.handleFatalError(new Error(message));
      }
    });

    return this.initPromise;
  }

  public getUciCapabilities(): UciStrengthCapabilities {
    return { ...this.uciCapabilities };
  }

  public setOption(name: string, value: string | number | boolean): void {
    if (this.destroyed) return;
    this.pendingOptions.set(name, value);
    this.savedOptions.set(name, value);

    if (this.worker && this.isReady && !this.activeSearch) {
      this.applyPendingOptions();
    }
  }

  public setSkillLevel(level: number): void {
    if (this.destroyed) return;
    const clamped = Math.max(0, Math.min(20, Math.round(level)));
    this.pendingSkillLevel = clamped;
    this.savedSkillLevel = clamped;

    if (this.worker && this.isReady && !this.activeSearch) {
      this.applyPendingSkillLevel();
    }
  }

  public async getBestMove(
    fen: string,
    movetimeMs: number,
    options?: BestMoveOptions,
  ): Promise<string | null> {
    if (this.destroyed) return null;
    if (!this.isReady) {
      await this.init();
    }
    if (this.destroyed) return null;

    const rawDepthCap = options?.depthCap;
    const depthCap =
      typeof rawDepthCap === 'number' && Number.isFinite(rawDepthCap) && rawDepthCap > 0
        ? Math.max(1, Math.round(rawDepthCap))
        : null;

    return new Promise<string | null>((resolve) => {
      this.enqueueSearch({
        kind: 'bestmove',
        fen,
        movetimeMs: Math.max(50, Math.round(movetimeMs)),
        depthCap,
        resolve,
      });
    });
  }

  public async evaluate(
    fen: string,
    depth: number = 12,
  ): Promise<EngineEvaluation | null> {
    if (this.destroyed) return null;
    if (!this.isReady) {
      await this.init();
    }
    if (this.destroyed) return null;

    return new Promise<EngineEvaluation | null>((resolve) => {
      this.enqueueSearch({
        kind: 'evaluate',
        fen,
        depth: Math.max(1, Math.round(depth)),
        resolve,
      });
    });
  }

  public async analyze(
    fen: string,
    options: AnalyzeOptions = {},
  ): Promise<AnalysisLine[] | null> {
    if (this.destroyed) return null;
    if (!this.isReady) {
      await this.init();
    }
    if (this.destroyed) return null;

    const depth = Math.max(1, Math.round(options.depth ?? 14));
    const multiPV = Math.max(1, Math.round(options.multiPV ?? 3));

    return new Promise<AnalysisLine[] | null>((resolve) => {
      this.enqueueSearch({
        kind: 'analyze',
        fen,
        depth,
        multiPV,
        timeoutMs: options.timeoutMs,
        settleDepth: options.settleDepth,
        resolve,
      });
    });
  }

  public cancel(): void {
    if (this.queuedSearch) {
      const dropped = this.queuedSearch;
      this.queuedSearch = null;
      dropped.resolve(null);
    }

    if (this.activeSearch && !this.activeSearch.cancelled) {
      this.clearSearchTimeout(this.activeSearch);
      this.activeSearch.cancelled = true;
      this.activeSearch.task.resolve(null);
      this.sendStop(this.activeSearch);
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearInitTimer();
    this.clearWatchdog();

    if (this.initReject) {
      const reject = this.initReject;
      this.initReject = null;
      this.initResolve = null;
      reject(new Error('Engine destroyed before initialization completed.'));
    }

    if (this.queuedSearch) {
      this.queuedSearch.resolve(null);
      this.queuedSearch = null;
    }

    if (this.activeSearch) {
      this.clearSearchTimeout(this.activeSearch);
      if (!this.activeSearch.cancelled) {
        this.activeSearch.cancelled = true;
        this.activeSearch.task.resolve(null);
      }
      this.activeSearch = null;
    }

    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }

    this.isReady = false;
    this.initPromise = null;
  }

  private enqueueSearch(task: SearchTask): void {
    if (!this.worker || this.destroyed) {
      task.resolve(null);
      return;
    }

    if (this.activeSearch) {
      if (this.queuedSearch) {
        this.queuedSearch.resolve(null);
      }
      this.queuedSearch = task;

      if (!this.activeSearch.cancelled) {
        this.clearSearchTimeout(this.activeSearch);
        this.activeSearch.cancelled = true;
        this.activeSearch.task.resolve(null);
      }
      this.sendStop(this.activeSearch);
      return;
    }

    this.startSearch(task);
  }

  private sendStop(search: ActiveSearch): void {
    if (search.stopSent || !this.worker) return;
    search.stopSent = true;
    this.worker.postMessage('stop');
    this.armWatchdog(search, STOP_GRACE_MS);
  }

  /** Treats the worker as crashed when `search` is still running after `ms`. */
  private armWatchdog(search: ActiveSearch, ms: number): void {
    this.clearWatchdog();
    this.watchdog = window.setTimeout(() => {
      this.watchdog = null;
      if (this.activeSearch === search && !this.destroyed) {
        this.handleFatalError(new Error('The Stockfish engine stopped answering.'));
      }
    }, ms);
  }

  private clearWatchdog(): void {
    if (this.watchdog !== null) {
      window.clearTimeout(this.watchdog);
      this.watchdog = null;
    }
  }

  private startSearch(task: SearchTask): void {
    if (!this.worker || this.destroyed) {
      task.resolve(null);
      return;
    }

    this.applyPendingOptions();
    this.applyPendingSkillLevel();

    const targetMultiPV = task.kind === 'analyze' ? task.multiPV : 1;
    if (this.currentMultiPV !== targetMultiPV) {
      this.worker.postMessage(`setoption name MultiPV value ${targetMultiPV}`);
      this.currentMultiPV = targetMultiPV;
    }

    const search: ActiveSearch = {
      task,
      cancelled: false,
      stopSent: false,
      latestEval: { cp: 0, mate: null },
      multiPVLines: new Map(),
      timeoutId: null,
    };

    if (task.kind === 'analyze' && task.timeoutMs && task.timeoutMs > 0) {
      search.timeoutId = window.setTimeout(() => {
        if (this.activeSearch === search && !search.cancelled) {
          search.cancelled = true;
          task.resolve(linesSoFar(search, task));
          this.sendStop(search);
        }
      }, task.timeoutMs);
    }

    this.activeSearch = search;

    this.worker.postMessage(`position fen ${task.fen}`);
    if (task.kind === 'bestmove') {
      this.armWatchdog(search, task.movetimeMs + MOVE_GRACE_MS);
      if (task.depthCap !== null) {
        this.worker.postMessage(
          `go depth ${task.depthCap} movetime ${task.movetimeMs}`,
        );
      } else {
        this.worker.postMessage(`go movetime ${task.movetimeMs}`);
      }
    } else {
      this.worker.postMessage(`go depth ${task.depth}`);
    }
  }

  private applyPendingOptions(): void {
    if (this.pendingOptions.size === 0 || !this.worker) {
      return;
    }
    for (const [name, value] of this.pendingOptions.entries()) {
      const formatted = typeof value === 'boolean' ? String(value) : `${value}`;
      this.worker.postMessage(`setoption name ${name} value ${formatted}`);
    }
    this.pendingOptions.clear();
  }

  private applyPendingSkillLevel(): void {
    if (this.pendingSkillLevel === null || !this.worker) {
      return;
    }
    this.worker.postMessage(
      `setoption name Skill Level value ${this.pendingSkillLevel}`,
    );
    this.pendingSkillLevel = null;
  }

  private handleLine(line: string): void {
    if (this.initStage === 'uci') {
      if (UCI_LIMIT_STRENGTH_OPTION_REGEX.test(line)) {
        this.uciCapabilities.hasLimitStrength = true;
      } else {
        const eloMatch = UCI_ELO_OPTION_REGEX.exec(line);
        if (eloMatch) {
          this.uciCapabilities.eloMin = Number.parseInt(eloMatch[1], 10);
          this.uciCapabilities.eloMax = Number.parseInt(eloMatch[2], 10);
        }
      }
      if (line === 'uciok') {
        this.initStage = 'ready';
        this.worker?.postMessage('isready');
      }
      return;
    }

    if (this.initStage === 'ready' && line === 'readyok') {
      this.initStage = 'none';
      this.isReady = true;
      this.clearInitTimer();
      for (const [name, value] of this.savedOptions) this.pendingOptions.set(name, value);
      if (this.savedSkillLevel !== null) this.pendingSkillLevel = this.savedSkillLevel;
      this.applyPendingOptions();
      this.applyPendingSkillLevel();
      const resolve = this.initResolve;
      this.initResolve = null;
      this.initReject = null;
      resolve?.();
      return;
    }

    if (!this.activeSearch) {
      return;
    }

    if (!this.activeSearch.cancelled && line.startsWith('info ')) {
      if (this.activeSearch.task.kind === 'evaluate') {
        this.parseEvaluationLine(line, this.activeSearch);
        return;
      }
      if (this.activeSearch.task.kind === 'analyze') {
        this.parseAnalyzeLine(line, this.activeSearch);
        return;
      }
    }

    const bestmoveMatch = BESTMOVE_REGEX.exec(line);
    if (bestmoveMatch) {
      const finished = this.activeSearch;
      this.clearSearchTimeout(finished);
      this.clearWatchdog();
      this.activeSearch = null;

      // Reset MultiPV back to 1 after an analyze() call so evaluate() works cleanly.
      if (
        finished.task.kind === 'analyze' &&
        this.currentMultiPV !== 1 &&
        this.worker &&
        !this.destroyed
      ) {
        this.worker.postMessage('setoption name MultiPV value 1');
        this.currentMultiPV = 1;
      }

      if (!finished.cancelled) {
        if (finished.task.kind === 'bestmove') {
          const move = bestmoveMatch[1];
          finished.task.resolve(move && move !== '(none)' ? move : null);
        } else if (finished.task.kind === 'evaluate') {
          finished.task.resolve(finished.latestEval);
        } else {
          finished.task.resolve(capturedLines(finished, finished.task.multiPV));
        }
      }

      if (this.queuedSearch && !this.destroyed) {
        const nextTask = this.queuedSearch;
        this.queuedSearch = null;
        this.startSearch(nextTask);
      }
    }
  }

  private parseEvaluationLine(line: string, search: ActiveSearch): void {
    const isBound = SCORE_BOUND_REGEX.test(line);
    const hasExistingScore =
      search.latestEval.mate !== null || search.latestEval.cp !== 0;

    if (isBound && hasExistingScore) {
      return;
    }

    const mateMatch = SCORE_MATE_REGEX.exec(line);
    if (mateMatch) {
      search.latestEval = {
        cp: null,
        mate: Number.parseInt(mateMatch[1], 10),
      };
      return;
    }

    const cpMatch = SCORE_CP_REGEX.exec(line);
    if (cpMatch) {
      search.latestEval = {
        cp: Number.parseInt(cpMatch[1], 10),
        mate: null,
      };
    }
  }

  private parseAnalyzeLine(line: string, search: ActiveSearch): void {
    const pvMatch = PV_REGEX.exec(line);
    if (!pvMatch) {
      return;
    }

    const mateMatch = SCORE_MATE_REGEX.exec(line);
    const cpMatch = SCORE_CP_REGEX.exec(line);
    if (!mateMatch && !cpMatch) {
      return;
    }

    const multipvMatch = MULTIPV_REGEX.exec(line);
    const pvIndex = multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1;

    const isBound = SCORE_BOUND_REGEX.test(line);
    const existing = search.multiPVLines.get(pvIndex);
    if (isBound && existing?.isExact) {
      return;
    }

    const pvMoves = pvMatch[1].trim().split(/\s+/).filter(Boolean);
    if (pvMoves.length === 0) {
      return;
    }

    search.multiPVLines.set(pvIndex, {
      move: pvMoves[0],
      cp: mateMatch ? null : Number.parseInt(cpMatch![1], 10),
      mate: mateMatch ? Number.parseInt(mateMatch[1], 10) : null,
      pv: pvMoves,
      isExact: !isBound,
      depth: Number.parseInt(DEPTH_REGEX.exec(line)?.[1] ?? '0', 10),
    });
  }

  /**
   * The worker failed. While starting up, that rejects `init()`. Later on, the
   * worker is replaced and the searches it was doing are run again, so a crash
   * in the middle of a game costs a moment, not the game.
   */
  private handleFatalError(error: Error): void {
    const wasReady = this.isReady;
    this.clearInitTimer();
    this.clearWatchdog();
    this.isReady = false;
    this.initPromise = null;
    this.initStage = 'none';
    this.currentMultiPV = 1;

    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }

    const unfinished: SearchTask[] = [];
    if (this.activeSearch) {
      this.clearSearchTimeout(this.activeSearch);
      if (!this.activeSearch.cancelled) {
        this.activeSearch.cancelled = true;
        unfinished.push(this.activeSearch.task);
      }
      this.activeSearch = null;
    }
    if (this.queuedSearch) {
      unfinished.push(this.queuedSearch);
      this.queuedSearch = null;
    }

    if (this.initReject) {
      const reject = this.initReject;
      this.initReject = null;
      this.initResolve = null;
      reject(error);
    }

    // Only the newest search still matters: a new one always replaces the last.
    const retry = unfinished.pop();
    for (const task of unfinished) task.resolve(null);
    if (!retry) return;
    if (!wasReady || this.destroyed || retry.retried || !this.mayRestart()) {
      retry.resolve(null);
      return;
    }
    retry.retried = true;
    this.init().then(
      () => this.enqueueSearch(retry),
      () => retry.resolve(null),
    );
  }

  private mayRestart(): boolean {
    const now = Date.now();
    this.restartTimes = this.restartTimes.filter((at) => now - at < 60_000);
    if (this.restartTimes.length >= MAX_RESTARTS_PER_MINUTE) return false;
    this.restartTimes.push(now);
    return true;
  }

  private clearInitTimer(): void {
    if (this.initTimer !== null) {
      window.clearTimeout(this.initTimer);
      this.initTimer = null;
    }
  }

  private clearSearchTimeout(search: ActiveSearch): void {
    if (search.timeoutId !== null) {
      window.clearTimeout(search.timeoutId);
      search.timeoutId = null;
    }
  }
}
