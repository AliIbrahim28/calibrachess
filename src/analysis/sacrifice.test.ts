import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { isEasyCapture, sacrificedPiece } from './sacrifice';

/** Plays the line, then asks what its last move gave up. */
function lastMove(line: string): { fen: string; uci: string } {
  const chess = new Chess();
  chess.loadPgn(line);
  const move = chess.history({ verbose: true }).at(-1)!;
  return { fen: move.before, uci: move.from + move.to + (move.promotion ?? '') };
}
const gave = (line: string) => {
  const { fen, uci } = lastMove(line);
  return sacrificedPiece(fen, uci);
};

const OPERA =
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 ' +
  '9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+';
const CENTURY =
  '1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 ' +
  '10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6';

describe('sacrificedPiece', () => {
  it('sees the piece that moved into danger (Morphy, Opera Game)', () => {
    expect(gave(OPERA)).toBe('q');
  });

  it("sees a queen left behind by another piece's move (Legal's mate)", () => {
    expect(gave('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5')).toBe('q');
  });

  it('sees a threat that was ignored on purpose (Fischer, Game of the Century)', () => {
    expect(gave(CENTURY)).toBe('q');
  });

  it('sees bait that leads to mate, and looks past a bigger piece that is safe', () => {
    // Fischer, Game of the Century again: 11...Na4 offers a knight.
    expect(gave(CENTURY.split(' 12. ')[0])).toBe('n');
  });

  it('is not fooled by a piece that comes straight back', () => {
    // 16...Qxb3 17.Nxb3: queens are traded a move later.
    expect(sacrificedPiece('2r1kb1r/p2npp1p/3p2p1/1P6/2NQP3/1PP5/q4PPP/2B2RK1 b k - 0 16', 'a2b3')).toBeNull();
    expect(sacrificedPiece('r3r1k1/1pq2ppb/3b1n1p/1BNPn3/1P1Q1p1N/6P1/1B5P/4RRK1 b - - 2 24', 'b7b6')).toBeNull();
  });

  it('calls a fair trade a trade', () => {
    expect(gave('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6')).toBeNull();
    expect(gave('1. e4 d5 2. exd5 Qxd5')).toBeNull();
  });

  it('sees a knight given for two pawns, but not a trade that costs a pawn', () => {
    expect(gave(OPERA.slice(0, OPERA.indexOf(' cxb5')))).toBe('n');
    // Black lets White trade on c6 and win a pawn there.
    expect(
      gave(
        '1. d4 d5 2. h4 e6 3. Qd2 h6 4. Qd1 Be7 5. Qd2 c5 6. b4 cxd4 7. Qxd4 a5 8. e4 Nc6 9. Bb5 dxe4 10. Qxe4 Nf6',
      ),
    ).toBeNull();
  });

  it('ignores pawns and quiet moves', () => {
    expect(gave('1. e4 e5 2. f4')).toBeNull();
    expect(gave('1. e4 e5 2. Nf3')).toBeNull();
  });

  it('does not praise losing one of two forked pieces', () => {
    // The black pawn on d4 hits both knights; White can only save one.
    const fen = '4k3/8/8/8/3p4/2N1N3/8/4K3 w - - 0 1';
    expect(sacrificedPiece(fen, 'c3d5')).toBeNull();
  });

  it('returns null for a move that is not legal', () => {
    expect(sacrificedPiece(new Chess().fen(), 'e2e5')).toBeNull();
  });
});

describe('isEasyCapture', () => {
  it('is true for taking back and false for a capture that costs more', () => {
    const back = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6');
    expect(isEasyCapture(back.fen, back.uci)).toBe(true);
    const costly = lastMove(OPERA.slice(0, OPERA.indexOf(' Rxd7 14')));
    expect(isEasyCapture(costly.fen, costly.uci)).toBe(false);
    expect(isEasyCapture(new Chess().fen(), 'e2e4')).toBe(false);
  });
});
