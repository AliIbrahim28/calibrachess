import { describe, expect, it } from 'vitest';
import {
  PUZZLE_FEED_MAX_ROWS,
  puzzleFeedLabel,
  puzzleFeedReducer,
  startPuzzleFeed,
} from './puzzleFeedModel';

describe('puzzleFeedReducer', () => {
  it('starts each puzzle with one progress row', () => {
    let s = startPuzzleFeed('Watch the move');
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'wrong', text: 'Try again.' });
    s = puzzleFeedReducer(s, { type: 'reset', text: 'Watch the move' });
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].kind).toBe('progress');
  });

  it('keeps ids unique across resets', () => {
    let s = startPuzzleFeed('a');
    const firstId = s.rows[0].id;
    s = puzzleFeedReducer(s, { type: 'reset', text: 'a' });
    expect(s.rows[0].id).not.toBe(firstId);
  });

  it('replaces back-to-back progress rows instead of stacking them', () => {
    let s = startPuzzleFeed('Watch the opponent');
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'neutral', text: 'White to move.' });
    expect(s.rows.map((r) => r.text)).toEqual(['White to move.']);
  });

  it('never repeats the same row twice in a row', () => {
    let s = startPuzzleFeed('White to move.');
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'wrong', text: 'Try again.' });
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'wrong', text: 'Try again.' });
    expect(s.rows.filter((r) => r.kind === 'wrong')).toHaveLength(1);
    s = puzzleFeedReducer(s, { type: 'hint', level: 1, text: 'Look at the knight.' });
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'wrong', text: 'Try again.' });
    expect(s.rows.filter((r) => r.kind === 'wrong')).toHaveLength(2);
  });

  it('maps tones and results to row kinds and labels', () => {
    let s = startPuzzleFeed('go');
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'good', text: 'Good move.' });
    s = puzzleFeedReducer(s, { type: 'banner', tone: 'info', text: 'Checking…' });
    s = puzzleFeedReducer(s, { type: 'hint', level: 2, text: 'Nf3' });
    s = puzzleFeedReducer(s, { type: 'finish', failed: false, text: 'Solved!' });
    expect(s.rows.map((r) => r.kind)).toEqual(['progress', 'good', 'info', 'hint', 'solved']);
    expect(puzzleFeedLabel(s.rows[3])).toBe('Hint 2/3');
    expect(puzzleFeedLabel(s.rows[4])).toBe('Solved');
    s = puzzleFeedReducer(s, { type: 'finish', failed: true, text: 'Shown.' });
    expect(s.rows[s.rows.length - 1].kind).toBe('failed');
  });

  it('ignores empty text and caps the row count', () => {
    let s = startPuzzleFeed('go');
    expect(puzzleFeedReducer(s, { type: 'banner', tone: 'good', text: '  ' })).toBe(s);
    for (let i = 0; i < 40; i += 1) {
      s = puzzleFeedReducer(s, { type: 'banner', tone: i % 2 ? 'good' : 'wrong', text: `m${i}` });
    }
    expect(s.rows).toHaveLength(PUZZLE_FEED_MAX_ROWS);
  });
});
