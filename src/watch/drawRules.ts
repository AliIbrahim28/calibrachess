import { Chess, type Square } from 'chess.js';
import type { MoveRecord as GameMove } from '../game/types';

export type DrawSensitivity = 'quick' | 'normal' | 'patient';

export type WatchDrawReason =
  | 'stalemate'
  | 'threefold'
  | 'fifty-move'
  | 'insufficient-material'
  | 'agreement'
  | 'move-limit';

export const DRAW_SENSITIVITY_MOVES: Record<DrawSensitivity, number> = {
  quick: 8,
  normal: 12,
  patient: 20,
};

export const WATCH_DRAW_RULES_STORAGE_KEY = 'chess-coach-watch-draw-rules-v1';
export const MIN_MAX_GAME_LENGTH_MOVES = 50;
export const MAX_MAX_GAME_LENGTH_MOVES = 300;
export const DEFAULT_MAX_GAME_LENGTH_MOVES = 150;

export const GOING_NOWHERE_MIN_MOVE = 30;
export const GOING_NOWHERE_QUIET_PLIES = 20;
export const GOING_NOWHERE_LEVEL_CP = 25;
export const GOING_NOWHERE_RESET_CP = 50;

export interface WatchDrawRulesSettings {
  /** Stalemate is always a draw and cannot be turned off. */
  threefoldRepetition: boolean;
  fiftyMoveRule: boolean;
  insufficientMaterial: boolean;
  goingNowhereDraw: boolean;
  goingNowhereSensitivity: DrawSensitivity;
  maxGameLengthMoves: number;
}

export const DEFAULT_WATCH_DRAW_RULES: WatchDrawRulesSettings = {
  threefoldRepetition: true,
  fiftyMoveRule: true,
  insufficientMaterial: true,
  goingNowhereDraw: true,
  goingNowhereSensitivity: 'normal',
  maxGameLengthMoves: DEFAULT_MAX_GAME_LENGTH_MOVES,
};

export interface DrawCheckResult {
  isDraw: true;
  reason: WatchDrawReason;
  shortLabel: string;
  historyLabel: string;
  detailText: string;
  pgnComment: string;
}

export interface GoingNowhereStatus {
  isDraw: boolean;
  isBuilding: boolean;
  levelPlies: number;
  levelFullMoves: number;
  targetFullMoves: number;
  quietPlies: number;
  drawResult: DrawCheckResult | null;
}

export interface AnalyzedPlyEval {
  ply: number;
  /** White-perspective centipawn evaluation (null when mate). */
  whiteCp: number | null;
  /** White-perspective mate distance (positive = White mating, negative = Black mating). */
  whiteMate: number | null;
}

export function clampMaxGameLengthMoves(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_MAX_GAME_LENGTH_MOVES;
  return Math.max(
    MIN_MAX_GAME_LENGTH_MOVES,
    Math.min(MAX_MAX_GAME_LENGTH_MOVES, Math.round(val)),
  );
}

export function loadWatchDrawRules(): WatchDrawRulesSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_WATCH_DRAW_RULES };
  try {
    const raw = window.localStorage.getItem(WATCH_DRAW_RULES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATCH_DRAW_RULES };
    const parsed = JSON.parse(raw) as Partial<WatchDrawRulesSettings>;
    const sensitivity: DrawSensitivity =
      parsed.goingNowhereSensitivity === 'quick' ||
      parsed.goingNowhereSensitivity === 'patient'
        ? parsed.goingNowhereSensitivity
        : 'normal';

    return {
      threefoldRepetition:
        typeof parsed.threefoldRepetition === 'boolean'
          ? parsed.threefoldRepetition
          : DEFAULT_WATCH_DRAW_RULES.threefoldRepetition,
      fiftyMoveRule:
        typeof parsed.fiftyMoveRule === 'boolean'
          ? parsed.fiftyMoveRule
          : DEFAULT_WATCH_DRAW_RULES.fiftyMoveRule,
      insufficientMaterial:
        typeof parsed.insufficientMaterial === 'boolean'
          ? parsed.insufficientMaterial
          : DEFAULT_WATCH_DRAW_RULES.insufficientMaterial,
      goingNowhereDraw:
        typeof parsed.goingNowhereDraw === 'boolean'
          ? parsed.goingNowhereDraw
          : DEFAULT_WATCH_DRAW_RULES.goingNowhereDraw,
      goingNowhereSensitivity: sensitivity,
      maxGameLengthMoves: clampMaxGameLengthMoves(
        typeof parsed.maxGameLengthMoves === 'number'
          ? parsed.maxGameLengthMoves
          : DEFAULT_WATCH_DRAW_RULES.maxGameLengthMoves,
      ),
    };
  } catch {
    return { ...DEFAULT_WATCH_DRAW_RULES };
  }
}

export function saveWatchDrawRules(settings: WatchDrawRulesSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized: WatchDrawRulesSettings = {
      threefoldRepetition: Boolean(settings.threefoldRepetition),
      fiftyMoveRule: Boolean(settings.fiftyMoveRule),
      insufficientMaterial: Boolean(settings.insufficientMaterial),
      goingNowhereDraw: Boolean(settings.goingNowhereDraw),
      goingNowhereSensitivity:
        settings.goingNowhereSensitivity === 'quick' ||
        settings.goingNowhereSensitivity === 'patient'
          ? settings.goingNowhereSensitivity
          : 'normal',
      maxGameLengthMoves: clampMaxGameLengthMoves(settings.maxGameLengthMoves),
    };
    window.localStorage.setItem(
      WATCH_DRAW_RULES_STORAGE_KEY,
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function getDrawReasonMeta(reason: WatchDrawReason): {
  shortLabel: string;
  historyLabel: string;
  detailText: string;
  pgnComment: string;
} {
  switch (reason) {
    case 'stalemate':
      return {
        shortLabel: 'Stalemate',
        historyLabel: 'Draw: stalemate',
        detailText: 'Draw by stalemate: no legal moves available.',
        pgnComment: 'Draw by stalemate',
      };
    case 'threefold':
      return {
        shortLabel: 'Threefold repetition',
        historyLabel: 'Draw: threefold repetition',
        detailText: 'Draw by threefold repetition: the same position occurred three times.',
        pgnComment: 'Draw by threefold repetition',
      };
    case 'fifty-move':
      return {
        shortLabel: 'Fifty-move rule',
        historyLabel: 'Draw: fifty-move rule',
        detailText: 'Draw by the fifty-move rule: 50 full moves with no capture or pawn move.',
        pgnComment: 'Draw by fifty-move rule',
      };
    case 'insufficient-material':
      return {
        shortLabel: 'Insufficient material',
        historyLabel: 'Draw: insufficient material',
        detailText: 'Draw by insufficient material: neither side can force checkmate.',
        pgnComment: 'Draw by insufficient material',
      };
    case 'agreement':
      return {
        shortLabel: 'Agreement (equal position)',
        historyLabel: 'Draw: agreement',
        detailText:
          'Draw by agreement: the position was equal and neither side was making progress.',
        pgnComment:
          'Draw by agreement: the position was equal and neither side was making progress.',
      };
    case 'move-limit':
      return {
        shortLabel: 'Move limit',
        historyLabel: 'Draw: move limit',
        detailText: 'Draw: move limit reached',
        pgnComment: 'Draw: move limit reached',
      };
  }
}

function makeDrawResult(reason: WatchDrawReason): DrawCheckResult {
  const meta = getDrawReasonMeta(reason);
  return {
    isDraw: true,
    reason,
    ...meta,
  };
}

function squareColorParity(square: Square): number {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return (file + rank) % 2;
}

/**
 * Explicit check for insufficient mating material:
 * - K vs K
 * - K+B vs K
 * - K+N vs K
 * - K+B vs K+B (or multiple bishops) when all bishops sit on the same square color
 * Complements chess.js isInsufficientMaterial().
 */
export function hasInsufficientMaterial(chess: Chess): boolean {
  if (chess.isInsufficientMaterial()) return true;

  const nonKings: Array<{ type: string; color: 'w' | 'b'; square: Square }> = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      nonKings.push({ type: cell.type, color: cell.color, square: cell.square });
    }
  }

  if (nonKings.length === 0) return true; // K vs K
  if (nonKings.length === 1) {
    const piece = nonKings[0].type;
    return piece === 'b' || piece === 'n'; // K+B vs K or K+N vs K
  }

  // Only bishops remaining on the board and all on the same square color
  if (nonKings.every((p) => p.type === 'b')) {
    const firstParity = squareColorParity(nonKings[0].square);
    if (nonKings.every((p) => squareColorParity(p.square) === firstParity)) {
      return true;
    }
  }

  return false;
}

export function getHalfmoveClockFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const parsed = Number.parseInt(parts[4] ?? '0', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function getFullMoveNumberFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const parsed = Number.parseInt(parts[5] ?? '1', 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

/**
 * Checks all standard chess draw rules against the current Chess position and
 * the Watch draw settings.
 * Note: Stalemate is ALWAYS a draw and cannot be disabled.
 */
export function checkStandardDraw(
  chess: Chess,
  settings: WatchDrawRulesSettings,
): DrawCheckResult | null {
  if (chess.isCheckmate()) {
    return null;
  }

  // 1. Stalemate: always a draw
  if (chess.isStalemate()) {
    return makeDrawResult('stalemate');
  }

  // 2. Threefold repetition
  if (settings.threefoldRepetition && chess.isThreefoldRepetition()) {
    return makeDrawResult('threefold');
  }

  // 3. Fifty-move rule (100 half-moves)
  if (
    settings.fiftyMoveRule &&
    (chess.isDrawByFiftyMoves() || getHalfmoveClockFromFen(chess.fen()) >= 100)
  ) {
    return makeDrawResult('fifty-move');
  }

  // 4. Insufficient material (including same-color bishops)
  if (settings.insufficientMaterial && hasInsufficientMaterial(chess)) {
    return makeDrawResult('insufficient-material');
  }

  return null;
}

/**
 * Checks the configurable maximum game length draw rule (50-300 full moves).
 */
export function checkMaxLengthDraw(
  plyCount: number,
  settings: WatchDrawRulesSettings,
): DrawCheckResult | null {
  const limitMoves = clampMaxGameLengthMoves(settings.maxGameLengthMoves);
  if (plyCount >= limitMoves * 2) {
    return makeDrawResult('move-limit');
  }
  return null;
}

/**
 * Counts consecutive plies from the end of history with no capture and no pawn move.
 * Falls back to the FEN halfmove clock when fewer than 20 plies have been played
 * from a Custom FEN starting position.
 */
export function countQuietPlies(
  history: readonly Pick<GameMove, 'piece' | 'captured'>[],
  currentFen: string,
): number {
  let quietFromHistory = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const move = history[i];
    if (move.captured || move.piece === 'p') {
      return quietFromHistory;
    }
    quietFromHistory += 1;
  }
  // If every move since start was quiet, include the FEN halfmove clock (which
  // already accounts for any prior quiet plies in a Custom FEN).
  return Math.max(quietFromHistory, getHalfmoveClockFromFen(currentFen));
}

/**
 * Evaluates the "going nowhere" (draw by agreement) counter for Watch matches:
 * - Only counts moves whose full-strength analysis has finished (never guesses).
 * - Evaluation within [-0.25, +0.25] pawns increments the level counter.
 * - Evaluation above +0.50 or below -0.50 pawns (or any mate score) resets the counter to 0.
 * - Requires: move number >= 30, quietPlies >= 20 (no capture or pawn move in last 20 plies),
 *   and at least N consecutive full moves (2 * N analyzed plies) in the level band.
 */
export function evaluateGoingNowhereDraw(params: {
  history: readonly Pick<GameMove, 'ply' | 'moveNumber' | 'piece' | 'captured'>[];
  analyzedByPly: ReadonlyMap<number, AnalyzedPlyEval>;
  currentFen: string;
  settings: WatchDrawRulesSettings;
}): GoingNowhereStatus {
  const { history, analyzedByPly, currentFen, settings } = params;
  const targetFullMoves = DRAW_SENSITIVITY_MOVES[settings.goingNowhereSensitivity];
  const quietPlies = countQuietPlies(history, currentFen);

  if (!settings.goingNowhereDraw) {
    return {
      isDraw: false,
      isBuilding: false,
      levelPlies: 0,
      levelFullMoves: 0,
      targetFullMoves,
      quietPlies,
      drawResult: null,
    };
  }

  // Only inspect moves in ply order that have finished analysis.
  // Stop if we encounter an unanalyzed trailing move (never guess or count lagging moves).
  let levelPlies = 0;
  for (const move of history) {
    const analyzed = analyzedByPly.get(move.ply);
    if (!analyzed) {
      // Lagging analysis: never count this move and do not guess.
      continue;
    }

    if (analyzed.whiteMate !== null || analyzed.whiteCp === null) {
      levelPlies = 0;
      continue;
    }

    const absCp = Math.abs(analyzed.whiteCp);
    if (absCp > GOING_NOWHERE_RESET_CP) {
      levelPlies = 0;
      continue;
    }

    if (absCp <= GOING_NOWHERE_LEVEL_CP) {
      levelPlies += 1;
    }
    // Between 0.25 and 0.50 pawns: does not reset the counter, but does not advance it.
  }

  const levelFullMoves = Math.floor(levelPlies / 2);
  const currentMoveNumber =
    history.length > 0
      ? history[history.length - 1].moveNumber
      : getFullMoveNumberFromFen(currentFen);

  const meetsMoveFloor = currentMoveNumber >= GOING_NOWHERE_MIN_MOVE;
  const meetsQuietRule = quietPlies >= GOING_NOWHERE_QUIET_PLIES;
  const isDraw =
    meetsMoveFloor && meetsQuietRule && levelFullMoves >= targetFullMoves;

  // Counter is considered "building" once move >= 30, quiet streak is growing,
  // and at least 2 full level moves have accumulated.
  const isBuilding =
    !isDraw && meetsMoveFloor && quietPlies >= 10 && levelFullMoves >= 2;

  return {
    isDraw,
    isBuilding,
    levelPlies,
    levelFullMoves,
    targetFullMoves,
    quietPlies,
    drawResult: isDraw ? makeDrawResult('agreement') : null,
  };
}
