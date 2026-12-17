import { useCallback, useLayoutEffect, useState } from 'react';
import { designFromSearch, designInfo, type DesignId } from '../design/designs';
import { syncDesignSettings } from '../design/designStore';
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

/** What picking a design switches to: its own mode, first board and pieces. */
export function designDefaults(
  prev: AppearanceSettings,
  design: DesignId,
): AppearanceSettings {
  const info = designInfo(design);
  return {
    ...prev,
    design,
    theme: info.firstMode,
    boardTheme: 'wood',
    pieceSet: info.pieceSet,
  };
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
  // ?design=<id> previews a design for this visit; nothing is saved until
  // the person changes something.
  const preview = designFromSearch(window.location?.search ?? '');
  if (preview && preview !== settings.design) {
    return designDefaults(settings, preview);
  }
  return settings;
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    const loaded = loadAppearance();
    // Seed the piece store before any board renders, so a saved set never flashes the default one.
    syncPieceSettings(loaded, () => {});
    syncDesignSettings(loaded.design, () => {});
    return loaded;
  });

  // Before paint, so a light-first design never flashes the dark palette.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = appearance.theme;
    root.dataset.boardTheme = appearance.boardTheme;
    root.dataset.pieceSet = appearance.pieceSet;
    root.dataset.design = appearance.design;
    delete root.dataset.pieceFaces;
  }, [appearance.boardTheme, appearance.design, appearance.pieceSet, appearance.theme]);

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

  const chooseDesign = useCallback((design: DesignId) => {
    setAppearance((prev) => {
      if (prev.design === design) return prev;
      const next = designDefaults(prev, design);
      save(next);
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    syncDesignSettings(appearance.design, chooseDesign);
  }, [appearance.design, chooseDesign]);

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
    design: appearance.design,
    chooseDesign,
    updateAppearance,
    toggleTheme,
  };
}
