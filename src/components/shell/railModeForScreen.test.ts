import { describe, expect, it } from 'vitest';
import { railModeForScreen } from './railModeForScreen';

describe('railModeForScreen', () => {
  it('marks the mode a screen belongs to', () => {
    expect(railModeForScreen('puzzle')).toBe('puzzles');
    expect(railModeForScreen('puzzle-home')).toBe('puzzles');
    expect(railModeForScreen('review-empty')).toBe('review');
    expect(railModeForScreen('watch-setup')).toBe('watch');
    expect(railModeForScreen('sandbox')).toBe('editor');
    expect(railModeForScreen('settings')).toBe('settings');
  });

  it('marks nothing on Home', () => {
    expect(railModeForScreen('home')).toBeNull();
  });
});
