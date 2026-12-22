const RELOADED_AT_KEY = 'calibrachess-reloaded-for-update';
const RELOAD_AGAIN_AFTER_MS = 60_000;

/** True for a code file that could not be fetched (each browser words it differently). */
export function isLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|importing a module script|unable to preload|error loading/i.test(
    message,
  );
}

/** Whether to reload now; at most once a minute, so a real outage can't loop. */
export function mayReloadForUpdate(lastReloadAt: string | null, now: number): boolean {
  const last = Number(lastReloadAt);
  return !lastReloadAt || !Number.isFinite(last) || now - last > RELOAD_AGAIN_AFTER_MS;
}

export function reloadOnceForUpdate(): void {
  if (navigator.onLine === false) return;
  try {
    const now = Date.now();
    if (!mayReloadForUpdate(window.sessionStorage.getItem(RELOADED_AT_KEY), now)) return;
    window.sessionStorage.setItem(RELOADED_AT_KEY, String(now));
  } catch {
    // Without a way to remember the reload, leave it to the button.
    return;
  }
  window.location.reload();
}
