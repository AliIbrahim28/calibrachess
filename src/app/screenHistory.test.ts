import { describe, expect, it } from 'vitest';
import { readScreen, resolveScreen } from './screenHistory';

describe('readScreen', () => {
  it('only accepts entries this app wrote', () => {
    expect(readScreen({ calibrachessScreen: 'puzzle-home' })).toBe('puzzle-home');
    expect(readScreen({ calibrachessScreen: 'nope' })).toBeNull();
    expect(readScreen({ other: 1 })).toBeNull();
    expect(readScreen(null)).toBeNull();
  });
});

describe('resolveScreen', () => {
  const nothing = { play: false, review: false, sandbox: false };
  it('returns to screens that still have what they need', () => {
    expect(resolveScreen('play', { ...nothing, play: true })).toBe('play');
    expect(resolveScreen('review', { ...nothing, review: true })).toBe('review');
    expect(resolveScreen('import', nothing)).toBe('import');
  });
  it('leads to the nearest working screen otherwise', () => {
    expect(resolveScreen('play', nothing)).toBe('home');
    expect(resolveScreen('review', nothing)).toBe('home');
    expect(resolveScreen('sandbox', nothing)).toBe('editor');
    expect(resolveScreen('watch', nothing)).toBe('watch-setup');
    expect(resolveScreen('puzzle', nothing)).toBe('puzzle-home');
  });
});
