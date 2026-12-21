import { describe, expect, it } from 'vitest';
import { DEFAULT_OPPONENT_LEVEL, parseOpponentLevel } from './opponentLevel';

describe('parseOpponentLevel', () => {
  it('defaults to 20 when nothing is saved', () => {
    expect(parseOpponentLevel(null)).toBe(DEFAULT_OPPONENT_LEVEL);
  });

  it('reads a saved level', () => {
    expect(parseOpponentLevel('7')).toBe(7);
    expect(parseOpponentLevel(' 0 ')).toBe(0);
  });

  it('clamps and rounds out-of-range values', () => {
    expect(parseOpponentLevel('35')).toBe(20);
    expect(parseOpponentLevel('-4')).toBe(0);
    expect(parseOpponentLevel('6.6')).toBe(7);
  });

  it('never crashes on garbage', () => {
    for (const bad of ['', 'abc', '{"x":1}', 'NaN', 'Infinity']) {
      expect(parseOpponentLevel(bad)).toBe(DEFAULT_OPPONENT_LEVEL);
    }
  });
});
