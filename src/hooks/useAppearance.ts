import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { syncPieceSettings } from '../pieces/pieceSet';
import {
  parseAppearance,
  serializeAppearance,
  type AppearanceSettings,
} from './appearanceModel';

export type {
  AppearanceSettings,
  BoardTheme,
  PieceSet,
  UiTheme,
} from './appearanceModel';

const STORAGE_KEY = 'chess-coach-appearance-v1';

function save(settings: AppearanceSettings) {
  try {
    window.localStorage.setItem(STORAGE_KEY, serializeAppearance(settings));
  } catch {
    // Ignore storage errors
  }
}

function loadAppearance(): AppearanceSettings {
  if (typeof window === 'undefined') {
    return parseAppearance(null).settings;
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  const { settings, migrated } = parseAppearance(raw);
  if (migrated) save(settings);
  return settings;
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    const loaded = loadAppearance();
    // Seed the piece store before any board renders, so a saved set never flashes the default one.
    syncPieceSettings(loaded, () => {});
    return loaded;
  });

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = appearance.theme;
    root.dataset.boardTheme = appearance.boardTheme;
    root.dataset.pieceSet = appearance.pieceSet;
    delete root.dataset.pieceFaces;
  }, [appearance.boardTheme, appearance.pieceSet, appearance.theme]);

  const updateAppearance = useCallback((patch: Partial<AppearanceSettings>) => {
    setAppearance((prev) => {
      const next = { ...prev, ...patch };
      save(next);
      return next;
    });
  }, []);

  // Keep the piece store (used by every board, dialog and palette) in step.
  useLayoutEffect(() => {
    syncPieceSettings({ pieceSet: appearance.pieceSet }, updateAppearance);
  }, [appearance.pieceSet, updateAppearance]);

  const toggleTheme = useCallback(() => {
    setAppearance((prev) => {
      const next: AppearanceSettings = {
        ...prev,
        theme: prev.theme === 'dark' ? 'light' : 'dark',
      };
      save(next);
      return next;
    });
  }, []);

  return {
    theme: appearance.theme,
    boardTheme: appearance.boardTheme,
    pieceSet: appearance.pieceSet,
    updateAppearance,
    toggleTheme,
  };
}
