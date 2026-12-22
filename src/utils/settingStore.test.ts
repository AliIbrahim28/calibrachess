import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingStore } from './settingStore';

describe('createSettingStore', () => {
  let onStorage: ((event: Partial<StorageEvent>) => void) | null = null;

  beforeEach(() => {
    vi.stubGlobal('window', {
      addEventListener: (_: string, fn: typeof onStorage) => {
        onStorage = fn;
      },
      removeEventListener: () => {
        onStorage = null;
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('gives every reader the newest value, so no screen saves an old copy', () => {
    const saved: Array<{ a: number; b: number }> = [];
    const store = createSettingStore({
      key: 'k',
      load: () => ({ a: 1, b: 1 }),
      save: (value) => saved.push(value),
    });
    const heard = vi.fn();
    store.subscribe(heard);
    store.update((current) => ({ ...current, a: 2 }));
    store.update((current) => ({ ...current, b: 2 }));
    expect(heard).toHaveBeenCalledTimes(2);
    expect(saved.at(-1)).toEqual({ a: 2, b: 2 });
  });

  it('picks up a change made in another tab, and ignores other keys', () => {
    let stored = 1;
    const store = createSettingStore({ key: 'k', load: () => stored, save: () => {} });
    const stop = store.subscribe(() => {});
    expect(store.get()).toBe(1);
    stored = 5;
    onStorage?.({ key: 'other' });
    expect(store.get()).toBe(1);
    onStorage?.({ key: 'k' });
    expect(store.get()).toBe(5);
    stop();
    expect(onStorage).toBeNull();
  });
});
