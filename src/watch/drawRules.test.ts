import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import {
  checkMaxLengthDraw,
  checkStandardDraw,
  DEFAULT_WATCH_DRAW_RULES,
  evaluateGoingNowhereDraw,
  hasInsufficientMaterial,
  type AnalyzedPlyEval,
  type WatchDrawRulesSettings,
} from './drawRules';

describe('Standard draw rules for Watch matches', () => {
  it('always detects stalemate (cannot be disabled)', () => {
    const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    const allOff: WatchDrawRulesSettings = {
      threefoldRepetition: false,
      fiftyMoveRule: false,
      insufficientMaterial: false,
      goingNowhereDraw: false,
      goingNowhereSensitivity: 'normal',
      maxGameLengthMoves: 150,
    };
    const res = checkStandardDraw(chess, allOff);
    expect(res).not.toBeNull();
    expect(res?.reason).toBe('stalemate');
    expect(res?.shortLabel).toBe('Stalemate');
  });

  it('detects threefold repetition from move list and respects toggle', () => {
    const chess = new Chess();
    for (const san of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']) {
      chess.move(san);
    }
    const onRes = checkStandardDraw(chess, DEFAULT_WATCH_DRAW_RULES);
    expect(onRes?.reason).toBe('threefold');

    const offRes = checkStandardDraw(chess, {
      ...DEFAULT_WATCH_DRAW_RULES,
      threefoldRepetition: false,
    });
    expect(offRes).toBeNull();
  });

  it('detects fifty-move rule at halfmove clock 100 and respects toggle', () => {
    const chess = new Chess('8/8/4k3/8/8/8/4KR2/8 w - - 100 70');
    const onRes = checkStandardDraw(chess, DEFAULT_WATCH_DRAW_RULES);
    expect(onRes?.reason).toBe('fifty-move');

    const offRes = checkStandardDraw(chess, {
      ...DEFAULT_WATCH_DRAW_RULES,
      fiftyMoveRule: false,
    });
    expect(offRes).toBeNull();
  });

  it('detects insufficient material: K vs K, K+B vs K, K+N vs K, and same-color bishops', () => {
    const kvsk = new Chess('8/8/4k3/8/8/8/4K3/8 w - - 0 1');
    expect(checkStandardDraw(kvsk, DEFAULT_WATCH_DRAW_RULES)?.reason).toBe(
      'insufficient-material',
    );

    const kbvsk = new Chess('8/8/4k3/8/8/8/4KB2/8 w - - 0 1');
    expect(hasInsufficientMaterial(kbvsk)).toBe(true);

    const knvsk = new Chess('8/8/4k3/8/8/8/4KN2/8 w - - 0 1');
    expect(hasInsufficientMaterial(knvsk)).toBe(true);

    // f2 (5+1=6 even) and d5 (3+4=7 odd) -> Wait: f2 is (5+1)=6, d4 is (3+3)=6 (same color!)
    const sameColorBishops = new Chess('8/8/4k3/8/3b4/8/4KB2/8 w - - 0 1');
    expect(hasInsufficientMaterial(sameColorBishops)).toBe(true);

    // f2 (5+1=6) and e5 (4+4=8 same); f2 (6) and d5 (7 opposite color)
    const oppColorBishops = new Chess('8/8/4k3/3b4/8/8/4KB2/8 w - - 0 1');
    expect(hasInsufficientMaterial(oppColorBishops)).toBe(false);

    // Toggle off
    expect(
      checkStandardDraw(kvsk, {
        ...DEFAULT_WATCH_DRAW_RULES,
        insufficientMaterial: false,
      }),
    ).toBeNull();
  });

  it('checks configurable max game length draw (50-300 moves)', () => {
    const customSettings = {
      ...DEFAULT_WATCH_DRAW_RULES,
      maxGameLengthMoves: 60,
    };
    expect(checkMaxLengthDraw(119, customSettings)).toBeNull();
    const res = checkMaxLengthDraw(120, customSettings);
    expect(res?.reason).toBe('move-limit');
    expect(res?.detailText).toBe('Draw: move limit reached');
  });
});

describe('"Going nowhere" draw by agreement rule', () => {
  function makeQuietHistory(totalPlies: number) {
    return Array.from({ length: totalPlies }, (_, idx) => ({
      ply: idx + 1,
      moveNumber: Math.floor(idx / 2) + 1,
      piece: 'n' as const,
      captured: undefined,
    }));
  }

  function makeEvalMap(
    entries: Array<[number, number | null, number | null]>,
  ): Map<number, AnalyzedPlyEval> {
    const map = new Map<number, AnalyzedPlyEval>();
    for (const [ply, cp, mate] of entries) {
      map.set(ply, { ply, whiteCp: cp, whiteMate: mate });
    }
    return map;
  }

  it('supports Quick (8), Normal (12), and Patient (20) sensitivity levels after move 30', () => {
    const history = makeQuietHistory(80); // move 40, all quiet
    const evalEntries: Array<[number, number, null]> = history.map((m) => [
      m.ply,
      10,
      null,
    ]);
    // Put a big eval spike early so only the last N full moves are level
    const buildWithTrailingLevel = (trailingFullMoves: number) => {
      const trailingPlies = trailingFullMoves * 2;
      const modified = evalEntries.map(([ply, cp, mate]): [number, number, null] =>
        ply <= history.length - trailingPlies ? [ply, 90, null] : [ply, cp, mate],
      );
      return makeEvalMap(modified);
    };

    const quickSettings: WatchDrawRulesSettings = {
      ...DEFAULT_WATCH_DRAW_RULES,
      goingNowhereSensitivity: 'quick',
    };
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: buildWithTrailingLevel(7),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 24 41',
        settings: quickSettings,
      }).isDraw,
    ).toBe(false);
    const quickHit = evaluateGoingNowhereDraw({
      history,
      analyzedByPly: buildWithTrailingLevel(8),
      currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 24 41',
      settings: quickSettings,
    });
    expect(quickHit.isDraw).toBe(true);
    expect(quickHit.drawResult?.reason).toBe('agreement');
    expect(quickHit.drawResult?.detailText).toBe(
      'Draw by agreement: the position was equal and neither side was making progress.',
    );

    // Normal requires 12 full moves
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: buildWithTrailingLevel(11),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 24 41',
        settings: DEFAULT_WATCH_DRAW_RULES,
      }).isDraw,
    ).toBe(false);
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: buildWithTrailingLevel(12),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 24 41',
        settings: DEFAULT_WATCH_DRAW_RULES,
      }).isDraw,
    ).toBe(true);

    // Patient requires 20 full moves
    const patientSettings: WatchDrawRulesSettings = {
      ...DEFAULT_WATCH_DRAW_RULES,
      goingNowhereSensitivity: 'patient',
    };
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: buildWithTrailingLevel(19),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 40 41',
        settings: patientSettings,
      }).isDraw,
    ).toBe(false);
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: buildWithTrailingLevel(20),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 40 41',
        settings: patientSettings,
      }).isDraw,
    ).toBe(true);
  });

  it('resets the counter whenever eval exceeds +0.5 or drops below -0.5', () => {
    const history = makeQuietHistory(70);
    const entries: Array<[number, number, null]> = history.map((m) => [
      m.ply,
      m.ply === 60 ? 65 : 5, // +0.65 pawn spike at ply 60 resets counter
      null,
    ]);
    const res = evaluateGoingNowhereDraw({
      history,
      analyzedByPly: makeEvalMap(entries),
      currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 30 36',
      settings: {
        ...DEFAULT_WATCH_DRAW_RULES,
        goingNowhereSensitivity: 'quick',
      },
    });
    // Only plies 61..70 (10 plies = 5 full moves) accumulated after reset -> < 8
    expect(res.levelFullMoves).toBe(5);
    expect(res.isDraw).toBe(false);
  });

  it('does NOT count lagging (unanalyzed) moves and never triggers before move 30 or after recent capture/pawn move', () => {
    const history = makeQuietHistory(70);
    // Only 10 plies (5 full moves) analyzed, remaining 60 plies are lagging/missing
    const laggingMap = makeEvalMap(
      history.slice(0, 10).map((m) => [m.ply, 0, null]),
    );
    const laggingRes = evaluateGoingNowhereDraw({
      history,
      analyzedByPly: laggingMap,
      currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 30 36',
      settings: {
        ...DEFAULT_WATCH_DRAW_RULES,
        goingNowhereSensitivity: 'quick',
      },
    });
    expect(laggingRes.levelFullMoves).toBe(5);
    expect(laggingRes.isDraw).toBe(false);

    // Recent pawn move at ply 65 (only 5 quiet plies < 20)
    const withPawnPush = history.map((m) =>
      m.ply === 65 ? { ...m, piece: 'p' as const } : m,
    );
    const fullMap = makeEvalMap(history.map((m) => [m.ply, 0, null]));
    expect(
      evaluateGoingNowhereDraw({
        history: withPawnPush,
        analyzedByPly: fullMap,
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 5 36',
        settings: {
          ...DEFAULT_WATCH_DRAW_RULES,
          goingNowhereSensitivity: 'quick',
        },
      }).isDraw,
    ).toBe(false);

    // Before move 30 (only 50 plies = move 25)
    const earlyHistory = makeQuietHistory(50);
    expect(
      evaluateGoingNowhereDraw({
        history: earlyHistory,
        analyzedByPly: makeEvalMap(earlyHistory.map((m) => [m.ply, 0, null])),
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 30 25',
        settings: {
          ...DEFAULT_WATCH_DRAW_RULES,
          goingNowhereSensitivity: 'quick',
        },
      }).isDraw,
    ).toBe(false);
  });

  it('never triggers when turned OFF or in a one-sided match', () => {
    const history = makeQuietHistory(80);
    const levelMap = makeEvalMap(history.map((m) => [m.ply, 0, null]));
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: levelMap,
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 40 41',
        settings: { ...DEFAULT_WATCH_DRAW_RULES, goingNowhereDraw: false },
      }).isDraw,
    ).toBe(false);

    const oneSidedMap = makeEvalMap(history.map((m) => [m.ply, 240, null]));
    expect(
      evaluateGoingNowhereDraw({
        history,
        analyzedByPly: oneSidedMap,
        currentFen: '8/8/4k3/8/8/8/4KR2/8 w - - 40 41',
        settings: {
          ...DEFAULT_WATCH_DRAW_RULES,
          goingNowhereSensitivity: 'quick',
        },
      }).isDraw,
    ).toBe(false);
  });
});
