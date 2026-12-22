import type { RailMode } from '../components/shell/ModeRail';

export type Loader = () => Promise<unknown>;

/** Which chunks a rail button needs, so hovering it can start the fetch. */
export const RAIL_PRELOADS: Record<RailMode, readonly string[]> = {
  play: [],
  puzzles: ['puzzleHome', 'puzzle'],
  review: ['review', 'reviewEmpty'],
  watch: ['watchSetup', 'watch'],
  editor: ['editor'],
  import: ['import'],
  settings: ['settings'],
};

/** Order for idle preloading: the screens people open most come first. */
export const IDLE_ORDER: readonly string[] = [
  'puzzleHome',
  'review',
  'watchSetup',
  'import',
  'editor',
  'settings',
  'watch',
  'puzzle',
  'reviewEmpty',
  'sandbox',
];

type IdleWindow = {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  setTimeout: (cb: () => void, ms: number) => unknown;
};

/**
 * Tracks which loaders already ran. Calling a loader twice is harmless (the
 * module cache dedupes), but skipping it saves work and keeps the idle queue
 * short. Failures are swallowed: a preload is only a hint, and the real
 * React.lazy load will surface any error.
 */
export function createPreloader(loaders: Record<string, Loader>) {
  const started = new Set<string>();

  function preload(key: string): void {
    if (started.has(key)) return;
    const load = loaders[key];
    if (!load) return;
    started.add(key);
    load().catch(() => {
      started.delete(key);
    });
  }

  function preloadMode(mode: RailMode): void {
    for (const key of RAIL_PRELOADS[mode]) preload(key);
  }

  /**
   * Loads one chunk per idle slot, so preloading never competes with input
   * or the engine. Falls back to a timer where requestIdleCallback is
   * missing (Safari). Returns a cancel function.
   */
  function preloadWhenIdle(win: IdleWindow, order: readonly string[] = IDLE_ORDER): () => void {
    let cancelled = false;
    const queue = order.filter((k) => !started.has(k));
    const schedule = (cb: () => void) => {
      if (win.requestIdleCallback) win.requestIdleCallback(cb, { timeout: 2000 });
      else win.setTimeout(cb, 200);
    };
    const step = () => {
      if (cancelled) return;
      const next = queue.shift();
      if (!next) return;
      preload(next);
      schedule(step);
    };
    schedule(step);
    return () => {
      cancelled = true;
    };
  }

  return { preload, preloadMode, preloadWhenIdle, isStarted: (k: string) => started.has(k) };
}
