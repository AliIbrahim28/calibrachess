import type { RailMode } from './ModeRail';

/** Which rail item is marked current for each app screen (Batch 3 P6). */
export function railModeForScreen(screen: string): RailMode | null {
  switch (screen) {
    case 'play':
      return 'play';
    case 'puzzle-home':
    case 'puzzle':
      return 'puzzles';
    case 'review':
    case 'review-empty':
      return 'review';
    case 'watch-setup':
    case 'watch':
      return 'watch';
    case 'editor':
    case 'sandbox':
      return 'editor';
    case 'import':
      return 'import';
    case 'settings':
      return 'settings';
    default:
      return null;
  }
}
