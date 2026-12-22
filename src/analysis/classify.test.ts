import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { classifyMove, MATE_CP, winPct } from './classify';
import { endedByRepetition } from './repetition';
import { markFor, withCurrentRating, type MoveRecord } from './types';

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

describe('ratings go by what the move cost', () => {
  const line = (move: string, cp: number | null, mate: number | null = null) => ({
    move,
    cp,
    mate,
    pv: [move],
  });
  const rate = (
    fen: string,
    uci: string,
    linesBefore: ReturnType<typeof line>[],
    reply: ReturnType<typeof line> | null,
    options: { ply?: number; drewByRepetition?: boolean; skipOpeningLeniency?: boolean } = {},
  ) => {
    const move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    return classifyMove({
      ply: 61,
      san: move.san,
      uci,
      color: move.color,
      fenBefore: move.before,
      fenAfter: move.after,
      linesBefore,
      linesAfter: reply ? [reply] : [],
      ...options,
    })!;
  };

  it("never calls the engine's own move a blunder", () => {
    const r = rate(
      '1k6/2P5/4p3/4P3/5p2/1p1R4/1P2K3/8 b - - 0 58',
      'b8b7',
      [line('b8b7', -1473), line('b8c8', null, -13)],
      line('c7c8q', null, 13),
    );
    expect(r.class).toBe('best');
    expect(r.flags.allowedMate).toBe(true);
  });

  it('lets a mate pass in a game that was already lost', () => {
    const r = rate(
      '5k2/7N/8/4P1Qp/5P2/p5P1/P1P3KP/8 b - - 6 63',
      'f8f7',
      [line('f8e8', -2773), line('f8f7', null, -3)],
      line('h7f6', null, 3),
    );
    expect(r.winPctLoss).toBeLessThan(1);
    expect(r.class).toBe('good');
  });

  it('does not call an even queen trade a hanging piece', () => {
    const r = rate(
      'rnbq1rk1/pppn1ppp/8/3QP3/1b2P3/P1N5/1PP1NPPP/R1B1KB1R b KQ - 0 7',
      'd7b6',
      [line('b4c5', -317), line('b4e7', -369)],
      line('d5d8', 607),
      { ply: 14 },
    );
    expect(r.flags.hungPiece).toBe(false);
    expect(r.class).toBe('mistake');
  });

  it('rates the first moves one step softer, unless told not to', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const lines = [line('f1b5', 40), line('d2d4', 35)];
    const at = (cp: number, strict = false) =>
      rate(fen, 'f3g1', lines, line('g8f6', cp), { ply: 5, skipOpeningLeniency: strict }).class;
    expect([at(50), at(50, true)]).toEqual(['good', 'inaccuracy']);
    expect([at(130), at(130, true)]).toEqual(['inaccuracy', 'mistake']);
    expect([at(400), at(400, true)]).toEqual(['blunder', 'blunder']);
  });

  it('counts a third repetition as the draw it is', () => {
    const fen = '8/5ppk/8/8/8/8/1Q3PPP/6K1 w - - 10 40';
    const winning = [line('b2b8', 900), line('b2c2', 850)];
    expect(rate(fen, 'b2b8', winning, null, { drewByRepetition: true }).class).toBe('blunder');
    expect(rate(fen, 'b2b8', winning, line('h7h6', -900)).class).toBe('best');
    // Saving a lost game that way is the best there was.
    const losing = [line('b2b8', -600), line('b2c2', -700)];
    const saved = rate(fen, 'b2b8', losing, null, { drewByRepetition: true });
    expect([saved.class, saved.winPctLoss]).toEqual(['best', 0]);
  });
});

describe('endedByRepetition', () => {
  const moves = (sans: string[]) => {
    const chess = new Chess();
    sans.forEach((san) => chess.move(san));
    return chess
      .history({ verbose: true })
      .map((move, i) => ({ ply: i + 1, fenBefore: move.before, fenAfter: move.after }));
  };
  const SHUFFLE = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];

  it('is true for the last move of a game that repeated three times', () => {
    const game = moves([...SHUFFLE, ...SHUFFLE]);
    expect(endedByRepetition(game, 8)).toBe(true);
    expect(endedByRepetition(game, 7)).toBe(false);
  });

  it('is false when the game went on', () => {
    expect(endedByRepetition(moves([...SHUFFLE, ...SHUFFLE, 'e4']), 8)).toBe(false);
    expect(endedByRepetition(moves(SHUFFLE), 4)).toBe(false);
  });
});

describe('the top of the scale', () => {
  const LEGAL = ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5'];
  const line = (move: string, cp: number | null, mate: number | null = null) => ({
    move,
    cp,
    mate,
    pv: [move],
  });
  const rate = (
    moves: string[],
    linesBefore: ReturnType<typeof line>[],
    replyCp: number | null,
    replyMate: number | null = null,
  ) => {
    const played = playSequence(moves);
    return classifyMove({
      ...played,
      ply: moves.length,
      color: moves.length % 2 === 1 ? 'w' : 'b',
      linesBefore,
      linesAfter: [line('g4d1', replyCp, replyMate)],
    })!;
  };

  it('is Brilliant to give up a piece when it works', () => {
    const r = rate(LEGAL, [line('f3e5', 220), line('h2h3', 60)], -220);
    expect(r.class).toBe('brilliant');
    expect(r.sacrificed).toBe('q');
  });

  it('is not Brilliant when the sacrifice loses, or when you were winning anyway', () => {
    expect(rate(LEGAL, [line('h2h3', 60), line('f3e5', -300)], 300).class).toBe('blunder');
    const easy = rate(LEGAL, [line('f3e5', 900), line('h2h3', 850)], -900);
    expect(easy.class).toBe('best');
    expect(easy.sacrificed).toBeUndefined();
  });

  it('is Best for the engine\'s own move and Excellent for one just as good', () => {
    const lines = [line('g1f3', 40), line('f1c4', 35)];
    expect(rate(['e4', 'e5', 'Nf3'], lines, -40).class).toBe('best');
    expect(rate(['e4', 'e5', 'Bc4'], lines, -35).class).toBe('excellent');
  });

  it('still tells good moves apart in a game that is already won', () => {
    const lines = [line('g1f3', 1500), line('f1c4', 1450)];
    expect(rate(['e4', 'e5', 'Nf3'], lines, -1500).class).toBe('best');
    expect(rate(['e4', 'e5', 'Bc4'], lines, -1450).class).toBe('excellent');
    // Still winning, but a lot was dropped on the way.
    expect(rate(['e4', 'e5', 'Nc3'], lines, -900).class).toBe('good');
  });

  it('never calls a missed mate Excellent', () => {
    const r = rate(['e4', 'e5', 'Nc3'], [line('g1f3', null, 3)], -2000);
    expect(r.flags.missedMate).toBe(true);
    expect(r.class).toBe('good');
  });

  it('keeps Great for moves you had to find, not for taking back a piece', () => {
    const lines = [line('d7c6', 0), line('a8b8', -350)];
    expect(rate(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6'], lines, 0).class).toBe('best');
    const quiet = [line('g1f3', 20), line('f1c4', -300)];
    expect(rate(['e4', 'e5', 'Nf3'], quiet, -20).class).toBe('great');
  });
});

describe('what a rating is shown as', () => {
  it('reads Book for a known opening move unless it went wrong', () => {
    expect(markFor({ ply: 3, class: 'best' }, 4)).toBe('book');
    expect(markFor({ ply: 3, class: 'mistake' }, 4)).toBe('mistake');
    expect(markFor({ ply: 5, class: 'best' }, 4)).toBe('best');
  });

  it('splits Best from Excellent in games saved before Excellent existed', () => {
    const saved = (uci: string, san = 'Nf3') =>
      ({ class: 'best', san, uci, bestMoveUci: 'g1f3' }) as MoveRecord;
    expect(withCurrentRating(saved('g1f3')).class).toBe('best');
    expect(withCurrentRating(saved('f1c4')).class).toBe('excellent');
    expect(withCurrentRating(saved('d1h5', 'Qxf7#')).class).toBe('best');
  });
});
