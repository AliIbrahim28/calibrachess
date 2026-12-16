import type { Color } from 'chess.js';
import type { MoveClass } from '../analysis/types';
import type { SavedGame } from '../history/storage';
import {
  isGameEligibleForPlayerStats,
  type StatsFilterOptions,
} from './computeStats';

export const PRACTICE_SOLVED_STORAGE_KEY = 'chess-coach-practice-solved-v1';
export const MAX_PRACTICE_POSITIONS = 20;

export interface SolvedPracticeEntry {
  solvedAt: string;
  foundMoveSan: string;
}

export type SolvedPracticeMap = Record<string, SolvedPracticeEntry>;

export interface PracticePosition {
  id: string;
  fenKey: string;
  fen: string;
  playerColor: Color;
  playedSan: string;
  playedClass: MoveClass;
  bestMoveSan: string;
  bestMoveUci: string;
  winPctLoss: number;
  opening: string;
  gameDateIso: string;
  solved: boolean;
  solvedAt: string | null;
}

/**
 * Normalize FEN to the first 4 fields (position + side + castling + en passant)
 * so identical board positions from different move numbers deduplicate cleanly.
 */
export function normalizeFenForPractice(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

export function loadSolvedPracticeMap(
  storageKey: string = PRACTICE_SOLVED_STORAGE_KEY,
): SolvedPracticeMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: SolvedPracticeMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof (v as SolvedPracticeEntry).solvedAt === 'string' &&
        typeof (v as SolvedPracticeEntry).foundMoveSan === 'string'
      ) {
        clean[k] = {
          solvedAt: (v as SolvedPracticeEntry).solvedAt,
          foundMoveSan: (v as SolvedPracticeEntry).foundMoveSan,
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveSolvedPracticeMap(
  map: SolvedPracticeMap,
  storageKey: string = PRACTICE_SOLVED_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function markPracticePositionSolved(
  fen: string,
  foundMoveSan: string,
  storageKey: string = PRACTICE_SOLVED_STORAGE_KEY,
  nowIso: string = new Date().toISOString(),
): SolvedPracticeMap {
  const key = normalizeFenForPractice(fen);
  const current = loadSolvedPracticeMap(storageKey);
  const next: SolvedPracticeMap = {
    ...current,
    [key]: { solvedAt: nowIso, foundMoveSan },
  };
  saveSolvedPracticeMap(next, storageKey);
  return next;
}

/**
 * Build a deduplicated queue of up to 20 worst blunder/mistake positions from
 * saved games. Unsolved positions come first (worst severity/loss first);
 * solved positions are moved to the bottom of the queue.
 */
export function buildPracticeQueue(
  savedGames: SavedGame[],
  solvedMap: SolvedPracticeMap,
  limit: number = MAX_PRACTICE_POSITIONS,
  filterOptions?: StatsFilterOptions,
): PracticePosition[] {
  const byFenKey = new Map<string, PracticePosition>();

  for (const game of savedGames) {
    // Strictly exclude Watch matches and Imported "Neither" study games
    if (!isGameEligibleForPlayerStats(game, filterOptions)) continue;
    for (const rec of game.moveRecords) {
      if (rec.color !== game.playerColor) continue;
      if (rec.class !== 'blunder' && rec.class !== 'mistake') continue;
      if (!rec.fenBefore || !rec.bestMoveSan) continue;

      const fenKey = normalizeFenForPractice(rec.fenBefore);
      const solvedEntry = solvedMap[fenKey];
      const candidate: PracticePosition = {
        id: `${game.id}-${rec.ply}`,
        fenKey,
        fen: rec.fenBefore,
        playerColor: game.playerColor,
        playedSan: rec.san,
        playedClass: rec.class,
        bestMoveSan: rec.bestMoveSan,
        bestMoveUci: rec.bestMoveUci,
        winPctLoss: rec.winPctLoss,
        opening: game.opening,
        gameDateIso: game.dateIso,
        solved: Boolean(solvedEntry),
        solvedAt: solvedEntry?.solvedAt ?? null,
      };

      const existing = byFenKey.get(fenKey);
      if (!existing || candidate.winPctLoss > existing.winPctLoss) {
        byFenKey.set(fenKey, candidate);
      }
    }
  }

  const all = Array.from(byFenKey.values());
  all.sort((a, b) => {
    // 1. Unsolved always before solved
    if (a.solved !== b.solved) {
      return a.solved ? 1 : -1;
    }
    // 2. Blunders before mistakes
    if (a.playedClass !== b.playedClass) {
      return a.playedClass === 'blunder' ? -1 : 1;
    }
    // 3. Largest win% loss first
    if (Math.abs(b.winPctLoss - a.winPctLoss) > 0.01) {
      return b.winPctLoss - a.winPctLoss;
    }
    // 4. Newer game first
    return Date.parse(b.gameDateIso) - Date.parse(a.gameDateIso);
  });

  return all.slice(0, limit);
}
