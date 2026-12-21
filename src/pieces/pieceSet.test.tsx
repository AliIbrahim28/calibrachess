import { defaultPieces } from 'react-chessboard';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { pieceRenderersFor } from './pieceSet';

const KINDS = ['K', 'Q', 'R', 'B', 'N', 'P'];

/** Highest point any path of the piece reaches (0 is the top of the square). */
function topOf(key: string): number {
  const Piece = pieceRenderersFor('calibra')[key];
  const html = renderToStaticMarkup(<Piece />);
  const outline = html.match(/ d="([^"]+)"/)![1];
  // Every command is absolute and only takes x y pairs.
  const ys = [...outline.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
  return Math.min(...ys);
}

describe('piece sets', () => {
  it('draws all twelve Calibra pieces and leaves Classic to react-chessboard', () => {
    const calibra = pieceRenderersFor('calibra');
    for (const colour of ['w', 'b']) {
      for (const kind of KINDS) {
        expect(calibra[colour + kind], colour + kind).not.toBe(defaultPieces[colour + kind]);
      }
    }
    expect(pieceRenderersFor('classic')).toBe(defaultPieces);
  });

  it('makes the heights tell the pieces apart, tallest to shortest', () => {
    const tops = ['wK', 'wQ', 'wB', 'wN', 'wR', 'wP'].map(topOf);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  it('gives White and Black the same shapes', () => {
    for (const kind of KINDS) expect(topOf(`w${kind}`)).toBe(topOf(`b${kind}`));
  });
});
