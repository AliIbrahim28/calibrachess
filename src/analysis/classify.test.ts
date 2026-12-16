import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { classifyMove, MATE_CP, winPct } from './classify';

function playSequence(moves: string[]): { fenBefore: string; fenAfter: string; san: string; uci: string } {
  const chess = new Chess();
  for (let i = 0; i < moves.length - 1; i += 1) {
    chess.move(moves[i]);
  }
  const fenBefore = chess.fen();
  const last = chess.move(moves[moves.length - 1]);
  const fenAfter = chess.fen();
  return {
    fenBefore,
    fenAfter,
    san: last.san,
    uci: `${last.from}${last.to}${last.promotion ?? ''}`,
  };
}

describe('winPct', () => {
  it('returns 50% for an equal position (0 cp)', () => {
    expect(winPct(0)).toBeCloseTo(50, 5);
  });

  it('is symmetric around 50% and monotonic with centipawns', () => {
    const plus200 = winPct(200);
    const minus200 = winPct(-200);
    expect(plus200).toBeGreaterThan(65);
    expect(plus200).toBeLessThan(70);
    expect(plus200 + minus200).toBeCloseTo(100, 5);
    expect(winPct(MATE_CP)).toBeCloseTo(100, 5);
    expect(winPct(-MATE_CP)).toBeCloseTo(0, 5);
  });
});

describe('classifyMove', () => {
  it('classifies playing the engine top move as best (or great on only-move)', () => {
    const { fenBefore, fenAfter, san, uci } = playSequence(['e4']);

    const bestResult = classifyMove({
      ply: 1,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'e2e4', cp: 35, mate: null, pv: ['e2e4', 'e7e5', 'g1f3'] },
        { move: 'd2d4', cp: 30, mate: null, pv: ['d2d4', 'd7d5'] },
      ],
      linesAfter: [{ move: 'e7e5', cp: -20, mate: null, pv: ['e7e5'] }],
    });

    expect(bestResult).not.toBeNull();
    expect(bestResult!.class).toBe('best');
    expect(bestResult!.winPctLoss).toBe(0);
    expect(bestResult!.bestMoveSan).toBe('e4');
    expect(bestResult!.bestLineSan).toEqual(['e4', 'e5', 'Nf3']);

    // Same top move when 2nd best is >= 15 win% worse -> "great"
    const greatResult = classifyMove({
      ply: 15,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'e2e4', cp: 200, mate: null, pv: ['e2e4', 'e7e5'] },
        { move: 'd2d4', cp: -50, mate: null, pv: ['d2d4', 'd7d5'] },
      ],
      linesAfter: [{ move: 'e7e5', cp: -200, mate: null, pv: ['e7e5'] }],
    });

    expect(greatResult!.class).toBe('great');
  });

  it('classifies an inaccuracy after the opening phase (5 <= winPctLoss < 10)', () => {
    // Move 7 for White (ply 13) so opening leniency does not apply.
    const { fenBefore, fenAfter, san, uci } = playSequence([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
      'Bb5',
      'a6',
      'Ba4',
      'Nf6',
      'O-O',
      'Be7',
      'Re1',
      'b5',
      'Bb3',
    ]);

    const result = classifyMove({
      ply: 13,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'c2c3', cp: 50, mate: null, pv: ['c2c3', 'd7d6'] },
      ],
      // Opponent's perspective is +35 => mover's evalAfterCp is -35 (cpLoss 85 => ~7.8% win loss)
      linesAfter: [{ move: 'd7d6', cp: 35, mate: null, pv: ['d7d6'] }],
    });

    expect(result).not.toBeNull();
    expect(result!.winPctLoss).toBeGreaterThanOrEqual(5);
    expect(result!.winPctLoss).toBeLessThan(10);
    expect(result!.class).toBe('inaccuracy');
  });

  it('classifies hanging a queen to a pawn as a blunder with hungPiece flag', () => {
    // White hangs the Queen on d4 to Black's c5 pawn? Simpler: 1. e4 d5 2. Qh5? No: 1. e4 e5 2. Qg4 d5 3. Qg5?? -> Qxg5, or 1. e4 d5 2. Qf3 dxe4 -> let's play 1. e4 d5 2. Qh5? No: 1. d4 e5 2. Qd3?? -> 1. e4 e5 2. Qh5 g6 3. Qxe5+ ...
    // Exact queen hung to pawn: 1. e4 e6 2. Qh5 d5 3. Qe5? Let's use 1. e4 d5 2. Qf3 (still safe) -> 1. e4 e5 2. Qf3 d6 3. Qg4 -> Black plays c8xg4 (bishop, value 9).
    // Queen hung directly to a pawn: 1. e4 c5 2. Qh5 b6 3. Qd5 -> safe; 1. e4 d6 2. Qh5 c6 3. Qg4 -> Bxg4; 1. e4 c6 2. Qh5 d5 3. Qg5 dxe4?
    // Even simpler: 1. e4 h6 2. Qh5 g6 3. Qg4 -> safe; 1. e4 g6 2. Qf3 f6 3. Qg4 -> safe; 1. e4 d5 2. Qg4 Bxg4!
    // Exact pawn capture of queen: 1. e4 e6 2. Qf3 d5 3. Qg4 dxe4 -> pawn on d5 doesn't take g4; pawn on e6 takes f5! So 1. e4 e6 2. Qh5 Nf6 3. Qf5 exf5!
    const { fenBefore, fenAfter, san, uci } = playSequence([
      'e4',
      'e6',
      'Qh5',
      'Nf6',
      'Qf5',
    ]);

    const result = classifyMove({
      ply: 5,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'h5e5', cp: 0, mate: null, pv: ['h5e5', 'b8c6'] },
      ],
      linesAfter: [
        { move: 'e6f5', cp: 850, mate: null, pv: ['e6f5', 'e4f5'] },
      ],
    });

    expect(result).not.toBeNull();
    expect(result!.class).toBe('blunder');
    expect(result!.flags.hungPiece).toBe(true);
    expect(result!.winPctLoss).toBeGreaterThanOrEqual(20);
  });

  it('classifies a missed forced mate as a blunder with missedMate and missedOpportunity flags', () => {
    // White has Scholar's Mate Qxf7#, plays a3 instead
    const { fenBefore, fenAfter, san, uci } = playSequence([
      'e4',
      'e5',
      'Bc4',
      'Nc6',
      'Qh5',
      'Nf6',
      'a3',
    ]);

    const result = classifyMove({
      ply: 7,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'h5f7', cp: null, mate: 1, pv: ['h5f7'] },
        { move: 'g1f3', cp: 20, mate: null, pv: ['g1f3'] },
      ],
      linesAfter: [{ move: 'f6h5', cp: 600, mate: null, pv: ['f6h5'] }],
    });

    expect(result).not.toBeNull();
    expect(result!.class).toBe('blunder');
    expect(result!.flags.missedMate).toBe(true);
    expect(result!.flags.missedOpportunity).toBe(true);
  });

  it('classifies allowing Fool\'s Mate (1. f3 e5 2. g4) as a blunder with allowedMate', () => {
    const { fenBefore, fenAfter, san, uci } = playSequence(['f3', 'e5', 'g4']);

    const result = classifyMove({
      ply: 3,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'e2e4', cp: -60, mate: null, pv: ['e2e4', 'g8f6'] },
      ],
      linesAfter: [{ move: 'd8h4', cp: null, mate: 1, pv: ['d8h4'] }],
    });

    expect(result).not.toBeNull();
    expect(result!.class).toBe('blunder');
    expect(result!.flags.allowedMate).toBe(true);
  });

  it('applies opening leniency for inaccuracy/mistake in the first 6 moves unless winPctLoss >= 20', () => {
    const { fenBefore, fenAfter, san, uci } = playSequence(['e4', 'e5', 'a3']);

    const result = classifyMove({
      ply: 3,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [
        { move: 'g1f3', cp: 40, mate: null, pv: ['g1f3', 'b8c6'] },
      ],
      // Opponent's perspective +60 => mover -60 (cpLoss 100, winPctLoss ~9.2% < 20)
      linesAfter: [{ move: 'g8f6', cp: 60, mate: null, pv: ['g8f6'] }],
    });

    expect(result).not.toBeNull();
    expect(result!.class).toBe('good');
  });

  it('marks moves in already decided positions (> +800 or < -800 cp) as good', () => {
    const { fenBefore, fenAfter, san, uci } = playSequence(['a3']);

    const result = classifyMove({
      ply: 21,
      san,
      uci,
      color: 'w',
      fenBefore,
      fenAfter,
      linesBefore: [{ move: 'e2e4', cp: 1200, mate: null, pv: ['e2e4'] }],
      linesAfter: [{ move: 'e7e5', cp: -950, mate: null, pv: ['e7e5'] }],
    });

    expect(result).not.toBeNull();
    expect(result!.class).toBe('good');
  });
});
