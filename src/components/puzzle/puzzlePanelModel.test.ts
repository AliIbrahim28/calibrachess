import { describe, expect, it } from 'vitest';
import { formatRushClock, puzzleStatusTitle } from './puzzlePanelModel';

describe('formatRushClock', () => {
  it('formats minutes and seconds, rounding up', () => {
    expect(formatRushClock(180)).toBe('3:00');
    expect(formatRushClock(59.2)).toBe('1:00');
    expect(formatRushClock(9)).toBe('0:09');
  });
  it('never shows a negative or broken time', () => {
    expect(formatRushClock(-4)).toBe('0:00');
    expect(formatRushClock(Number.NaN)).toBe('0:00');
  });
});

describe('puzzleStatusTitle', () => {
  it('names whose move it is while solving', () => {
    expect(puzzleStatusTitle('solving', 'w', null)).toBe('White to move');
    expect(puzzleStatusTitle('solving', 'b', null)).toBe('Black to move');
  });
  it('names the result once the puzzle is over', () => {
    expect(puzzleStatusTitle('finished', 'w', 'solved-clean')).toBe('Solved');
    expect(puzzleStatusTitle('finished', 'w', 'failed')).toBe('Solution');
    expect(puzzleStatusTitle('finished', 'w', 'skipped')).toBe('Skipped');
    expect(puzzleStatusTitle('setup-move', 'w', null)).toBe('Watch');
    expect(puzzleStatusTitle('run-ended', 'b', null)).toBe('Run over');
  });
});
