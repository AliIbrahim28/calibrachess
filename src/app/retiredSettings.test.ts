import { describe, expect, it } from 'vitest';
import {
  RETIRED_SETTINGS_FLAG_KEY,
  RETIRED_SETTING_KEYS,
  removeRetiredSettings,
} from './retiredSettings';

function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('removeRetiredSettings', () => {
  it('removes the old Review arrows drawer key once and sets the flag', () => {
    const s = memoryStorage({ 'chess-coach-review-legend-open-v1': 'false', other: 'x' });
    expect(removeRetiredSettings(s)).toEqual(['chess-coach-review-legend-open-v1']);
    expect(s.data.has('chess-coach-review-legend-open-v1')).toBe(false);
    expect(s.data.get('other')).toBe('x');
    expect(s.data.get(RETIRED_SETTINGS_FLAG_KEY)).toBe('1');
  });

  it('does nothing after it has run', () => {
    const s = memoryStorage({ [RETIRED_SETTINGS_FLAG_KEY]: '1', [RETIRED_SETTING_KEYS[0]]: 'true' });
    expect(removeRetiredSettings(s)).toEqual([]);
    expect(s.data.has(RETIRED_SETTING_KEYS[0])).toBe(true);
  });

  it('treats a garbage flag as not run and never throws', () => {
    const s = memoryStorage({ [RETIRED_SETTINGS_FLAG_KEY]: '{oops' });
    expect(removeRetiredSettings(s)).toEqual([]);
    expect(s.data.get(RETIRED_SETTINGS_FLAG_KEY)).toBe('1');
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(removeRetiredSettings(broken)).toEqual([]);
    expect(removeRetiredSettings(null)).toEqual([]);
  });
});
