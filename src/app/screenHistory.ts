import { useEffect, useRef } from 'react';

/**
 * Makes the browser's Back and Forward move between screens. Each screen
 * change adds one entry to the tab's own history; the address stays the same.
 */
export const APP_SCREENS = [
  'home',
  'play',
  'watch-setup',
  'watch',
  'review',
  'import',
  'puzzle-home',
  'puzzle',
  'editor',
  'sandbox',
  'settings',
  'review-empty',
] as const;

export type AppScreen = (typeof APP_SCREENS)[number];

const STATE_KEY = 'calibrachessScreen';

/** The screen stored in a history entry, or null for an entry that isn't ours. */
export function readScreen(state: unknown): AppScreen | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as Record<string, unknown>)[STATE_KEY];
  return APP_SCREENS.find((screen) => screen === value) ?? null;
}

/**
 * Where an entry leads now. Some screens only make sense with something that
 * may be gone (a match, a puzzle set, a reviewed game), so they lead to the
 * nearest screen that still works.
 */
export function resolveScreen(
  target: AppScreen,
  has: { play: boolean; review: boolean; sandbox: boolean },
): AppScreen {
  if (target === 'play') return has.play ? 'play' : 'home';
  if (target === 'review') return has.review ? 'review' : 'home';
  if (target === 'sandbox') return has.sandbox ? 'sandbox' : 'editor';
  if (target === 'watch') return 'watch-setup';
  if (target === 'puzzle') return 'puzzle-home';
  return target;
}

function entry(screen: AppScreen) {
  return { [STATE_KEY]: screen };
}

/** The screen this tab was on before a refresh, or null. */
export function screenBeforeRefresh(): AppScreen | null {
  try {
    return readScreen(window.history.state);
  } catch {
    return null;
  }
}

/**
 * @param onNavigate Called on Back or Forward with the entry's screen. Shows
 * it, or another one, and returns the one it showed.
 */
export function useScreenHistory(
  screen: AppScreen,
  onNavigate: (target: AppScreen) => AppScreen,
): void {
  const onNavigateRef = useRef(onNavigate);
  useEffect(() => {
    onNavigateRef.current = onNavigate;
  }, [onNavigate]);

  const isFirstRef = useRef(true);
  useEffect(() => {
    const stored = readScreen(window.history.state);
    if (stored !== screen) {
      // The entry the app opened on is filled in; later screens add their own.
      if (isFirstRef.current || stored === null) window.history.replaceState(entry(screen), '');
      else window.history.pushState(entry(screen), '');
    }
    isFirstRef.current = false;
  }, [screen]);

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const target = readScreen(event.state) ?? 'home';
      const shown = onNavigateRef.current(target);
      if (shown !== target) window.history.replaceState(entry(shown), '');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
}
