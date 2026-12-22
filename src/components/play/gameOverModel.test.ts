import { describe, expect, it } from 'vitest';
import { describeGameOver } from './gameOverModel';

const base = { playerColor: 'w' as const, botRating: 1200, plyCount: 67, lastMoveNumber: 34 };

describe('describeGameOver', () => {
  it('names a win with the move, level and accuracy', () => {
    const text = describeGameOver({
      ...base,
      gameStatus: { winner: 'w', outcome: 'checkmate' },
      accuracy: 84.6,
    });
    expect(text.tone).toBe('win');
    expect(text.verdict).toBe('You won.');
    expect(text.summary).toBe('Checkmate on move 34 against the Coach bot (~1200). Your accuracy was 85%.');
  });

  it('tells a resignation apart from being mated', () => {
    expect(describeGameOver({ ...base, gameStatus: { winner: 'b', outcome: 'resigned' } }).verdict).toBe(
      'You resigned.',
    );
    const mated = describeGameOver({ ...base, gameStatus: { winner: 'b', outcome: 'checkmate' } });
    expect(mated.verdict).toBe('Coach bot won.');
    expect(mated.tone).toBe('loss');
  });

  it('explains each kind of draw in plain words', () => {
    const draw = (outcome: string) =>
      describeGameOver({ ...base, gameStatus: { winner: null, outcome } as never }).summary;
    expect(draw('stalemate')).toContain('Stalemate on move 34');
    expect(draw('draw_threefold')).toContain('three times');
    expect(draw('draw_insufficient')).toContain('enough pieces');
    expect(draw('draw_fifty_move')).toContain('Fifty moves');
  });

  it('leaves the accuracy out when there is none', () => {
    const text = describeGameOver({ ...base, gameStatus: { winner: 'w', outcome: 'checkmate' }, accuracy: null });
    expect(text.summary).not.toContain('accuracy');
  });
});
