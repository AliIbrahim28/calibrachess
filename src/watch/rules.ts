import type { Chess, Color } from 'chess.js';
import type { GameStatus } from '../game/types';
import { getDrawReasonMeta, type WatchDrawReason } from './drawRules';

export const MAX_MATCH_FULL_MOVES = 150;
export const MAX_MATCH_PLIES = MAX_MATCH_FULL_MOVES * 2;
export const AUTO_STOP_PAWNS_THRESHOLD = 10;
export const AUTO_STOP_CP_THRESHOLD = AUTO_STOP_PAWNS_THRESHOLD * 100;
export const AUTO_STOP_CONSECUTIVE_MOVES = 8;

export interface WhitePerspectiveEval {
  cp: number | null;
  mate: number | null;
}

export interface AutoStopEvaluation {
  decided: boolean;
  winner: Color | null;
  streak: number;
}

/**
 * Returns true once the match has reached the 150-full-move (300-ply) safety cap.
 */
export function isMaxLengthDraw(plyCount: number): boolean {
  return plyCount >= MAX_MATCH_PLIES;
}

/**
 * Returns which side is decisively ahead (> +10 pawns, or forced mate),
 * or null if neither side exceeds the threshold.
 */
export function getDecisiveLeader(evalWhite: WhitePerspectiveEval): Color | null {
  if (evalWhite.mate !== null) {
    if (evalWhite.mate > 0) return 'w';
    if (evalWhite.mate < 0) return 'b';
    return null;
  }
  const cp = evalWhite.cp ?? 0;
  if (cp >= AUTO_STOP_CP_THRESHOLD) return 'w';
  if (cp <= -AUTO_STOP_CP_THRESHOLD) return 'b';
  return null;
}

/**
 * Checks whether one side has stayed at or above +10 pawns (or forced mate)
 * for `AUTO_STOP_CONSECUTIVE_MOVES` (8) consecutive evaluated moves.
 */
export function evaluateDecidedStreak(
  evalsInPlyOrder: readonly WhitePerspectiveEval[],
): AutoStopEvaluation {
  let leader: Color | null = null;
  let streak = 0;

  for (const entry of evalsInPlyOrder) {
    const current = getDecisiveLeader(entry);
    if (current === null) {
      leader = null;
      streak = 0;
      continue;
    }

    if (current === leader) {
      streak += 1;
    } else {
      leader = current;
      streak = 1;
    }

    if (streak >= AUTO_STOP_CONSECUTIVE_MOVES) {
      return {
        decided: true,
        winner: leader,
        streak,
      };
    }
  }

  return {
    decided: false,
    winner: leader,
    streak,
  };
}

export type WatchCustomTermination =
  | { kind: 'draw'; reason: WatchDrawReason }
  | { kind: 'max-length' }
  | { kind: 'auto-stop'; winner: Color }
  | { kind: 'stopped' };

function drawReasonToOutcome(reason: WatchDrawReason): GameStatus['outcome'] {
  if (reason === 'stalemate') return 'stalemate';
  if (reason === 'threefold') return 'draw_threefold';
  if (reason === 'fifty-move') return 'draw_fifty_move';
  if (reason === 'insufficient-material') return 'draw_insufficient';
  return 'draw';
}

/**
 * Computes user-facing GameStatus for a Watch match, covering standard chess
 * termination rules plus configurable draw rules, auto-stop when decided, and user Stop.
 */
export function getWatchGameStatus(
  chess: Chess,
  termination: WatchCustomTermination | null,
  whiteName: string,
  blackName: string,
): GameStatus {
  if (termination) {
    if (termination.kind === 'draw') {
      const meta = getDrawReasonMeta(termination.reason);
      return {
        isGameOver: true,
        isCheck: false,
        outcome: drawReasonToOutcome(termination.reason),
        winner: null,
        message: meta.detailText,
      };
    }
    if (termination.kind === 'max-length') {
      return {
        isGameOver: true,
        isCheck: false,
        outcome: 'draw',
        winner: null,
        message: 'Draw: move limit reached',
      };
    }
    if (termination.kind === 'auto-stop') {
      const winnerLabel =
        termination.winner === 'w'
          ? `White (${whiteName})`
          : `Black (${blackName})`;
      return {
        isGameOver: true,
        isCheck: false,
        outcome: 'resigned',
        winner: termination.winner,
        message: `Match decided: ${winnerLabel} ahead by +10+`,
      };
    }
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw',
      winner: null,
      message: 'Match stopped',
    };
  }

  const turn = chess.turn();
  const isCheck = chess.isCheck();

  if (chess.isCheckmate()) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    const winnerLabel = winner === 'w' ? 'White' : 'Black';
    return {
      isGameOver: true,
      isCheck: true,
      outcome: 'checkmate',
      winner,
      message: `Checkmate. ${winnerLabel} wins`,
    };
  }

  if (chess.isStalemate()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'stalemate',
      winner: null,
      message: 'Draw by stalemate',
    };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_insufficient',
      winner: null,
      message: 'Draw by insufficient material',
    };
  }

  if (chess.isThreefoldRepetition()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_threefold',
      winner: null,
      message: 'Draw by threefold repetition',
    };
  }

  if (chess.isDrawByFiftyMoves()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_fifty_move',
      winner: null,
      message: 'Draw by the 50-move rule',
    };
  }

  if (chess.isDraw()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw',
      winner: null,
      message: 'Draw',
    };
  }

  const sideLabel = turn === 'w' ? 'White' : 'Black';
  return {
    isGameOver: false,
    isCheck,
    outcome: 'playing',
    winner: null,
    message: isCheck ? `${sideLabel} to move · Check` : `${sideLabel} to move`,
  };
}
