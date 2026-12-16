/**
 * The coach bot's level (Stockfish skill 0-20), kept between games so the
 * Settings screen and the game menu change the same thing (Batch 3 P6).
 * New key, so there is nothing to migrate: missing or bad values give 20,
 * the level every game used to start at.
 */
export const OPPONENT_LEVEL_STORAGE_KEY = 'chess-coach-opponent-level-v1';
export const DEFAULT_OPPONENT_LEVEL = 20;

export function parseOpponentLevel(raw: string | null): number {
  if (raw === null) return DEFAULT_OPPONENT_LEVEL;
  const value = Number(raw.trim());
  if (raw.trim() === '' || !Number.isFinite(value)) return DEFAULT_OPPONENT_LEVEL;
  return Math.max(0, Math.min(20, Math.round(value)));
}

export function loadOpponentLevel(): number {
  try {
    return parseOpponentLevel(window.localStorage.getItem(OPPONENT_LEVEL_STORAGE_KEY));
  } catch {
    return DEFAULT_OPPONENT_LEVEL;
  }
}

export function saveOpponentLevel(level: number): void {
  try {
    window.localStorage.setItem(
      OPPONENT_LEVEL_STORAGE_KEY,
      String(parseOpponentLevel(String(level))),
    );
  } catch {
    // Storage full or blocked: the level still applies to this game.
  }
}
