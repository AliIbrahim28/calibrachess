import { describe, expect, it } from 'vitest';
import { computeMoveAccuracy, buildWarningExplanation } from './explain';
import {
  detectBackRankWeakness,
  detectFork,
  findPinsAndSkewers,
  findLoosePieces,
} from './patterns';
import { detectGamePhase, generateStrategyPlan } from './strategy';
import { buildNullMoveFen, detectThreat } from './threats';

describe('threat detection', () => {
  it('swaps side to move and clears en-passant in buildNullMoveFen', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2';
    expect(buildNullMoveFen(fen)).toBe(
      'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2',
    );
  });

  it('skips null-move FEN when side to move is in check', () => {
    // White king on e1 is in check from Black queen on h4
    const inCheckFen =
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    expect(buildNullMoveFen(inCheckFen)).toBeNull();
  });

  it('detects a capture threat on an undefended piece', () => {
    // White knight on e5 is undefended and attacked by Black knight on c6
    const fen =
      'r1bqkbnr/pppp1ppp/2n5/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 1 3';
    const threat = detectThreat(fen, [
      { move: 'c6e5', cp: 320, mate: null, pv: ['c6e5', 'd2d4'] },
      { move: 'g8f6', cp: 20, mate: null, pv: ['g8f6'] },
    ]);

    expect(threat.hasThreat).toBe(true);
    expect(threat.kind).toBe('capture');
    expect(threat.targetPiece).toBe('n');
    expect(threat.targetSquare).toBe('e5');
    expect(threat.from).toBe('c6');
    expect(threat.to).toBe('e5');
    expect(threat.summary).toContain('knight on e5');
    expect(threat.summary).toContain('Nxe5');
  });

  it('detects a mate threat on null-move analysis', () => {
    // White played 1. f3 e5 2. a3 (Black threatens Qh4#) — let's use White to move where Black has Qh4# if given a free move
    const fen =
      'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR w KQkq - 0 3';
    const threat = detectThreat(fen, [
      { move: 'd8h4', cp: null, mate: 1, pv: ['d8h4'] },
    ]);

    expect(threat.hasThreat).toBe(true);
    expect(threat.kind).toBe('mate');
    expect(threat.mateIn).toBe(1);
    expect(threat.summary).toContain('checkmate in 1');
  });

  it('reports no immediate threat in a quiet opening position', () => {
    const startFen =
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const threat = detectThreat(startFen, [
      { move: 'e7e5', cp: 25, mate: null, pv: ['e7e5'] },
      { move: 'd7d5', cp: 20, mate: null, pv: ['d7d5'] },
    ]);

    expect(threat.hasThreat).toBe(false);
    expect(threat.summary).toBe('No immediate threat from your opponent');
  });
});

describe('phase detection & strategy', () => {
  it('classifies starting position as opening and flags uncastled king + undeveloped minors', () => {
    const startFen =
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(detectGamePhase(startFen)).toBe('opening');

    const plan = generateStrategyPlan(startFen, 'w', 20);
    expect(plan.phase).toBe('opening');
    expect(plan.tips.some((t) => t.text.includes('castled'))).toBe(true);
    expect(plan.evalTip.text).toContain('equal');
  });

  it('classifies queenless / low-material positions as endgame', () => {
    const queenlessFen = '4k3/pp3ppp/8/8/8/8/PP3PPP/4K2R w K - 0 18';
    expect(detectGamePhase(queenlessFen)).toBe('endgame');

    const plan = generateStrategyPlan(queenlessFen, 'w', 450);
    expect(plan.phase).toBe('endgame');
    expect(plan.tips.some((t) => t.text.toLowerCase().includes('king'))).toBe(
      true,
    );
    expect(plan.evalTip.text).toContain('ahead');
  });

  it('classifies full-material move 14 position as middlegame', () => {
    const midFen =
      'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 14';
    expect(detectGamePhase(midFen)).toBe('middlegame');
  });
});

describe('pattern detection', () => {
  it('detects a royal knight fork', () => {
    // White knight on c7 forks Black king on e8 and Black rook on a8
    const forkFen = 'r3k3/2N5/8/8/8/8/8/4K3 b q - 1 1';
    const fork = detectFork(forkFen, 'c7', 'w');
    expect(fork.isFork).toBe(true);
    expect(fork.targets.map((t) => t.square).sort()).toEqual(['a8', 'e8']);
  });

  it('detects a pin along a file/diagonal', () => {
    // White bishop on b5 pins Black knight on d7 to Black king on e8
    const pinFen = '4k3/3n4/8/1B6/8/8/8/4K3 b - - 0 1';
    const [pin] = findPinsAndSkewers(pinFen, 'w');
    expect(pin).toBeDefined();
    expect(pin!.type).toBe('pin');
    expect(pin!.front).toBe('d7');
    expect(pin!.back).toBe('e8');
  });

  it('detects a back-rank weakness', () => {
    const backRankFen = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 25';
    expect(detectBackRankWeakness(backRankFen, 'w')).toBe(true);

    // With luft (h3), no back-rank weakness
    const luftFen = '3r2k1/5ppp/8/8/8/7P/5PP1/6K1 w - - 0 25';
    expect(detectBackRankWeakness(luftFen, 'w')).toBe(false);
  });

  it('finds undefended loose pieces', () => {
    const fen = '4k3/8/8/4n3/8/8/8/4K2R w - - 0 20';
    const looseBlack = findLoosePieces(fen, 'b');
    expect(looseBlack).toHaveLength(1);
    expect(looseBlack[0].square).toBe('e5');
  });
});

describe('accuracy & warning explanations', () => {
  it('computes accuracy formula clamped 0..100', () => {
    expect(computeMoveAccuracy(0)).toBeCloseTo(100, 1);
    expect(computeMoveAccuracy(10)).toBeGreaterThan(60);
    expect(computeMoveAccuracy(10)).toBeLessThan(70);
    expect(computeMoveAccuracy(100)).toBe(0);
  });

  it('formats Simple vs Detailed warning explanations with pattern', () => {
    const baseRecord = {
      ply: 5,
      san: 'Qg6',
      uci: 'h5g6',
      color: 'w' as const,
      fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3',
      fenAfter: 'r1bqkbnr/pppp1ppp/2n3Q1/4p3/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 3 3',
      evalBeforeCp: -20,
      evalAfterCp: -920,
      bestMoveUci: 'f1c4',
      bestMoveSan: 'Bc4',
      bestLineSan: ['Bc4', 'g6', 'Qf3'],
      winPctBefore: 48,
      winPctAfter: 3,
      winPctLoss: 45,
      cpLoss: 900,
      class: 'blunder' as const,
      flags: {
        hungPiece: true,
        missedMate: false,
        allowedMate: false,
        missedOpportunity: false,
      },
      topLines: [],
      opponentReplyUci: 'h7g6',
      mateBefore: null,
      mateAfter: null,
    };

    const simple = buildWarningExplanation({
      record: baseRecord,
      opponentReplySan: 'hxg6',
      opponentReplyTargetPiece: 'q',
      opponentReplyTargetSquare: 'g6',
      pattern: 'loose-piece',
      style: 'simple',
    });
    expect(simple.body).toContain('queen on g6');
    expect(simple.patternLabel).toBeNull();
    expect(simple.nextTimeTip).toBeNull();

    const detailed = buildWarningExplanation({
      record: baseRecord,
      opponentReplySan: 'hxg6',
      opponentReplyTargetPiece: 'q',
      opponentReplyTargetSquare: 'g6',
      pattern: 'loose-piece',
      style: 'detailed',
    });
    expect(detailed.patternLabel).toBe('Loose piece');
    expect(detailed.nextTimeTip).not.toBeNull();
  });
});
