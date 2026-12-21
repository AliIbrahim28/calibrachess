import {
  BOT_RATING_MAX,
  BOT_RATING_MIN,
  clampBotRating,
  formatApproxRating,
  getNearestStrengthLevel,
} from '../engine/strength';
import { createSettingStore } from '../utils/settingStore';

/**
 * How strong the coach bot plays, as an approximate rating (~800 to ~3000+):
 * the same scale Watch mode uses. Kept between games.
 */
export const OPPONENT_RATING_STORAGE_KEY = 'chess-coach-opponent-rating-v1';
/** The 0-20 engine level this replaced; read once, then removed. */
export const LEGACY_OPPONENT_LEVEL_KEY = 'chess-coach-opponent-level-v1';
export const DEFAULT_OPPONENT_RATING = BOT_RATING_MIN;
export const OPPONENT_RATING_STEP = 50;

/**
 * Rating that plays about as well as each old level did. Levels 0-14 follow
 * Stockfish's own UCI_Elo curve; from 15 up the scale is at full strength.
 */
const RATING_FOR_LEVEL = [
  1300, 1450, 1550, 1750, 1950, 2200, 2350, 2500, 2600, 2700, 2800, 2850, 2900, 2900, 2900,
] as const;

export function ratingForLegacyLevel(level: number): number {
  const at = Math.max(0, Math.min(20, Math.round(level)));
  return RATING_FOR_LEVEL[at] ?? BOT_RATING_MAX;
}

/** The nearest old 0-20 level, still stored with games so History can filter by it. */
export function legacyLevelForRating(rating: number): number {
  const target = clampBotRating(rating);
  if (target >= BOT_RATING_MAX) return 20;
  let best = 0;
  RATING_FOR_LEVEL.forEach((value, level) => {
    if (Math.abs(value - target) < Math.abs(RATING_FOR_LEVEL[best] - target)) best = level;
  });
  return best;
}

function parseNumber(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : null;
}

export function parseOpponentRating(raw: string | null, legacyRaw: string | null = null): number {
  const rating = parseNumber(raw);
  if (rating !== null) return clampBotRating(rating);
  const level = parseNumber(legacyRaw);
  return level === null ? DEFAULT_OPPONENT_RATING : ratingForLegacyLevel(level);
}

function loadOpponentRating(): number {
  try {
    return parseOpponentRating(
      window.localStorage.getItem(OPPONENT_RATING_STORAGE_KEY),
      window.localStorage.getItem(LEGACY_OPPONENT_LEVEL_KEY),
    );
  } catch {
    return DEFAULT_OPPONENT_RATING;
  }
}

function saveOpponentRating(rating: number): void {
  try {
    window.localStorage.setItem(OPPONENT_RATING_STORAGE_KEY, String(clampBotRating(rating)));
    window.localStorage.removeItem(LEGACY_OPPONENT_LEVEL_KEY);
  } catch {
    // Storage full or blocked: the rating still applies to this game.
  }
}

/** The saved bot rating, shared by New game, the game menu and Settings. */
export const opponentRatingStore = createSettingStore<number>({
  key: OPPONENT_RATING_STORAGE_KEY,
  load: loadOpponentRating,
  save: saveOpponentRating,
});

/** "Beginner ~800" */
export function describeOpponent(rating: number): string {
  return `${getNearestStrengthLevel(rating).label} ${formatApproxRating(rating)}`;
}

/** Rating of the bot in a saved game, including games saved with an old level. */
export function savedBotRating(game: { customBotRating?: number | null; skillLevel: number }): number {
  return game.customBotRating ?? ratingForLegacyLevel(game.skillLevel);
}
