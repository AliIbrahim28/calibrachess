import { useSyncExternalStore } from 'react';

/**
 * One saved setting, shared by every screen that shows or changes it.
 *
 * Screens used to load their own copy. With Play kept alive behind other
 * screens, a change made in Settings was missed by Play, then overwritten by
 * Play's older copy on its next change.
 */
export interface SettingStore<T> {
  get: () => T;
  set: (next: T) => void;
  update: (change: (current: T) => T) => void;
  subscribe: (listener: () => void) => () => void;
  use: () => T;
}

export function createSettingStore<T>(options: {
  /** localStorage key, watched for changes made in another tab. */
  key: string;
  load: () => T;
  save: (value: T) => void;
}): SettingStore<T> {
  const listeners = new Set<() => void>();
  let current: { value: T } | null = null;

  const get = () => {
    current ??= { value: options.load() };
    return current.value;
  };
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const set = (next: T) => {
    if (Object.is(next, get())) return;
    current = { value: next };
    options.save(next);
    notify();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== options.key) return;
    current = { value: options.load() };
    notify();
  };
  const subscribe = (listener: () => void) => {
    if (listeners.size === 0) window.addEventListener('storage', onStorage);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) window.removeEventListener('storage', onStorage);
    };
  };

  return {
    get,
    set,
    update: (change) => set(change(get())),
    subscribe,
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}
