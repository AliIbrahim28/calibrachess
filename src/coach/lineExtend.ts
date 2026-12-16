import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCp } from '../analysis/classify';
import type { AnalysisLine, AnalyzeOptions } from '../engine/types';
import { PIECE_VALUES } from './patterns';
import {
  clampMovesAhead,
  MOVES_AHEAD_RELIABILITY_THRESHOLD,
} from './types';

export const SPOKEN_LINE_PREVIEW_PLIES = 4;
export const EXTENSION_TIMEOUT_MS = 5000;
export const MAX_EXTENDED_LINE_CACHE_ENTRIES = 160;
export const MAX_PER_FEN_STEP_CACHE_ENTRIES = 320;
export const LONG_LINE_RELIABILITY_NOTE =
  "Moves after the first few are the engine's best guess and can change.";

export type LineTermination =
  | 'none'
  | 'checkmate'
  | 'stalemate'
  | 'repetition'
  | 'insufficient'
  | 'fifty-move';

export interface TruncatedLineResult {
  uci: string[];
  san: string[];
  fens: string[];
  finalFen: string;
  termination: LineTermination;
  terminationNote: string | null;
  reachedTarget: boolean;
}

export interface ExtendedLineResult extends TruncatedLineResult {
  finalEvalCp: number | null;
  finalMate: number | null;
  fromCache: boolean;
  timedOut: boolean;
}

export interface SpokenLineSummary {
  firstMovesSan: string[];
  spokenSummary: string;
  fullReadText: string;
  terminationNote: string | null;
  isTruncatedForSpeech: boolean;
}

export type LineAnalyzerFn = (
  fen: string,
  options?: AnalyzeOptions,
) => Promise<AnalysisLine[] | null>;

function normalizePositionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

function getTerminationForChess(
  chess: Chess,
  seenCounts: Map<string, number>,
): { termination: LineTermination; note: string | null } {
  if (chess.isCheckmate()) {
    return {
      termination: 'checkmate',
      note: 'The line ends in checkmate.',
    };
  }
  if (chess.isStalemate()) {
    return {
      termination: 'stalemate',
      note: 'The line ends in stalemate.',
    };
  }
  const key = normalizePositionKey(chess.fen());
  if (chess.isThreefoldRepetition() || (seenCounts.get(key) ?? 0) >= 3) {
    return {
      termination: 'repetition',
      note: 'The line ends in a forced repetition.',
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      termination: 'insufficient',
      note: 'The line ends with insufficient material to mate.',
    };
  }
  if (chess.isDrawByFiftyMoves()) {
    return {
      termination: 'fifty-move',
      note: 'The line ends in a fifty-move draw.',
    };
  }
  return { termination: 'none', note: null };
}

/**
 * Plays a UCI PV from `baseFen`, clamping cleanly to `targetPlies` (1..20) and
 * stopping immediately if the line hits checkmate, stalemate, forced repetition,
 * insufficient material, or the 50-move rule.
 */
export function truncateLineAtLimitAndTerminal(
  baseFen: string,
  pvUci: string[],
  targetPlies: number,
): TruncatedLineResult {
  const limit = clampMovesAhead(targetPlies);
  const chess = new Chess(baseFen);
  const seenCounts = new Map<string, number>();
  const initialKey = normalizePositionKey(chess.fen());
  seenCounts.set(initialKey, 1);

  const uci: string[] = [];
  const san: string[] = [];
  const fens: string[] = [chess.fen()];

  const initialTerm = getTerminationForChess(chess, seenCounts);
  if (initialTerm.termination !== 'none') {
    return {
      uci,
      san,
      fens,
      finalFen: chess.fen(),
      termination: initialTerm.termination,
      terminationNote: initialTerm.note,
      reachedTarget: true,
    };
  }

  for (const rawUci of pvUci) {
    if (uci.length >= limit) break;
    const trimmed = rawUci.trim();
    if (trimmed.length < 4) break;
    const from = trimmed.slice(0, 2) as Square;
    const to = trimmed.slice(2, 4) as Square;
    const promotion =
      trimmed.length >= 5
        ? (trimmed[4].toLowerCase() as 'q' | 'r' | 'b' | 'n')
        : undefined;

    try {
      const moved = chess.move({ from, to, promotion });
      uci.push(trimmed);
      san.push(moved.san);
      const nextFen = chess.fen();
      fens.push(nextFen);

      const posKey = normalizePositionKey(nextFen);
      seenCounts.set(posKey, (seenCounts.get(posKey) ?? 0) + 1);

      const term = getTerminationForChess(chess, seenCounts);
      if (term.termination !== 'none') {
        return {
          uci,
          san,
          fens,
          finalFen: nextFen,
          termination: term.termination,
          terminationNote: term.note,
          reachedTarget: true,
        };
      }
    } catch {
      break;
    }
  }

  return {
    uci,
    san,
    fens,
    finalFen: chess.fen(),
    termination: 'none',
    terminationNote: null,
    reachedTarget: uci.length >= limit,
  };
}

function measureMaterialOutcome(
  baseFen: string,
  lineUci: string[],
  perspectiveColor: Color,
): { netPawns: number; biggestWon: PieceSymbol | null; biggestLost: PieceSymbol | null } {
  const chess = new Chess(baseFen);
  let netPawns = 0;
  let biggestWon: PieceSymbol | null = null;
  let biggestWonVal = 0;
  let biggestLost: PieceSymbol | null = null;
  let biggestLostVal = 0;

  for (const raw of lineUci) {
    if (raw.length < 4) break;
    try {
      const moved = chess.move({
        from: raw.slice(0, 2) as Square,
        to: raw.slice(2, 4) as Square,
        promotion:
          raw.length >= 5
            ? (raw[4].toLowerCase() as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });
      if (moved.captured) {
        const val = PIECE_VALUES[moved.captured];
        if (moved.color === perspectiveColor) {
          netPawns += val;
          if (val > biggestWonVal) {
            biggestWonVal = val;
            biggestWon = moved.captured;
          }
        } else {
          netPawns -= val;
          if (val > biggestLostVal) {
            biggestLostVal = val;
            biggestLost = moved.captured;
          }
        }
      }
    } catch {
      break;
    }
  }

  return { netPawns, biggestWon, biggestLost };
}

function describePieceGain(netPawns: number, piece: PieceSymbol | null): string {
  const abs = Math.abs(netPawns);
  if (abs >= 8) return 'a queen';
  if (abs >= 5) return 'a rook';
  if (abs >= 3) {
    if (piece === 'n') return 'a knight';
    if (piece === 'b') return 'a bishop';
    return 'a minor piece';
  }
  if (abs === 2) return 'the exchange';
  return 'a pawn';
}

function describeEndingAdvantage(
  evalCp: number | null | undefined,
  mate: number | null | undefined,
  netPawns: number,
  biggestWon: PieceSymbol | null,
  biggestLost: PieceSymbol | null,
  terminationNote: string | null,
): string {
  if (terminationNote) {
    return terminationNote;
  }

  if (typeof mate === 'number' && mate !== 0) {
    return mate > 0
      ? `you reach a forced checkmate in ${mate}.`
      : `your opponent reaches a forced checkmate in ${Math.abs(mate)}.`;
  }

  const piecesPart =
    netPawns >= 1
      ? `you win ${describePieceGain(netPawns, biggestWon)}`
      : netPawns <= -1
        ? `you lose ${describePieceGain(netPawns, biggestLost)}`
        : '';

  let evalPart = '';
  if (typeof evalCp === 'number') {
    const pawns = Math.round(Math.abs(evalCp) / 100);
    if (evalCp >= 200) {
      evalPart =
        pawns >= 2
          ? `end up about ${pawns} pawns ahead`
          : 'end up clearly ahead';
    } else if (evalCp >= 70) {
      evalPart = 'keep a clear edge';
    } else if (evalCp <= -200) {
      evalPart =
        pawns >= 2
          ? `end up about ${pawns} pawns behind`
          : 'end up clearly behind';
    } else if (evalCp <= -70) {
      evalPart = 'stay under some pressure';
    } else {
      evalPart = 'reach a roughly balanced position';
    }
  }

  if (piecesPart && evalPart) {
    return `${piecesPart} and ${evalPart}.`;
  }
  if (piecesPart) {
    return `${piecesPart}.`;
  }
  if (evalPart) {
    return `you ${evalPart}.`;
  }
  return 'the position stays well coordinated.';
}

/**
 * Builds both the concise spoken summary (reads only the first 4 plies then
 * summarizes where the line leads) and the full-line narration text for the
 * "Read the whole line" button.
 */
export function summarizeSpokenLine(input: {
  baseFen: string;
  lineUci: string[];
  perspectiveColor: Color;
  targetPlies?: number;
  finalEvalCp?: number | null;
  finalMate?: number | null;
}): SpokenLineSummary {
  const { baseFen, lineUci, perspectiveColor, finalEvalCp, finalMate } = input;
  const truncated = truncateLineAtLimitAndTerminal(
    baseFen,
    lineUci,
    input.targetPlies ?? Math.max(1, lineUci.length),
  );
  const { san, uci, terminationNote } = truncated;

  if (san.length === 0) {
    return {
      firstMovesSan: [],
      spokenSummary: terminationNote ?? '',
      fullReadText: terminationNote ?? '',
      terminationNote,
      isTruncatedForSpeech: false,
    };
  }

  const { netPawns, biggestWon, biggestLost } = measureMaterialOutcome(
    baseFen,
    uci,
    perspectiveColor,
  );
  const outcomeSentence = describeEndingAdvantage(
    finalEvalCp,
    finalMate,
    netPawns,
    biggestWon,
    biggestLost,
    terminationNote,
  );

  const firstMovesSan = san.slice(0, SPOKEN_LINE_PREVIEW_PLIES);
  const isTruncatedForSpeech = san.length > SPOKEN_LINE_PREVIEW_PLIES;

  let spokenSummary: string;
  if (isTruncatedForSpeech) {
    spokenSummary = terminationNote
      ? `After ${firstMovesSan.join(', ')}, the line continues and ${terminationNote.charAt(0).toLowerCase()}${terminationNote.slice(1)}`
      : `After ${firstMovesSan.join(', ')}, and after that ${outcomeSentence}`;
  } else {
    spokenSummary = terminationNote
      ? `After ${san.join(', ')}, ${terminationNote.charAt(0).toLowerCase()}${terminationNote.slice(1)}`
      : `After ${san.join(', ')}, ${outcomeSentence}`;
  }

  const fullReadText = terminationNote
    ? `Full line: ${san.join(', ')}. ${terminationNote}`
    : `Full line: ${san.join(', ')}. In the end, ${outcomeSentence}`;

  return {
    firstMovesSan,
    spokenSummary,
    fullReadText,
    terminationNote,
    isTruncatedForSpeech,
  };
}

/**
 * Formats a SAN list with chess move numbering starting from `baseFen`,
 * marking later moves (index >= 4 when movesAhead > 10) as muted.
 */
export interface NumberedLinePly {
  index: number;
  san: string;
  label: string;
  isMutedTail: boolean;
}

export function formatNumberedLine(
  baseFen: string,
  lineSan: string[],
  movesAhead: number,
): NumberedLinePly[] {
  const parts = baseFen.trim().split(/\s+/);
  const startTurn: Color = parts[1] === 'b' ? 'b' : 'w';
  const startMoveNum = Number.parseInt(parts[5] ?? '1', 10) || 1;
  const shouldMuteTail = movesAhead > MOVES_AHEAD_RELIABILITY_THRESHOLD;

  return lineSan.map((san, idx) => {
    const isWhite = startTurn === 'w' ? idx % 2 === 0 : idx % 2 === 1;
    const offset = startTurn === 'b' ? idx + 1 : idx;
    const moveNumber = startMoveNum + Math.floor(offset / 2);
    const prefix = isWhite
      ? `${moveNumber}.`
      : idx === 0
        ? `${moveNumber}...`
        : '';
    return {
      index: idx,
      san,
      label: prefix ? `${prefix} ${san}` : san,
      isMutedTail: shouldMuteTail && idx >= SPOKEN_LINE_PREVIEW_PLIES,
    };
  });
}

/**
 * Bounded LRU-like FIFO cache for extended PV lines and per-FEN engine steps.
 */
export class BoundedLineCache {
  private readonly lineCache = new Map<string, ExtendedLineResult>();
  private readonly fenStepCache = new Map<string, AnalysisLine>();
  private readonly maxLineEntries: number;
  private readonly maxFenEntries: number;

  constructor(
    maxLineEntries: number = MAX_EXTENDED_LINE_CACHE_ENTRIES,
    maxFenEntries: number = MAX_PER_FEN_STEP_CACHE_ENTRIES,
  ) {
    this.maxLineEntries = maxLineEntries;
    this.maxFenEntries = maxFenEntries;
  }

  public getLine(
    fen: string,
    depth: number,
    targetPlies: number,
  ): ExtendedLineResult | null {
    const key = `${normalizePositionKey(fen)}|d${depth}|t${targetPlies}`;
    const hit = this.lineCache.get(key);
    if (!hit) return null;
    // Refresh recency
    this.lineCache.delete(key);
    this.lineCache.set(key, hit);
    return { ...hit, fromCache: true };
  }

  public setLine(
    fen: string,
    depth: number,
    targetPlies: number,
    value: ExtendedLineResult,
  ): void {
    const key = `${normalizePositionKey(fen)}|d${depth}|t${targetPlies}`;
    if (this.lineCache.has(key)) {
      this.lineCache.delete(key);
    } else if (this.lineCache.size >= this.maxLineEntries) {
      const oldest = this.lineCache.keys().next().value;
      if (oldest !== undefined) {
        this.lineCache.delete(oldest);
      }
    }
    this.lineCache.set(key, value);
  }

  public getFenStep(fen: string): AnalysisLine | null {
    const key = normalizePositionKey(fen);
    const hit = this.fenStepCache.get(key);
    if (!hit) return null;
    this.fenStepCache.delete(key);
    this.fenStepCache.set(key, hit);
    return hit;
  }

  public setFenStep(fen: string, line: AnalysisLine): void {
    const key = normalizePositionKey(fen);
    if (this.fenStepCache.has(key)) {
      this.fenStepCache.delete(key);
    } else if (this.fenStepCache.size >= this.maxFenEntries) {
      const oldest = this.fenStepCache.keys().next().value;
      if (oldest !== undefined) {
        this.fenStepCache.delete(oldest);
      }
    }
    this.fenStepCache.set(key, line);
  }

  public clear(): void {
    this.lineCache.clear();
    this.fenStepCache.clear();
  }

  public get size(): number {
    return this.lineCache.size;
  }
}

export const sharedLineCache = new BoundedLineCache();

let activeExtensionJobId = 0;

export function cancelActiveLineExtension(): void {
  activeExtensionJobId += 1;
}

export interface ExtendLineOptions {
  baseFen: string;
  initialPvUci: string[];
  targetPlies: number;
  perspectiveColor: Color;
  analyzeFen: LineAnalyzerFn;
  cache?: BoundedLineCache;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Lazily extends a PV line to `targetPlies` (1..20):
 * 1) Truncates `initialPvUci` and checks for mate/draw termination first.
 * 2) If shorter than `targetPlies`, re-analyzes `baseFen` at depth = max(14, targetPlies + 6).
 * 3) If still shorter, steps forward from the end of the line asking the engine for its
 *    best move (caching every position by FEN).
 * Enforces at most one extension job at a time and a 5s total timeout. Never throws.
 */
export async function extendLineLazily(
  options: ExtendLineOptions,
): Promise<ExtendedLineResult | null> {
  const {
    baseFen,
    initialPvUci,
    perspectiveColor,
    analyzeFen,
    cache = sharedLineCache,
    timeoutMs = EXTENSION_TIMEOUT_MS,
    signal,
  } = options;

  const targetPlies = clampMovesAhead(options.targetPlies);
  const initialTruncated = truncateLineAtLimitAndTerminal(
    baseFen,
    initialPvUci,
    targetPlies,
  );

  if (
    initialTruncated.reachedTarget ||
    initialTruncated.termination !== 'none'
  ) {
    return {
      ...initialTruncated,
      finalEvalCp: null,
      finalMate: null,
      fromCache: false,
      timedOut: false,
    };
  }

  const deeperDepth = Math.max(14, targetPlies + 6);
  const cached = cache.getLine(baseFen, deeperDepth, targetPlies);
  if (cached) {
    return cached;
  }

  const myJobId = ++activeExtensionJobId;
  const startedAt = Date.now();
  const isCancelled = () =>
    myJobId !== activeExtensionJobId || Boolean(signal?.aborted);
  const remainingMs = () => timeoutMs - (Date.now() - startedAt);

  let workingPv = [...initialTruncated.uci];
  let currentResult = initialTruncated;
  let finalEvalCp: number | null = null;
  let finalMate: number | null = null;
  let timedOut = false;

  const convertLineScoreToPerspective = (
    line: AnalysisLine,
    fenOfLine: string,
  ): { cp: number; mate: number | null } => {
    const turnInFen: Color =
      fenOfLine.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
    const rawCp = scoreToCp(line, false);
    const sameSide = turnInFen === perspectiveColor;
    const cp = sameSide ? rawCp : -rawCp;
    const mate =
      line.mate !== null ? (sameSide ? line.mate : -line.mate) : null;
    return { cp, mate };
  };

  try {
    // Pass 1: Re-analyze base position at higher depth = max(14, movesAhead + 6)
    const rem1 = remainingMs();
    if (rem1 > 200 && !isCancelled()) {
      const deepLines = await analyzeFen(baseFen, {
        depth: deeperDepth,
        multiPV: 1,
        timeoutMs: Math.min(rem1, 2500),
      });
      if (isCancelled()) return null;

      const top = deepLines?.[0];
      if (top && top.pv.length > 0) {
        cache.setFenStep(baseFen, top);
        const score = convertLineScoreToPerspective(top, baseFen);
        finalEvalCp = score.cp;
        finalMate = score.mate;

        // Only replace workingPv if it matches or extends our chosen first move
        const sameFirstMove =
          workingPv.length === 0 || top.pv[0] === workingPv[0];
        if (sameFirstMove && top.pv.length > workingPv.length) {
          workingPv = [...top.pv];
          currentResult = truncateLineAtLimitAndTerminal(
            baseFen,
            workingPv,
            targetPlies,
          );
        }
      }
    }

    // Pass 2: Iteratively extend from the end of the line until targetPlies or terminal/timeout
    let safetySteps = 0;
    const maxStepCalls = targetPlies + 2;
    while (
      !currentResult.reachedTarget &&
      currentResult.termination === 'none' &&
      safetySteps < maxStepCalls
    ) {
      if (isCancelled()) return null;
      const rem = remainingMs();
      if (rem <= 150) {
        timedOut = true;
        break;
      }

      safetySteps += 1;
      const tailFen = currentResult.finalFen;
      let nextLine = cache.getFenStep(tailFen);

      if (!nextLine) {
        const analyzed = await analyzeFen(tailFen, {
          depth: Math.max(12, Math.min(16, targetPlies + 2)),
          multiPV: 1,
          timeoutMs: Math.min(rem, 1500),
        });
        if (isCancelled()) return null;
        nextLine = analyzed?.[0] ?? null;
        if (nextLine) {
          cache.setFenStep(tailFen, nextLine);
        }
      }

      if (!nextLine) {
        break;
      }

      const tailMoves =
        nextLine.pv.length > 0
          ? nextLine.pv
          : nextLine.move
            ? [nextLine.move]
            : [];
      if (tailMoves.length === 0) {
        break;
      }

      const score = convertLineScoreToPerspective(nextLine, tailFen);
      finalEvalCp = score.cp;
      finalMate = score.mate;

      const prevLen = currentResult.uci.length;
      workingPv = [...currentResult.uci, ...tailMoves];
      currentResult = truncateLineAtLimitAndTerminal(
        baseFen,
        workingPv,
        targetPlies,
      );

      // Guard against invalid moves failing to advance the line
      if (currentResult.uci.length <= prevLen) {
        break;
      }
    }
  } catch {
    // Fall back silently to whatever portion of the line we already have
  }

  if (isCancelled()) return null;

  const finalResult: ExtendedLineResult = {
    ...currentResult,
    finalEvalCp,
    finalMate,
    fromCache: false,
    timedOut,
  };

  if (finalResult.uci.length > initialTruncated.uci.length || finalResult.reachedTarget) {
    cache.setLine(baseFen, deeperDepth, targetPlies, finalResult);
  }

  return finalResult;
}
