import { useEffect } from 'react';
import type { MoveClass } from '../analysis/types';
import {
  bindAudioUnlockGesture,
  DEFAULT_SOUND_SETTINGS,
  type SoundSettings,
} from '../utils/sounds';
import { createSettingStore } from '../utils/settingStore';
import {
  LEGACY_PUZZLE_MUTE_KEY,
  mergeLegacyPuzzleMute,
  parseSoundSettings,
  serializeSoundSettings,
} from '../utils/soundSettingsModel';

const STORAGE_KEY = 'chess-coach-sound-settings-v1';

function loadSoundSettings(): SoundSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_SOUND_SETTINGS;
  }
  try {
    const parsed = parseSoundSettings(window.localStorage.getItem(STORAGE_KEY));
    const legacy = mergeLegacyPuzzleMute(
      parsed.settings,
      window.localStorage.getItem(LEGACY_PUZZLE_MUTE_KEY),
    );
    if (parsed.migrated || legacy.changed) saveSoundSettings(legacy.settings);
    if (legacy.changed) window.localStorage.removeItem(LEGACY_PUZZLE_MUTE_KEY);
    return legacy.settings;
  } catch {
    return DEFAULT_SOUND_SETTINGS;
  }
}

function saveSoundSettings(next: SoundSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeSoundSettings(next));
  } catch {
    // Ignore storage failures
  }
}

const store = createSettingStore<SoundSettings>({
  key: STORAGE_KEY,
  load: loadSoundSettings,
  save: saveSoundSettings,
});

function updateSoundSettings(patch: Partial<Omit<SoundSettings, 'ranks'>>): void {
  store.update((current) => ({ ...current, ...patch }));
}

function toggleRankSound(rank: MoveClass): void {
  store.update((current) => ({
    ...current,
    ranks: { ...current.ranks, [rank]: !current.ranks[rank] },
  }));
}

export function useSoundSettings() {
  const soundSettings = store.use();

  useEffect(() => {
    bindAudioUnlockGesture();
  }, []);

  return {
    soundSettings,
    updateSoundSettings,
    toggleRankSound,
  };
}
