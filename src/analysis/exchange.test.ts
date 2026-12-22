import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { exchangeOn, isHanging, netOf } from './exchange';

describe('exchanges', () => {
  it('counts who comes out ahead, not just what is taken', () => {
    // White rook and queen on the d-file, black knight guarded by one pawn.
    const chess = new Chess('4k3/8/4p3/3n4/8/8/3R4/3QK3 w - - 0 1');
    expect(exchangeOn(chess, 'd5')).toBe(0);
    expect(netOf(chess, 'd2', 'd5')).toBe(-1);
  });

  it('knows a pinned piece defends nothing', () => {
    // The black pawn on e6 is pinned to its king, so the knight falls.
    const chess = new Chess('4k3/8/4p3/3n4/8/8/3R4/3QRK2 w - - 0 1');
    expect(exchangeOn(chess, 'd5')).toBe(3);
  });

  it('counts a promotion', () => {
    const chess = new Chess('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    expect(netOf(chess, 'a7', 'b8')).toBe(13);
  });
});

describe('isHanging', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  it('is false for a piece that is defended well enough', () => {
    expect(isHanging(fen, 'e5', 'w')).toBe(false);
  });
  it('is true for one that is not, whoever is to move', () => {
    const loose = fen.replace('2n5', '8');
    expect(isHanging(loose, 'e5', 'w')).toBe(true);
    expect(isHanging(loose.replace(' w ', ' b '), 'e5', 'w')).toBe(true);
  });
});
