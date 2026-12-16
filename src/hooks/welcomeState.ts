export const WELCOME_SEEN_STORAGE_KEY = 'chess-coach-welcome-seen-v1';

export function hasSeenWelcome(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markWelcomeSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}
