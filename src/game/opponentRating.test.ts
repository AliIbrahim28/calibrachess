import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OPPONENT_RATING,
  describeOpponent,
  legacyLevelForRating,
  parseOpponentRating,
  ratingForLegacyLevel,
} from './opponentRating';

describe('parseOpponentRating', () => {
  it('starts new players against the Beginner bot', () => {
    expect(parseOpponentRating(null)).toBe(DEFAULT_OPPONENT_RATING);
    expect(DEFAULT_OPPONENT_RATING).toBe(800);
  });

  it('reads and clamps a saved rating', () => {
    expect(parseOpponentRating('1250')).toBe(1250);
    expect(parseOpponentRating('99999')).toBe(3000);
    expect(parseOpponentRating('-4')).toBe(800);
  });

  it('carries an old 0-20 level over, and prefers a new rating to it', () => {
    expect(parseOpponentRating(null, '20')).toBe(3000);
    expect(parseOpponentRating(null, '0')).toBe(1300);
    expect(parseOpponentRating('900', '20')).toBe(900);
  });

  it('never crashes on garbage', () => {
    for (const bad of ['', 'abc', '{"x":1}', 'NaN', 'Infinity']) {
      expect(parseOpponentRating(bad, bad)).toBe(DEFAULT_OPPONENT_RATING);
    }
  });
});

describe('legacy levels', () => {
  it('get stronger as the level goes up', () => {
    for (let level = 1; level <= 20; level += 1) {
      expect(ratingForLegacyLevel(level)).toBeGreaterThanOrEqual(ratingForLegacyLevel(level - 1));
    }
  });

  it('map back from a rating', () => {
    expect(legacyLevelForRating(800)).toBe(0);
    expect(legacyLevelForRating(2200)).toBe(5);
    expect(legacyLevelForRating(3000)).toBe(20);
  });
});

it('describes a bot by name and rating', () => {
  expect(describeOpponent(800)).toBe('Beginner ~800');
  expect(describeOpponent(3000)).toBe('Maximum ~3000+');
});
