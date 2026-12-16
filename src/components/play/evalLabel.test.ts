import { describe, expect, it } from 'vitest';
import { describeLcdEval, formatLcdEval } from './evalLabel';

describe('formatLcdEval', () => {
  it('formats centipawns from White’s side with one decimal', () => {
    expect(formatLcdEval({ cp: 34, mate: null })).toBe('+0.3');
    expect(formatLcdEval({ cp: -91, mate: null })).toBe('-0.9');
    expect(formatLcdEval({ cp: 3, mate: null })).toBe('0.0');
    expect(formatLcdEval({ cp: null, mate: null })).toBe('0.0');
  });

  it('caps huge values so the LCD window keeps its width', () => {
    expect(formatLcdEval({ cp: 25000, mate: null })).toBe('+99.9');
    expect(formatLcdEval({ cp: -25000, mate: null })).toBe('-99.9');
  });

  it('shows mate counts and the final result', () => {
    expect(formatLcdEval({ cp: null, mate: 3 })).toBe('M3');
    expect(formatLcdEval({ cp: null, mate: -2 })).toBe('-M2');
    expect(formatLcdEval({ cp: 0, mate: null }, 'w')).toBe('1-0');
    expect(formatLcdEval({ cp: 0, mate: null }, 'b')).toBe('0-1');
  });

  it('describes the reading in words', () => {
    expect(describeLcdEval('+0.3')).toBe('White is ahead by 0.3 pawns');
    expect(describeLcdEval('-1.5')).toBe('Black is ahead by 1.5 pawns');
    expect(describeLcdEval('M3')).toBe('White mates in 3');
    expect(describeLcdEval('-M2')).toBe('Black mates in 2');
    expect(describeLcdEval('0.0')).toBe('Level position');
  });
});
