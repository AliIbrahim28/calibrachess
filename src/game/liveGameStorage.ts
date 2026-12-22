import { Chess, type Color } from 'chess.js';
import { readStoredRecords, type MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { clampBotRating } from '../engine/strength';

/** The game being played, saved after every move so a refresh can't lose it. */
export const LIVE_GAME_STORAGE_KEY = 'chess-coach-live-game-v1';

export interface StoredLiveGame {
  version: 1;
  id: string;
  startedAt: string;
  startFen: string;
  /** Moves in UCI ("e2e4", "e7e8q"). */
  moves: string[];
  playerColor: Color;
  botRating: number;
  allowTakeBacks: boolean;
  takeBacks: number;
  records: ClassifiedMoveRecord[];
}

/** Replays the stored moves, or null when they don't make a game still in progress. */
export function replayLiveGame(game: StoredLiveGame): Chess | null {
  try {
    const chess = new Chess(game.startFen);
    for (const uci of game.moves) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
    return chess.isGameOver() ? null : chess;
  } catch {
    return null;
  }
}

/** The stored moves up to the first one that can't be played. */
function playableMoves(startFen: string, moves: unknown[]): string[] {
  const chess = new Chess(startFen);
  const played: string[] = [];
  try {
    for (const uci of moves as string[]) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      played.push(uci);
    }
  } catch {
    // Everything before it is still a game worth keeping.
  }
  return played;
}

export function parseLiveGame(raw: string | null): StoredLiveGame | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<StoredLiveGame> | null;
    if (
      !data ||
      data.version !== 1 ||
      typeof data.id !== 'string' ||
      typeof data.startFen !== 'string' ||
      !Array.isArray(data.moves)
    ) {
      return null;
    }
    const moves = playableMoves(data.startFen, data.moves);
    if (moves.length === 0) return null;
    const game: StoredLiveGame = {
      version: 1,
      id: data.id,
      startedAt:
        typeof data.startedAt === 'string' ? data.startedAt : new Date().toISOString(),
      startFen: data.startFen,
      moves,
      playerColor: data.playerColor === 'b' ? 'b' : 'w',
      botRating: clampBotRating(Number(data.botRating)),
      allowTakeBacks: data.allowTakeBacks !== false,
      takeBacks: typeof data.takeBacks === 'number' ? data.takeBacks : 0,
      records: readStoredRecords(data.records).filter((record) => record.ply <= moves.length),
    };
    return replayLiveGame(game) ? game : null;
  } catch {
    return null;
  }
}

export function loadLiveGame(): StoredLiveGame | null {
  try {
    return parseLiveGame(window.localStorage.getItem(LIVE_GAME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLiveGame(game: StoredLiveGame | null): void {
  try {
    if (game) window.localStorage.setItem(LIVE_GAME_STORAGE_KEY, JSON.stringify(game));
    else window.localStorage.removeItem(LIVE_GAME_STORAGE_KEY);
  } catch {
    // Storage full or blocked: the game goes on, it just can't survive a refresh.
  }
}
