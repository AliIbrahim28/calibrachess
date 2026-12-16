import { useCallback, useEffect, useState } from 'react';
import type { MoveClass } from '../analysis/types';
import {
  bindAudioUnlockGesture,
  DEFAULT_SOUND_SETTINGS,
  type RankSoundSettings,
  type SoundSettings,
} from '../utils/sounds';

const STORAGE_KEY = 'chess-coach-sound-settings-v1';

function loadSoundSettings(): SoundSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_SOUND_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SOUND_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SoundSettings>;
    const parsedRanks = (parsed.ranks ?? {}) as Partial<RankSoundSettings>;

    return {
      moveAndCapture:
        typeof parsed.moveAndCapture === 'boolean'
          ? parsed.moveAndCapture
          : DEFAULT_SOUND_SETTINGS.moveAndCapture,
      check:
        typeof parsed.check === 'boolean'
          ? parsed.check
          : DEFAULT_SOUND_SETTINGS.check,
      gameOver:
        typeof parsed.gameOver === 'boolean'
          ? parsed.gameOver
          : DEFAULT_SOUND_SETTINGS.gameOver,
      moveRanks:
        typeof parsed.moveRanks === 'boolean'
          ? parsed.moveRanks
          : DEFAULT_SOUND_SETTINGS.moveRanks,
      ranks: {
        great:
          typeof parsedRanks.great === 'boolean'
            ? parsedRanks.great
            : DEFAULT_SOUND_SETTINGS.ranks.great,
        best:
          typeof parsedRanks.best === 'boolean'
            ? parsedRanks.best
            : DEFAULT_SOUND_SETTINGS.ranks.best,
        good:
          typeof parsedRanks.good === 'boolean'
            ? parsedRanks.good
            : DEFAULT_SOUND_SETTINGS.ranks.good,
        inaccuracy:
          typeof parsedRanks.inaccuracy === 'boolean'
            ? parsedRanks.inaccuracy
            : DEFAULT_SOUND_SETTINGS.ranks.inaccuracy,
        mistake:
          typeof parsedRanks.mistake === 'boolean'
            ? parsedRanks.mistake
            : DEFAULT_SOUND_SETTINGS.ranks.mistake,
        blunder:
          typeof parsedRanks.blunder === 'boolean'
            ? parsedRanks.blunder
            : DEFAULT_SOUND_SETTINGS.ranks.blunder,
      },
    };
  } catch {
    return DEFAULT_SOUND_SETTINGS;
  }
}

function saveSoundSettings(next: SoundSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
