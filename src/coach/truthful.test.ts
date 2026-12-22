import { Chess, type PieceSymbol } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { classifyMove } from '../analysis/classify';
import { shortReason } from '../components/play/scoresheetModel';
import type { AnalysisLine } from '../engine/types';
import { buildBestMoveAdvice, buildWarningExplanation } from './explain';
import { describeSwing, settleTrades } from './material';
import { detectPrimaryPattern } from './patterns';
import { detectGamePhase, generateStrategyPlan } from './strategy';

/** Things the coach used to say that were not true (review, Dec 2026). */

const line = (move: string, cp: number | null, pv = [move], mate: number | null = null): AnalysisLine => ({
  move,
  cp,
  mate,
  pv,
});

describe('line summary', () => {
  const fen = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N2N2/PP3PPP/R1B2RK1 w - - 0 12';
  const summary = (cp: number) =>
    buildBestMoveAdvice({
      fen,
      playerColor: 'w',
      lines: [line('c1e3', cp), line('a2a3', cp - 20)],
      threat: null,
      style: 'simple',
    })?.lineSummary;

  it('says who is better, and only calls a level game level', () => {
    expect(summary(-760)).toBe('This line leaves Black winning (-7.6).');
    expect(summary(640)).toBe('This line leaves White winning (+6.4).');
    expect(summary(90)).toBe('This line leaves White slightly better (+0.9).');
    expect(summary(-10)).toBe('This line keeps the game level (-0.1).');
  });
});

describe('material words', () => {
  const words = (won: string, lost = '') =>
    describeSwing(settleTrades([...won] as PieceSymbol[], [...lost] as PieceSymbol[]));

  it('names what was really won', () => {
    expect(words('pp')).toBe('wins two pawns');
    expect(words('r', 'b')).toBe('wins the exchange');
    expect(words('rb')).toBe('wins a rook and a bishop');
    expect(words('q', 'r')).toBe('wins a queen for a rook');
    expect(words('qp', 'q')).toBe('wins a pawn');
  });

  it('says nothing about an even trade or a loss', () => {
    expect(words('n', 'b')).toBeNull();
    expect(words('p', 'n')).toBeNull();
    expect(words('')).toBeNull();
  });
});

describe('game phase', () => {
  it('is not an endgame just because the queens came off early', () => {
    const game = new Chess();
    for (const san of ['d4', 'd5', 'c4', 'dxc4', 'e4', 'e5', 'Nf3', 'exd4', 'Qxd4', 'Qxd4', 'Nxd4']) {
      game.move(san);
    }
    expect(detectGamePhase(game.fen())).toBe('opening');
    const advice = generateStrategyPlan(game.fen(), 'b', 0).tips.map((tip) => tip.text).join(' ');
    expect(advice).not.toContain('Activate your king');
  });

  it('still sends the king out in a real endgame', () => {
    const tips = generateStrategyPlan('8/5pk1/6p1/8/8/6P1/5P2/6K1 w - - 0 40', 'w', 0).tips;
    expect(tips[0].text).toContain('Activate your king');
  });

  it('keeps the king home while the opponent has a queen', () => {
    const tips = generateStrategyPlan('3q2k1/5p2/6p1/8/8/6P1/5P2/3Q2K1 w - - 0 40', 'w', 0).tips;
    expect(tips.some((tip) => tip.text.includes('Activate your king'))).toBe(false);
  });
});

describe('pins', () => {
  const NO_FLAGS = { allowedMate: false, missedMate: false, hungPiece: false };

  it('are not blamed when the reply has nothing to do with them', () => {
    // White's bishop on g5 pins the f6 knight to the queen; the reply is h3.
    expect(
      detectPrimaryPattern({
        fenAfter: 'rnbqkb1r/ppp1pppp/5n2/3p2B1/3P4/2N5/PPP1PPPP/R2QKBNR w KQkq - 4 4',
        color: 'b',
        opponentReplyUci: 'h2h3',
        flags: NO_FLAGS,
      }),
    ).not.toBe('pin');
  });

  it('are named when the reply makes them', () => {
    // 1...Bb4 pins the c3 knight to the king.
    expect(
      detectPrimaryPattern({
        fenAfter: 'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/2N5/PP2PPPP/R1BQKBNR b KQkq - 2 3',
        color: 'w',
        opponentReplyUci: 'f8b4',
        flags: NO_FLAGS,
      }),
    ).toBe('pin');
  });
});

describe('a missed mate', () => {
  const missed = (cpAfterForOpponent: number) =>
    classifyMove({
      ply: 61,
      san: 'Kh2',
      uci: 'g1h2',
      color: 'w',
      fenBefore: '6k1/5ppp/8/8/8/7P/5PP1/QR4K1 w - - 0 31',
      fenAfter: '6k1/5ppp/8/8/8/7P/5PPK/QR6 b - - 1 31',
      linesBefore: [line('a1a8', null, ['a1a8'], 12), line('b1b8', 900)],
      linesAfter: [line('g8f8', cpAfterForOpponent)],
    })!;

  it('is not a blunder while still winning easily, but is mentioned', () => {
    const record = missed(-1200);
    expect(record.class).toBe('good');
    expect(shortReason(record)).toBe('there was a mate here');
  });

  it('is a blunder when it throws the win away, without a made-up pawn count', () => {
    const record = missed(0);
    expect(record.class).toBe('blunder');
    const text = buildWarningExplanation({
      record,
      opponentReplySan: null,
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: null,
      pattern: null,
      style: 'simple',
    });
    expect(text.headline).toBe('Blunder! You missed a forced checkmate');
  });
});
