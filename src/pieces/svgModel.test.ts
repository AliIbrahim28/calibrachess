import { describe, expect, it } from 'vitest';
import { pieceFileFromPath, splitSvg } from './svgModel';

describe('splitSvg', () => {
  it('keeps a viewBox and the inner markup', () => {
    const out = splitSvg('<svg xmlns="x" viewBox="0 0 800 800"><path d="M0 0"/></svg>');
    expect(out).toEqual({ viewBox: '0 0 800 800', inner: '<path d="M0 0"/>' });
  });

  it('builds a viewBox from width and height when there is none', () => {
    expect(splitSvg('<svg width="260" height="260"><g/></svg>').viewBox).toBe('0 0 260 260');
  });

  it('prefixes ids and the references to them', () => {
    const src =
      '<svg width="10" height="10"><defs><clipPath id="a"><path/></clipPath></defs><g clip-path="url(#a)"><use href="#a"/></g></svg>';
    const { inner } = splitSvg(src, 'ks-wK-');
    expect(inner).toContain('id="ks-wK-a"');
    expect(inner).toContain('url(#ks-wK-a)');
    expect(inner).toContain('href="#ks-wK-a"');
    expect(inner).not.toContain('"a"');
  });

  it('falls back safely on garbage', () => {
    expect(splitSvg('nope')).toEqual({ viewBox: '0 0 45 45', inner: '' });
  });
});

describe('pieceFileFromPath', () => {
  it('reads the set and the piece', () => {
    expect(pieceFileFromPath('./kiwen-suwi/bN.svg')).toEqual({ set: 'kiwen-suwi', key: 'bN' });
    expect(pieceFileFromPath('./calibra/README.md')).toBeNull();
  });
});
