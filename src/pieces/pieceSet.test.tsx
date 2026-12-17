import { describe, expect, it } from 'vitest';
import { defaultPieces } from 'react-chessboard';
import { renderToStaticMarkup } from 'react-dom/server';
import { PIECE_SETS } from '../hooks/appearanceModel';
import { loadPieceSet, pieceRenderersFor } from './pieceSet';

const KEYS = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];

describe('piece sets', () => {
  it('keeps Calibra in the bundle and stands it in while a set loads', () => {
    const calibra = pieceRenderersFor('calibra');
    expect(calibra.wK).not.toBe(defaultPieces.wK);
    expect(pieceRenderersFor('classic')).toBe(defaultPieces);
  });

  it('ships all twelve drawn pieces for every set in Settings', async () => {
    for (const { id } of PIECE_SETS) {
      await loadPieceSet(id);
      const pieces = pieceRenderersFor(id);
      for (const key of KEYS) {
        expect(pieces[key], `${id} ${key}`).toBeTypeOf('function');
        if (id !== 'classic') {
          expect(pieces[key], `${id} ${key} is its own drawing`).not.toBe(defaultPieces[key]);
        }
      }
    }
  });

  it('gives every inlined piece its own ids', async () => {
    await loadPieceSet('kiwen-suwi');
    const Piece = pieceRenderersFor('kiwen-suwi').wK;
    const html = renderToStaticMarkup(<Piece />);
    expect(html).toContain('viewBox="0 0 260 260"');
    expect(html).toContain('id="kiwen-suwi-wK-a"');
    expect(html).toContain('url(#kiwen-suwi-wK-a)');
  });

  it('draws Calibra without faces', () => {
    for (const key of KEYS) {
      const Piece = pieceRenderersFor('calibra')[key];
      const html = renderToStaticMarkup(<Piece />);
      expect(html).not.toMatch(/eye|face/i);
    }
  });
});
