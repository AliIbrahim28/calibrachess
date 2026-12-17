import { describe, expect, it } from 'vitest';
import { isDailyDone, playerSideWords, reviewEntryDetail } from './homeModel';

describe('reviewEntryDetail', () => {
  it('names the game, the result against the bot and the length', () => {
    expect(
      reviewEntryDetail({ title: 'You vs Coach bot', moveCount: 34, result: 'win', mode: 'coach' }),
    ).toBe('You vs Coach bot · won · 34 moves');
  });

  it('leaves out the result for imports and watch matches', () => {
    expect(
      reviewEntryDetail({ title: 'Me vs Friend', moveCount: 17, result: 'win', mode: 'imported' }),
    ).toBe('Me vs Friend · 17 moves');
    expect(
      reviewEntryDetail({ title: 'Bots', moveCount: 1, result: 'draw', mode: 'watch' }),
    ).toBe('Bots · 1 move');
  });

  it('copes with no game and with garbage values', () => {
    expect(reviewEntryDetail(null)).toMatch(/No finished games/);
    expect(
      reviewEntryDetail({ title: '  ', moveCount: Number.NaN, result: 'loss', mode: 'coach' }),
    ).toBe('Last game · lost · 0 moves');
  });
});

describe('isDailyDone', () => {
  it('reads the record for today only', () => {
    expect(isDailyDone({ '2026-12-17': { id: 'x' } }, '2026-12-17')).toBe(true);
    expect(isDailyDone({ '2026-12-16': { id: 'x' } }, '2026-12-17')).toBe(false);
  });

  it('never throws on garbage', () => {
    expect(isDailyDone(null, '2026-12-17')).toBe(false);
    expect(isDailyDone('nope', '2026-12-17')).toBe(false);
    expect(isDailyDone(42, '2026-12-17')).toBe(false);
  });
});

describe('playerSideWords', () => {
  it('says which side the person plays', () => {
    expect(playerSideWords('w')).toBe('you play White');
    expect(playerSideWords('b')).toBe('you play Black');
  });
});
