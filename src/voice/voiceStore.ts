import { useEffect, useSyncExternalStore } from 'react';
import { sharedSpeaker } from './speech';

export type VoiceChannel = 'play' | 'watch' | 'review' | 'puzzle';

export const PLAY_VOICE_STORAGE_KEY = 'chess-coach-play-voice-enabled-v1';
export const WATCH_VOICE_STORAGE_KEY = 'chess-coach-watch-voice-enabled-v1';
export const REVIEW_VOICE_STORAGE_KEY = 'chess-coach-review-voice-enabled-v1';
export const PUZZLE_VOICE_STORAGE_KEY = 'chess-coach-puzzle-voice-enabled-v1';

/** Legacy single-flag storage keys that may exist from earlier versions. */
export const LEGACY_VOICE_ENABLED_KEY = 'chess-coach-voice-enabled';
export const LEGACY_VOICE_MUTED_KEY = 'chess-coach-voice-muted';
const LEGACY_COACH_SETTINGS_KEY = 'chess-coach-settings-v1';
const LEGACY_WATCH_COMMENTARY_KEY = 'chess-coach-watch-commentary-v1';

export interface VoiceChannelsSnapshot {
  playVoiceEnabled: boolean;
  watchVoiceEnabled: boolean;
  reviewVoiceEnabled: boolean;
  puzzleVoiceEnabled: boolean;
}

/**
 * Resolves the voice channel for live Play / Watch screens.
 * Reviews ALWAYS use `'review'` and Puzzles ALWAYS use `'puzzle'`.
 */
export function getVoiceChannel(
  mode: 'play' | 'watch' | 'coach' | 'review' | 'imported' | 'puzzle',
  importSideChoice?: 'w' | 'b' | 'neither',
): VoiceChannel {
  if (mode === 'puzzle') return 'puzzle';
  if (mode === 'review' || mode === 'imported') return 'review';
  if (mode === 'watch') return 'watch';
  if (importSideChoice === 'neither') return 'watch';
  return 'play';
}

export function getReviewVoiceChannel(): 'review' {
  return 'review';
}

export function getPuzzleVoiceChannel(): 'puzzle' {
  return 'puzzle';
}

function readBoolKey(key: string): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'boolean' ? parsed : null;
  } catch {
    return null;
  }
}

function writeBoolKey(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Boolean(value)));
  } catch {
    // Ignore quota or private-mode storage errors
  }
}

function removeKeySafe(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function storageKeyForChannel(channel: VoiceChannel): string {
  if (channel === 'watch') return WATCH_VOICE_STORAGE_KEY;
  if (channel === 'review') return REVIEW_VOICE_STORAGE_KEY;
  if (channel === 'puzzle') return PUZZLE_VOICE_STORAGE_KEY;
  return PLAY_VOICE_STORAGE_KEY;
}

/**
 * One-time migration from legacy single voice mute key(s) into `playVoiceEnabled`
 * and `watchVoiceEnabled`, then removes the old keys.
 *
 * IMPORTANT: Never copy any legacy mute value into `reviewVoiceEnabled` or
 * `puzzleVoiceEnabled` — users always start with Review and Puzzles voice ON.
 */
export function migrateLegacyVoiceStorage(): VoiceChannelsSnapshot {
  let playVal = readBoolKey(PLAY_VOICE_STORAGE_KEY);
  let watchVal = readBoolKey(WATCH_VOICE_STORAGE_KEY);
  const reviewVal = readBoolKey(REVIEW_VOICE_STORAGE_KEY);
  const puzzleVal = readBoolKey(PUZZLE_VOICE_STORAGE_KEY);

  // 1. Check standalone legacy single mute/enabled keys first
  const legacySingleEnabled = readBoolKey(LEGACY_VOICE_ENABLED_KEY);
  const legacySingleMuted = readBoolKey(LEGACY_VOICE_MUTED_KEY);
  const legacyStandaloneVal =
    legacySingleEnabled !== null
      ? legacySingleEnabled
      : legacySingleMuted !== null
        ? !legacySingleMuted
        : null;

  if (legacyStandaloneVal !== null) {
    if (playVal === null) {
      playVal = legacyStandaloneVal;
      writeBoolKey(PLAY_VOICE_STORAGE_KEY, playVal);
    }
    if (watchVal === null) {
      watchVal = legacyStandaloneVal;
      writeBoolKey(WATCH_VOICE_STORAGE_KEY, watchVal);
    }
    removeKeySafe(LEGACY_VOICE_ENABLED_KEY);
    removeKeySafe(LEGACY_VOICE_MUTED_KEY);
  }

  // 2. Check legacy `voiceEnabled` inside `chess-coach-settings-v1` and
  //    `voiceMuted` inside `chess-coach-watch-commentary-v1`
  if (typeof window !== 'undefined' && (playVal === null || watchVal === null)) {
    try {
      const rawCoach = window.localStorage.getItem(LEGACY_COACH_SETTINGS_KEY);
      if (rawCoach) {
        const parsed = JSON.parse(rawCoach) as Record<string, unknown>;
        if (typeof parsed.voiceEnabled === 'boolean') {
          const legacyEnabled = parsed.voiceEnabled;
          if (playVal === null) {
            playVal = legacyEnabled;
            writeBoolKey(PLAY_VOICE_STORAGE_KEY, playVal);
          }
          if (watchVal === null) {
            let legacyWatchEnabled = legacyEnabled;
            try {
              const rawWatch = window.localStorage.getItem(
                LEGACY_WATCH_COMMENTARY_KEY,
              );
              if (rawWatch) {
                const wp = JSON.parse(rawWatch) as Record<string, unknown>;
                if (typeof wp.voiceMuted === 'boolean') {
                  legacyWatchEnabled = !wp.voiceMuted;
                }
              }
            } catch {
              // Ignore
            }
            watchVal = legacyWatchEnabled;
            writeBoolKey(WATCH_VOICE_STORAGE_KEY, watchVal);
          }
          delete parsed.voiceEnabled;
          window.localStorage.setItem(
            LEGACY_COACH_SETTINGS_KEY,
            JSON.stringify(parsed),
          );
        }
      }
    } catch {
      // Ignore storage errors
    }

    try {
      const rawWatch = window.localStorage.getItem(LEGACY_WATCH_COMMENTARY_KEY);
      if (rawWatch) {
        const wp = JSON.parse(rawWatch) as Record<string, unknown>;
        if (typeof wp.voiceMuted === 'boolean') {
          if (watchVal === null) {
            watchVal = !wp.voiceMuted;
            writeBoolKey(WATCH_VOICE_STORAGE_KEY, watchVal);
          }
          delete wp.voiceMuted;
          window.localStorage.setItem(
            LEGACY_WATCH_COMMENTARY_KEY,
            JSON.stringify(wp),
          );
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  return {
    playVoiceEnabled: playVal ?? true,
    watchVoiceEnabled: watchVal ?? true,
    reviewVoiceEnabled: reviewVal ?? true,
    puzzleVoiceEnabled: puzzleVal ?? true,
  };
}

type Listener = () => void;

let initialized = false;
let snapshot: VoiceChannelsSnapshot = {
  playVoiceEnabled: true,
  watchVoiceEnabled: true,
  reviewVoiceEnabled: true,
  puzzleVoiceEnabled: true,
};
const listeners = new Set<Listener>();

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  snapshot = migrateLegacyVoiceStorage();
}

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getVoiceChannelsSnapshot(): VoiceChannelsSnapshot {
  ensureInitialized();
  return snapshot;
}

/**
 * Returns whether the given voice channel is enabled.
 * Any missing or unknown channel defaults to ON (true), never muted.
 */
export function getVoiceChannelEnabled(
  channel: VoiceChannel | string | undefined,
): boolean {
  ensureInitialized();
  if (channel === 'watch') return snapshot.watchVoiceEnabled;
  if (channel === 'review') return snapshot.reviewVoiceEnabled;
  if (channel === 'puzzle') return snapshot.puzzleVoiceEnabled;
  if (channel === 'play') return snapshot.playVoiceEnabled;
  return true;
}

export function setVoiceChannelEnabled(
  channel: VoiceChannel,
  enabled: boolean,
): void {
  ensureInitialized();
  const nextBool = Boolean(enabled);
  const current = getVoiceChannelEnabled(channel);

  if (!nextBool) {
    // Stop ONLY speech that belongs to this channel.
    sharedSpeaker.stop(channel);
  }

  const key = storageKeyForChannel(channel);
  if (current === nextBool) {
    writeBoolKey(key, nextBool);
    return;
  }

  if (channel === 'watch') {
    snapshot = { ...snapshot, watchVoiceEnabled: nextBool };
  } else if (channel === 'review') {
    snapshot = { ...snapshot, reviewVoiceEnabled: nextBool };
  } else if (channel === 'puzzle') {
    snapshot = { ...snapshot, puzzleVoiceEnabled: nextBool };
  } else {
    snapshot = { ...snapshot, playVoiceEnabled: nextBool };
  }

  writeBoolKey(key, nextBool);
  emitChange();
}

export function toggleVoiceChannel(channel: VoiceChannel): boolean {
  const next = !getVoiceChannelEnabled(channel);
  setVoiceChannelEnabled(channel, next);
  return next;
}

export function subscribeVoiceChannels(listener: Listener): () => void {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook backed by useSyncExternalStore — single source of truth for all
 * four independent voice channels (play, watch, review, puzzle).
 */
export function useVoiceChannels() {
  const state = useSyncExternalStore(
    subscribeVoiceChannels,
    getVoiceChannelsSnapshot,
    getVoiceChannelsSnapshot,
  );

  return {
    playVoiceEnabled: state.playVoiceEnabled,
    watchVoiceEnabled: state.watchVoiceEnabled,
    reviewVoiceEnabled: state.reviewVoiceEnabled,
    puzzleVoiceEnabled: state.puzzleVoiceEnabled,
    setPlayVoiceEnabled: (enabled: boolean) =>
      setVoiceChannelEnabled('play', enabled),
    setWatchVoiceEnabled: (enabled: boolean) =>
      setVoiceChannelEnabled('watch', enabled),
    setReviewVoiceEnabled: (enabled: boolean) =>
      setVoiceChannelEnabled('review', enabled),
    setPuzzleVoiceEnabled: (enabled: boolean) =>
      setVoiceChannelEnabled('puzzle', enabled),
    togglePlayVoice: () => toggleVoiceChannel('play'),
    toggleWatchVoice: () => toggleVoiceChannel('watch'),
    toggleReviewVoice: () => toggleVoiceChannel('review'),
    togglePuzzleVoice: () => toggleVoiceChannel('puzzle'),
  };
}

/**
 * Reloads state from localStorage (used in tests after seeding storage).
 */
export function resetVoiceStoreForTests(): void {
  initialized = false;
  snapshot = {
    playVoiceEnabled: true,
    watchVoiceEnabled: true,
    reviewVoiceEnabled: true,
    puzzleVoiceEnabled: true,
  };
  ensureInitialized();
  emitChange();
}

// A screen kept mounted behind another (Play behind Home) must stay quiet:
// its channel is put in the background, which silences and stops it without
// touching the user's own voice setting.
const backgroundChannels = new Set<VoiceChannel>();

export function setVoiceChannelInBackground(
  channel: VoiceChannel,
  inBackground: boolean,
): void {
  if (inBackground) {
    backgroundChannels.add(channel);
    sharedSpeaker.stop(channel);
  } else {
    backgroundChannels.delete(channel);
  }
}

/** Keeps a channel in the background while its screen is not in front. */
export function useBackgroundVoice(channel: VoiceChannel, inBackground: boolean): void {
  useEffect(() => {
    setVoiceChannelInBackground(channel, inBackground);
    return () => setVoiceChannelInBackground(channel, false);
  }, [channel, inBackground]);
}

export function isVoiceChannelAudible(channel: VoiceChannel): boolean {
  return getVoiceChannelEnabled(channel) && !backgroundChannels.has(channel);
}

// Wire the shared Speaker to check per-channel mute state directly from this store.
sharedSpeaker.setChannelEnabledChecker(isVoiceChannelAudible);
