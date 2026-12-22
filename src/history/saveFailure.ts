import { useSyncExternalStore } from 'react';

/**
 * What the person should know when something they did could not be saved.
 * Shown on top of whatever screen they are on (see SaveFailureNotice).
 */
let message: string | null = null;
let dismissed: string | null = null;
const listeners = new Set<() => void>();

function show(next: string | null): void {
  if (message === next) return;
  message = next;
  listeners.forEach((listener) => listener());
}

/** Once dismissed, the same problem stays quiet until a save works again. */
export function reportSaveFailure(text: string): void {
  if (text !== dismissed) show(text);
}

export function clearSaveFailure(): void {
  dismissed = null;
  show(null);
}

export function dismissSaveFailure(): void {
  dismissed = message;
  show(null);
}

export function currentSaveFailure(): string | null {
  return message;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSaveFailure(): string | null {
  return useSyncExternalStore(subscribe, currentSaveFailure, currentSaveFailure);
}
