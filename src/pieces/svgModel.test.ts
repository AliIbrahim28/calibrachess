import { describe, expect, it } from 'vitest';
import { pieceKeyFromPath, splitSvg } from './svgModel';

describe('splitSvg', () => {
  it('keeps the viewBox and the inner markup', () => {
    expect(splitSvg('<svg xmlns="x" viewBox="0 0 80 80"><path d="M0 0"/></svg>\n')).toEqual({
      viewBox: '0 0 80 80',
      inner: '<path d="M0 0"/>',
    });
  });

  it('falls back safely on garbage', () => {
    expect(splitSvg('nope')).toEqual({ viewBox: '0 0 45 45', inner: '' });
  });
});

describe('pieceKeyFromPath', () => {
  it('reads the piece from the file name', () => {
    expect(pieceKeyFromPath('./calibra/bN.svg')).toBe('bN');
    expect(pieceKeyFromPath('./calibra/README.md')).toBeNull();
  });
});
