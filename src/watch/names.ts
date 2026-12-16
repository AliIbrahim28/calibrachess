import type { Color } from 'chess.js';
import { formatApproxRating } from '../engine/strength';

export const MAX_BOT_NAME_LENGTH = 12;
export const DEFAULT_WHITE_BOT_NAME = 'White';
export const DEFAULT_BLACK_BOT_NAME = 'Black';

export type SayNamesMode = 'name' | 'color' | 'never';

export const SUGGESTED_BOT_NAMES: readonly string[] = [
  'Ada',
  'Bruno',
  'Cleo',
  'Dev',
  'Esme',
  'Finn',
  'Gus',
  'Hana',
  'Iris',
  'Juno',
  'Kira',
  'Leo',
  'Maya',
  'Niko',
  'Omar',
  'Pia',
];

const ALLOWED_CHARS_RE = /[^a-zA-Z0-9 -]/g;

/**
 * Filters live user input in the Watch setup Name field:
 * letters, digits, spaces, and hyphens only, max 12 characters.
 */
export function filterBotNameInput(raw: string): string {
  return raw.replace(ALLOWED_CHARS_RE, '').slice(0, MAX_BOT_NAME_LENGTH);
}

/**
 * Normalizes a custom bot name for storage and display:
 * strips disallowed characters, collapses extra spaces, trims,
 * caps at 12 characters, and falls back to "White" or "Black" if empty.
 */
export function normalizeBotName(raw: string | undefined | null, side: Color): string {
  const fallback = side === 'w' ? DEFAULT_WHITE_BOT_NAME : DEFAULT_BLACK_BOT_NAME;
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(ALLOWED_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_BOT_NAME_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Picks two distinct short friendly names for White and Black bots.
 */
export function suggestBotNamePair(
  currentWhite?: string,
  currentBlack?: string,
  rng: () => number = Math.random,
): { whiteName: string; blackName: string } {
  const pool = [...SUGGESTED_BOT_NAMES];
  const pickIndex = (len: number) =>
    Math.floor(Math.max(0, Math.min(0.999999, rng())) * len);

  // Prefer not repeating the exact same pair
  const firstPool =
    currentWhite && pool.length > 2
      ? pool.filter((n) => n.toLowerCase() !== currentWhite.trim().toLowerCase())
      : pool;
  const whiteName = firstPool[pickIndex(firstPool.length)] ?? SUGGESTED_BOT_NAMES[0];

  const secondPool = pool.filter(
    (n) =>
      n !== whiteName &&
      (!currentBlack ||
        pool.length <= 2 ||
        n.toLowerCase() !== currentBlack.trim().toLowerCase()),
  );
  const fallbackSecondPool = pool.filter((n) => n !== whiteName);
  const chosenPool = secondPool.length > 0 ? secondPool : fallbackSecondPool;
  const blackName = chosenPool[pickIndex(chosenPool.length)] ?? SUGGESTED_BOT_NAMES[1];

  return { whiteName, blackName };
}

/**
 * Display label with approximate rating for UI strips, scoreboard, report cards,
 * History rows, and PGN headers (e.g. "Ada ~2000", "White ~1600").
 */
export function formatBotDisplayLabel(name: string, rating: number): string {
  return `${name} ${formatApproxRating(rating)}`;
}

/**
 * Resolves the name token to use inside commentary/bubbles/voice according to
 * the "Say names in commentary" setting. Never includes "Stockfish" or ratings.
 */
export function resolveCommentaryActorName(params: {
  side: Color;
  customName: string;
  mode: SayNamesMode;
}): string | null {
  const { side, customName, mode } = params;
  if (mode === 'never') return null;
  if (mode === 'color') return side === 'w' ? 'White' : 'Black';
  return normalizeBotName(customName, side);
}

/**
 * Decides whether a move's commentary should mention the mover's name.
 * - Never mentions a name when mode === 'never'.
 * - Omits the name if the previous commentary was about the same bot.
 * - Includes the name when it matters: side changed, error move, or punish.
 */
export function shouldMentionMoverName(params: {
  side: Color;
  mode: SayNamesMode;
  previousCommentedSide: Color | null;
  isError: boolean;
  hasPunish: boolean;
}): boolean {
  const { side, mode, previousCommentedSide, isError, hasPunish } = params;
  if (mode === 'never') return false;
  if (previousCommentedSide === side) return false;
  if (isError || hasPunish) return true;
  if (previousCommentedSide !== null && previousCommentedSide !== side) {
    return true;
  }
  return false;
}
