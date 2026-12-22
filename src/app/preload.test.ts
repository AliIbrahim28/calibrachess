import { describe, expect, it, vi } from 'vitest';
import { createPreloader, IDLE_ORDER, RAIL_PRELOADS } from './preload';
import { screenLoaders } from './screenLoaders';

function fakeLoaders() {
  const calls: string[] = [];
  const make = (k: string) => () => {
    calls.push(k);
    return Promise.resolve();
  };
  return { calls, loaders: { a: make('a'), b: make('b'), puzzleHome: make('puzzleHome'), puzzle: make('puzzle') } };
}

describe('createPreloader', () => {
  it('runs each loader once', () => {
    const { calls, loaders } = fakeLoaders();
    const p = createPreloader(loaders);
    p.preload('a');
    p.preload('a');
    p.preload('missing');
    expect(calls).toEqual(['a']);
    expect(p.isStarted('a')).toBe(true);
  });

  it('preloads every chunk a rail mode needs', () => {
    const { calls, loaders } = fakeLoaders();
    createPreloader(loaders).preloadMode('puzzles');
    expect(calls).toEqual(['puzzleHome', 'puzzle']);
  });

  it('allows a retry after a failed load', async () => {
    let fail = true;
    const load = vi.fn(() => (fail ? Promise.reject(new Error('net')) : Promise.resolve()));
    const p = createPreloader({ x: load });
    p.preload('x');
    await Promise.resolve();
    await Promise.resolve();
    fail = false;
    p.preload('x');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads one chunk per idle slot and falls back to a timer', () => {
    const { calls, loaders } = fakeLoaders();
    const pending: Array<() => void> = [];
    const win = { setTimeout: (cb: () => void) => pending.push(cb) };
    createPreloader(loaders).preloadWhenIdle(win, ['a', 'b']);
    expect(calls).toEqual([]);
    pending.shift()!();
    expect(calls).toEqual(['a']);
    pending.shift()!();
    expect(calls).toEqual(['a', 'b']);
  });

  it('uses requestIdleCallback when present and can be cancelled', () => {
    const { calls, loaders } = fakeLoaders();
    const pending: Array<() => void> = [];
    const win = {
      requestIdleCallback: (cb: () => void) => pending.push(cb),
      setTimeout: () => {
        throw new Error('should not use timer');
      },
    };
    const cancel = createPreloader(loaders).preloadWhenIdle(win, ['a', 'b']);
    pending.shift()!();
    cancel();
    pending.shift()!();
    expect(calls).toEqual(['a']);
  });
});

describe('preload tables', () => {
  it('only names real loaders', () => {
    const keys = new Set(Object.keys(screenLoaders));
    for (const k of IDLE_ORDER) expect(keys.has(k)).toBe(true);
    for (const list of Object.values(RAIL_PRELOADS)) for (const k of list) expect(keys.has(k)).toBe(true);
    expect(new Set(IDLE_ORDER).size).toBe(keys.size);
  });
});

describe('screen loaders', () => {
  it('remember a module once it has loaded', async () => {
    const { loadScreen, loadedScreen } = await import('./screenLoaders');
    expect(loadedScreen('reviewEmpty')).toBeUndefined();
    const mod = await loadScreen('reviewEmpty');
    expect(loadedScreen('reviewEmpty')).toBe(mod);
    expect(typeof mod.default).toBe('function');
  });
});
