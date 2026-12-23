import { Chess, type PieceSymbol } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { classifyMove } from '../analysis/classify';
import type { MoveClass, MoveRecord } from '../analysis/types';
import { shortReason } from '../components/play/scoresheetModel';
import type { AnalysisLine } from '../engine/types';
import { buildBestMoveAdvice, buildWarningExplanation } from './explain';
import { describeSwing, settleTrades, swingOfLine } from './material';
import { captureOutcome, headsForCenter, isDeveloping, rooksAreConnected } from './moveFacts';
import { detectPrimaryPattern } from './patterns';
import { detectGamePhase, generateStrategyPlan } from './strategy';
import { detectThreat } from './threats';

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

  it('are not named when the pinning piece can just be taken', () => {
    // Bg5 lines up with the queen behind the f6 knight, but the h6 pawn takes it.
    expect(
      detectPrimaryPattern({
        fenAfter: 'rnbqkb1r/pppp1pp1/4pn1p/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 4',
        color: 'b',
        opponentReplyUci: 'c1g5',
        flags: NO_FLAGS,
      }),
    ).not.toBe('pin');
  });

  it('still count when taking the pinning piece costs more than it wins', () => {
    // Bf1-b5 pins the queen on d7 to the king; the a4 pawn guards the bishop.
    expect(
      detectPrimaryPattern({
        fenAfter: '4k3/pp1q1ppp/8/8/P7/8/1P3PPP/4KB2 w - - 0 1',
        color: 'b',
        opponentReplyUci: 'f1b5',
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

describe('what a move does', () => {
  it('is only development from the starting square', () => {
    expect(isDeveloping({ piece: 'n', from: 'g8', color: 'b' })).toBe(true);
    expect(isDeveloping({ piece: 'n', from: 'c3', color: 'w' })).toBe(false);
    expect(isDeveloping({ piece: 'n', from: 'f1', color: 'w' })).toBe(false);
    expect(isDeveloping({ piece: 'r', from: 'a1', color: 'w' })).toBe(false);
  });

  it('tells a won piece from a trade and from taking back', () => {
    const taken = { from: 'd3', to: 'e4' };
    const loose = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4';
    const guarded = 'rnbqkb1r/ppp2ppp/8/3pp3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4';
    expect(captureOutcome({ fenBefore: loose, ...taken }, null)).toBe('won');
    expect(captureOutcome({ fenBefore: guarded, ...taken }, null)).toBe('traded');
    expect(captureOutcome({ fenBefore: loose, ...taken }, null, { to: 'e4', captured: 'p' })).toBe('took-back');
    // The knight is loose, but so is White's queen on h5 once the bishop has left.
    const swap = 'rnbqkb2/pppp1p1p/6p1/4p2Q/4n3/3B4/PPPP1PPP/RNB1K1NR w KQq - 0 6';
    expect(captureOutcome({ fenBefore: swap, ...taken }, 'g6h5')).toBe('traded');
  });

  it('knows an en passant capture', () => {
    const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
    expect(captureOutcome({ fenBefore: fen, from: 'e5', to: 'd6' }, null)).toBe('won');
  });

  it('connects rooks only when nothing stands between them', () => {
    expect(rooksAreConnected('4k3/8/8/8/8/8/8/R4RK1 b - - 0 1', 'w')).toBe(true);
    expect(rooksAreConnected('4k3/8/8/8/8/8/8/RN3RK1 b - - 0 1', 'w')).toBe(false);
  });

  it('knows which way the centre is', () => {
    expect(headsForCenter('g1', 'f2')).toBe(true);
    expect(headsForCenter('f2', 'g1')).toBe(false);
    expect(headsForCenter('e4', 'd5')).toBe(false);
  });
});

describe('material won by a line', () => {
  const fen = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4';
  it('counts nothing that the same line gives back', () => {
    expect(describeSwing(swingOfLine(fen, ['d3e4'], 'w'))).toBe('wins a knight');
    // ...d5 and ...dxe4 get the piece back.
    expect(describeSwing(swingOfLine(fen, ['d3e4', 'd7d5', 'g1f3', 'd5e4'], 'w'))).toBeNull();
  });
});

describe('hints', () => {
  const reasons = (fen: string, lines: AnalysisLine[], player: 'w' | 'b' = 'w') =>
    buildBestMoveAdvice({ fen, playerColor: player, lines, threat: null, style: 'simple' })!.reasons.join('; ');

  it('call a file open only without pawns, and only when the rook gets there', () => {
    const fen = '6k1/3p1ppp/8/8/8/8/5PPP/R4RK1 w - - 0 1';
    expect(reasons(fen, [line('f1d1', 0)])).toContain('half-open d-file');
    expect(reasons(fen, [line('f1c1', 0)])).toContain('the open c-file');
    expect(reasons(fen, [line('a1a7', 0)])).not.toContain('file');
  });

  it('do not promise a solid position in a lost one', () => {
    const fen = '6k1/5ppp/8/8/8/8/q4PPP/6K1 w - - 0 1';
    expect(reasons(fen, [line('h2h3', -900), line('g2g3', -910)])).toBe('makes it hardest for your opponent');
    expect(reasons(fen, [line('h2h3', -200), line('g2g3', -900)])).toContain('toughest fight');
  });

  it('say a move keeps the advantage only when the others lose it', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/1Q4K1 w - - 0 1';
    expect(reasons(fen, [line('h2h3', 900), line('g2g3', 20)])).toContain('keeps your advantage');
    expect(reasons(fen, [line('h2h3', 900), line('g2g3', 200)])).toContain('clearly the strongest');
  });
});

describe('threats', () => {
  it('are not made of a capture that wins nothing', () => {
    // Black to pass: Bxc6 only trades a bishop for a guarded knight.
    const fen = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 4';
    const trade = detectThreat(fen, [line('b5c6', 200), line('a2a3', 0)]);
    expect(trade.kind).not.toBe('capture');
    expect(trade.summary).not.toContain('can be captured');
  });
});

describe('a slip in words', () => {
  const headline = (moveClass: MoveClass, before: number, after: number, flags = {}) =>
    buildWarningExplanation({
      record: {
        class: moveClass,
        evalBeforeCp: before,
        evalAfterCp: after,
        bestMoveUci: 'g1f3',
        bestMoveSan: 'Nf3',
        fenBefore: new Chess().fen(),
        color: 'w',
        topLines: [],
        flags: { hungPiece: false, missedMate: false, allowedMate: false, missedOpportunity: false, ...flags },
      } as unknown as MoveRecord,
      opponentReplySan: null,
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: null,
      pattern: null,
      style: 'simple',
    }).headline;

  it('never calls a good move a blunder, and never counts a mate in pawns', () => {
    expect(headline('good', 900, 700, { missedOpportunity: true })).toBe('There was something stronger here');
    expect(headline('mistake', -100, -10000, { allowedMate: true })).toBe(
      'Mistake: this allows your opponent a forced checkmate',
    );
    expect(headline('blunder', 100, -4000)).toBe('Blunder! This gives the whole game away');
    expect(headline('mistake', 50, -120)).toBe('Mistake: you lost about 1.7 pawns of advantage');
  });
});
