import { describe, expect, it } from 'vitest';
import { pieceKeyFromPath, splitSvg } from './pebbleModel';

describe('pebble piece files', () => {
  it('splits an svg into viewBox and inner markup', () => {
    expect(
      splitSvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45"><path d="M0 0Z"/></svg>\n'),
    ).toEqual({ viewBox: '0 0 45 45', inner: '<path d="M0 0Z"/>' });
  });

  it('copes with a file that is not an svg', () => {
    expect(splitSvg('hello')).toEqual({ viewBox: '0 0 45 45', inner: '' });
  });

  it('reads the piece key from the file name', () => {
    expect(pieceKeyFromPath('../assets/pieces/pebble/wK.svg')).toBe('wK');
    expect(pieceKeyFromPath('/x/bP.svg')).toBe('bP');
    expect(pieceKeyFromPath('/x/readme.svg')).toBeNull();
  });
});
