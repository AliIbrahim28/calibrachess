import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  pickRandomShortOpening,
  SHORT_OPENINGS,
  validateCustomFen,
} from './openings';
import {
  AUTO_STOP_CONSECUTIVE_MOVES,
  evaluateDecidedStreak,
  isMaxLengthDraw,
  MAX_MATCH_PLIES,
} from './rules';

describe('Watch match rules', () => {
  it('declares draw at 150 full moves (300 plies)', () => {
    expect(isMaxLengthDraw(0)).toBe(false);
    expect(isMaxLengthDraw(MAX_MATCH_PLIES - 1)).toBe(false);
    expect(isMaxLengthDraw(MAX_MATCH_PLIES)).toBe(true);
    expect(isMaxLengthDraw(MAX_MATCH_PLIES + 2)).toBe(true);
  });

  it('triggers auto-stop after 8 consecutive moves >= +10 pawns for White', () => {
    const seven = Array.from({ length: AUTO_STOP_CONSECUTIVE_MOVES - 1 }, () => ({
      cp: 1150,
      mate: null,
    }));
    expect(evaluateDecidedStreak(seven)).toEqual({
      decided: false,
      winner: 'w',
      streak: 7,
    });

    const eight = [...seven, { cp: 1000, mate: null }];
    expect(evaluateDecidedStreak(eight)).toEqual({
      decided: true,
      winner: 'w',
      streak: 8,
    });
  });

  it('triggers auto-stop after 8 consecutive moves <= -10 pawns for Black', () => {
    const eightBlack = Array.from(
      { length: AUTO_STOP_CONSECUTIVE_MOVES },
      () => ({ cp: -1250, mate: null }),
    );
    expect(evaluateDecidedStreak(eightBlack)).toEqual({
      decided: true,
      winner: 'b',
      streak: 8,
    });
  });

  it('resets streak when eval dips below 10 pawns or switches sides', () => {
    const dipped = [
      ...Array.from({ length: 6 }, () => ({ cp: 1300, mate: null })),
      { cp: 850, mate: null },
      ...Array.from({ length: 6 }, () => ({ cp: 1300, mate: null })),
    ];
    expect(evaluateDecidedStreak(dipped).decided).toBe(false);
    expect(evaluateDecidedStreak(dipped).streak).toBe(6);

    const switched = [
      ...Array.from({ length: 5 }, () => ({ cp: 1200, mate: null })),
      ...Array.from({ length: 5 }, () => ({ cp: -1200, mate: null })),
    ];
    expect(evaluateDecidedStreak(switched).decided).toBe(false);
    expect(evaluateDecidedStreak(switched).winner).toBe('b');
    expect(evaluateDecidedStreak(switched).streak).toBe(5);
  });

  it('counts forced mate evaluations as decisive for the mating side', () => {
    const mates = [
      { cp: 1200, mate: null },
      { cp: 1400, mate: null },
      { cp: null, mate: 6 },
      { cp: null, mate: 5 },
      { cp: null, mate: 4 },
      { cp: null, mate: 3 },
      { cp: null, mate: 2 },
      { cp: null, mate: 1 },
    ];
    expect(evaluateDecidedStreak(mates)).toEqual({
      decided: true,
      winner: 'w',
      streak: 8,
    });
  });
});

describe('Watch openings and Custom FEN validation', () => {
  it('all built-in short openings have 2-4 legal plies', () => {
    expect(SHORT_OPENINGS.length).toBeGreaterThanOrEqual(16);
    for (const opening of SHORT_OPENINGS) {
      expect(opening.moves.length).toBeGreaterThanOrEqual(2);
      expect(opening.moves.length).toBeLessThanOrEqual(4);
      const chess = new Chess();
      for (const san of opening.moves) {
        const res = chess.move(san);
        expect(res).toBeTruthy();
      }
      expect(chess.isGameOver()).toBe(false);
    }
  });

  it('pickRandomShortOpening avoids repeating the excluded opening id', () => {
    const first = SHORT_OPENINGS[0];
    const picked = pickRandomShortOpening(first.id, () => 0);
    expect(picked.id).not.toBe(first.id);
  });

  it('validates custom FEN strings and rejects invalid or finished positions', () => {
    const valid = validateCustomFen(
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    );
    expect(valid.valid).toBe(true);
    expect(valid.normalizedFen).toContain('4P3');

    expect(validateCustomFen('').valid).toBe(false);
    expect(validateCustomFen('not a valid fen').valid).toBe(false);

    // Valid stalemate FEN is allowed so Watch can immediately display the stalemate draw card
    const stalemateFen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    expect(validateCustomFen(stalemateFen).valid).toBe(true);
  });
});
