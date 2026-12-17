import { useCallback, useEffect, useState } from 'react';
import type { MoveClass } from '../analysis/types';
import {
  bindAudioUnlockGesture,
  DEFAULT_SOUND_SETTINGS,
  type SoundSettings,
} from '../utils/sounds';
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

export function useSoundSettings() {
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(() =>
    loadSoundSettings(),
  );

  useEffect(() => {
    bindAudioUnlockGesture();
  }, []);

  const updateSoundSettings = useCallback(
    (patch: Partial<Omit<SoundSettings, 'ranks'>>) => {
      setSoundSettings((prev) => {
        const next: SoundSettings = { ...prev, ...patch };
        saveSoundSettings(next);
        return next;
      });
    },
    [],
  );

  const toggleRankSound = useCallback((rank: MoveClass) => {
    setSoundSettings((prev) => {
      const next: SoundSettings = {
        ...prev,
        ranks: {
          ...prev.ranks,
          [rank]: !prev.ranks[rank],
        },
      };
      saveSoundSettings(next);
      return next;
    });
  }, []);

  return {
    soundSettings,
    updateSoundSettings,
    toggleRankSound,
  };
}
