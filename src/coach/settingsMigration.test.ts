import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COACH_SETTINGS_STORAGE_KEY,
  DEFAULT_COACH_SETTINGS,
  loadCoachSettings,
} from './types';

function installStorage(initial: Record<string, string>): void {
  const store = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  vi.stubGlobal('window', { localStorage: storage });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('coach settings migration (board speech bubble removed)', () => {
  it('ignores a saved legacy showBoardBubble value and keeps the other settings', () => {
    installStorage({
      [COACH_SETTINGS_STORAGE_KEY]: JSON.stringify({
        enabled: false,
        style: 'detailed',
        showBoardBubble: false,
      }),
    });
    const settings = loadCoachSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.style).toBe('detailed');
    expect('showBoardBubble' in settings).toBe(false);
  });

  it('falls back to defaults for odd legacy values instead of crashing', () => {
    installStorage({
      [COACH_SETTINGS_STORAGE_KEY]: JSON.stringify({ showBoardBubble: 'yes' }),
    });
    expect(loadCoachSettings()).toEqual(DEFAULT_COACH_SETTINGS);

    installStorage({ [COACH_SETTINGS_STORAGE_KEY]: '{not json' });
    expect(loadCoachSettings()).toEqual(DEFAULT_COACH_SETTINGS);
  });
});
