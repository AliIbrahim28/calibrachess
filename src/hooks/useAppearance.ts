import { useCallback, useEffect, useState } from 'react';

export type UiTheme = 'dark' | 'light';
export type BoardTheme = 'wood' | 'green' | 'slate';

export interface AppearanceSettings {
  theme: UiTheme;
  boardTheme: BoardTheme;
}

const STORAGE_KEY = 'chess-coach-appearance-v1';

const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  boardTheme: 'wood',
};

function loadAppearance(): AppearanceSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_APPEARANCE;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return {
      theme:
        parsed.theme === 'dark' || parsed.theme === 'light'
          ? parsed.theme
          : DEFAULT_APPEARANCE.theme,
      boardTheme:
        parsed.boardTheme === 'wood' ||
        parsed.boardTheme === 'green' ||
        parsed.boardTheme === 'slate'
          ? parsed.boardTheme
          : DEFAULT_APPEARANCE.boardTheme,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function useAppearance() {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    loadAppearance(),
  );

  useEffect(() => {
    document.documentElement.dataset.theme = appearance.theme;
    document.documentElement.dataset.boardTheme = appearance.boardTheme;
  }, [appearance.boardTheme, appearance.theme]);

  const updateAppearance = useCallback((patch: Partial<AppearanceSettings>) => {
    setAppearance((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setAppearance((prev) => {
      const next: AppearanceSettings = {
        ...prev,
        theme: prev.theme === 'dark' ? 'light' : 'dark',
      };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  return {
    theme: appearance.theme,
    boardTheme: appearance.boardTheme,
    updateAppearance,
    toggleTheme,
  };
}
