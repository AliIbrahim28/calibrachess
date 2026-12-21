import { MOVE_CLASSES, type MoveClass } from '../analysis/types';
import {
  DEFAULT_SOUND_SETTINGS,
  type RankSoundSettings,
  type SoundSettings,
} from './sounds';

/**
 * Saved sound settings, version 2 (Batch 3 P5).
 *
 * v1 had no version field, no volume and no mute (mute lived in memory only).
 * v2 adds `volume` (0..1, default 0.6) and a saved `muted` flag. Rank chimes
 * now play only for coach moments (brilliant, mistake, blunder), so moving
 * from v1 turns the best/good/inaccuracy chimes off. Everything else a v1
 * save chose is kept.
 */
export const SOUND_SETTINGS_VERSION = 2;

/** Ratings added later follow the closest one the player already chose for. */
const FOLLOWS: Partial<Record<MoveClass, MoveClass>> = { brilliant: 'great', excellent: 'best' };

/** Chimes that v2 keeps quiet unless the player turns them back on. */
const QUIET_IN_V2: MoveClass[] = ['best', 'excellent', 'good', 'inaccuracy'];

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SOUND_SETTINGS.volume;
  }
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export interface ParsedSoundSettings {
  settings: SoundSettings;
  /** True when the stored value should be written back (old or broken). */
  migrated: boolean;
}

export function parseSoundSettings(raw: string | null): ParsedSoundSettings {
  if (raw === null) {
    return { settings: DEFAULT_SOUND_SETTINGS, migrated: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { settings: DEFAULT_SOUND_SETTINGS, migrated: true };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { settings: DEFAULT_SOUND_SETTINGS, migrated: true };
  }

  const record = parsed as Record<string, unknown>;
  const isV2 = record.version === SOUND_SETTINGS_VERSION;
  const rawRanks =
    record.ranks && typeof record.ranks === 'object' && !Array.isArray(record.ranks)
      ? (record.ranks as Record<string, unknown>)
      : {};

  const ranks = {} as RankSoundSettings;
  for (const key of MOVE_CLASSES) {
    const quietNow = !isV2 && QUIET_IN_V2.includes(key);
    ranks[key] = quietNow
      ? false
      : bool(rawRanks[key] ?? rawRanks[FOLLOWS[key] ?? key], DEFAULT_SOUND_SETTINGS.ranks[key]);
  }

  const settings: SoundSettings = {
    moveAndCapture: bool(record.moveAndCapture, DEFAULT_SOUND_SETTINGS.moveAndCapture),
    check: bool(record.check, DEFAULT_SOUND_SETTINGS.check),
    gameOver: bool(record.gameOver, DEFAULT_SOUND_SETTINGS.gameOver),
    moveRanks: bool(record.moveRanks, DEFAULT_SOUND_SETTINGS.moveRanks),
    ranks,
    volume: clampVolume(record.volume),
    muted: bool(record.muted, DEFAULT_SOUND_SETTINGS.muted),
  };

  return { settings, migrated: !isV2 };
}

export function serializeSoundSettings(settings: SoundSettings): string {
  return JSON.stringify({ version: SOUND_SETTINGS_VERSION, ...settings });
}

/** Puzzles kept its own mute switch under this key until Batch 3 P8. */
export const LEGACY_PUZZLE_MUTE_KEY = 'chess-coach-sound-muted-v1';

/**
 * Folds the old Puzzles-only mute into the one saved mute. A stored "true"
 * mutes; anything else leaves the saved mute as it is. `changed` says the
 * legacy key was there and should be written back and removed, which also
 * makes the move run once.
 */
export function mergeLegacyPuzzleMute(
  settings: SoundSettings,
  legacyRaw: string | null,
): { settings: SoundSettings; changed: boolean } {
  if (legacyRaw === null) return { settings, changed: false };
  if (legacyRaw === 'true' && !settings.muted) {
    return { settings: { ...settings, muted: true }, changed: true };
  }
  return { settings, changed: true };
}
