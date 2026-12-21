import { describe, expect, it } from 'vitest';
import {
  describeLiveGame,
  fenStart,
  sameLiveGame,
  summarizeLiveGame,
  type LiveGameInput,
} from './liveGame';

const base: LiveGameInput = {
  history: [{ san: 'e4' }, { san: 'e5' }, { san: 'Nf3' }],
  isGameOver: false,
  isReviewingSaved: false,
  isPractice: false,
  engineFailed: false,
  playerColor: 'w',
  turn: 'b',
  botRating: 6,
};

describe('summarizeLiveGame', () => {
  it('summarises a game in progress', () => {
    expect(summarizeLiveGame(base)).toEqual({
      plies: 3,
      moveNumber: 2,
      playerColor: 'w',
      turn: 'b',
      botRating: 6,
      lastSan: 'Nf3',
    });
  });

  it('returns null before the first move', () => {
    expect(summarizeLiveGame({ ...base, history: [] })).toBeNull();
  });

  it('returns null for finished games, saved reviews, practice and engine failures', () => {
    expect(summarizeLiveGame({ ...base, isGameOver: true })).toBeNull();
    expect(summarizeLiveGame({ ...base, isReviewingSaved: true })).toBeNull();
    expect(summarizeLiveGame({ ...base, isPractice: true })).toBeNull();
    expect(summarizeLiveGame({ ...base, engineFailed: true })).toBeNull();
  });

  it('counts moves from a custom start position', () => {
    const s = summarizeLiveGame({
      ...base,
      history: [{ san: 'Kd7' }],
      startFen: '8/3k4/8/8/8/8/3K4/8 b - - 0 30',
    });
    expect(s?.moveNumber).toBe(31);
  });

  it('treats a missing or garbage start FEN as a normal start', () => {
    expect(fenStart(undefined)).toEqual({ turn: 'w', moveNumber: 1 });
    expect(fenStart('nonsense')).toEqual({ turn: 'w', moveNumber: 1 });
    expect(fenStart('8/8/8/8/8/8/8/8 b - - 0 -4')).toEqual({ turn: 'b', moveNumber: 1 });
    expect(summarizeLiveGame({ ...base, startFen: 'x y z' })?.moveNumber).toBe(2);
  });
});

describe('describeLiveGame and sameLiveGame', () => {
  it('says whose move it is', () => {
    const s = summarizeLiveGame(base)!;
    expect(describeLiveGame(s)).toBe('Move 2 · bot to move');
    expect(describeLiveGame({ ...s, turn: 'w' })).toBe('Move 2 · your move');
  });

  it('compares summaries by value', () => {
    const a = summarizeLiveGame(base);
    const b = summarizeLiveGame({ ...base, history: [...base.history] });
    expect(sameLiveGame(a, b)).toBe(true);
    expect(sameLiveGame(a, null)).toBe(false);
    expect(sameLiveGame(null, null)).toBe(true);
  });
});
