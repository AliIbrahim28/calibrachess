import { Chess } from 'chess.js';
import { describe, expect, it, vi } from 'vitest';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { buildWarningLesson } from '../coach/lessons';
import {
  BoundedLineCache,
  extendLineLazily,
  formatNumberedLine,
  SPOKEN_LINE_PREVIEW_PLIES,
  summarizeSpokenLine,
  truncateLineAtLimitAndTerminal,
} from '../coach/lineExtend';
import {
  clampMovesAhead,
  DEFAULT_COACH_SETTINGS,
  loadCoachSettings,
  MOVES_AHEAD_DEFAULT,
} from '../coach/types';
import type { AnalysisLine } from '../engine/types';
import type { SavedGame } from '../history/storage';
import { buildTryBetterHint, judgeTryBetterAttempt } from './tryBetter';
import {
  buildReviewMistakePlies,
  buildWalkthroughSteps,
  parseSavedGameMoves,
} from './walkthrough';

function buildSampleGame(): {
  savedGame: SavedGame;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
} {
  const chess = new Chess();
  const moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5', 'Bb5+', 'c6'];
  const historyMeta: {
    ply: number;
    san: string;
    uci: string;
    color: 'w' | 'b';
    fenBefore: string;
    fenAfter: string;
  }[] = [];

  moves.forEach((san, idx) => {
    const fenBefore = chess.fen();
    const mv = chess.move(san);
    historyMeta.push({
      ply: idx + 1,
      san: mv.san,
      uci: `${mv.from}${mv.to}${mv.promotion ?? ''}`,
      color: mv.color,
      fenBefore,
      fenAfter: chess.fen(),
    });
  });

  // Classify White's moves: ply 1 best, ply 3 good, ply 5 great, ply 7 inaccuracy, ply 9 blunder (turning point), ply 11 mistake
  const makeRec = (
    idx: number,
    cls: ClassifiedMoveRecord['class'],
    winBefore: number,
    winAfter: number,
    evalBefore: number,
    evalAfter: number,
    bestMoveUci?: string,
    bestMoveSan?: string,
    pv?: string[],
  ): ClassifiedMoveRecord => {
    const m = historyMeta[idx];
    return {
      ply: m.ply,
      san: m.san,
      uci: m.uci,
      color: m.color,
      fenBefore: m.fenBefore,
      fenAfter: m.fenAfter,
      evalBeforeCp: evalBefore,
      evalAfterCp: evalAfter,
      bestMoveUci: bestMoveUci ?? m.uci,
      bestMoveSan: bestMoveSan ?? m.san,
      bestLineSan: [bestMoveSan ?? m.san],
      winPctBefore: winBefore,
      winPctAfter: winAfter,
      winPctLoss: Math.max(0, winBefore - winAfter),
      cpLoss: Math.max(0, evalBefore - evalAfter),
      class: cls,
      flags: {
        hungPiece: cls === 'blunder',
        missedMate: false,
        allowedMate: false,
        missedOpportunity: false,
      },
      topLines: [
        {
          move: bestMoveUci ?? m.uci,
          cp: evalBefore,
          mate: null,
          pv: pv ?? [bestMoveUci ?? m.uci],
        },
        {
          move: 'd2d3',
          cp: evalBefore - 25,
          mate: null,
          pv: ['d2d3'],
        },
      ],
      opponentReplyUci: historyMeta[idx + 1]?.uci,
      mateBefore: null,
      mateAfter: null,
    };
  };

  const records: ClassifiedMoveRecord[] = [
    makeRec(0, 'best', 52, 52, 20, 20),
    makeRec(2, 'good', 52, 50, 20, 10),
    makeRec(4, 'great', 50, 56, 15, 45),
    makeRec(6, 'inaccuracy', 56, 48, 45, -10, 'd2d3', 'd3', ['d2d3', 'f8c5', 'e1g1', 'e8g8']),
    makeRec(8, 'blunder', 48, 22, -10, -280, 'c4b5', 'Bb5+', ['c4b5', 'c7c6', 'd5c6', 'b7c6', 'b5e2', 'h7h6']),
    makeRec(10, 'mistake', 22, 12, -280, -420, 'c4e2', 'Be2', ['c4e2', 'f6d5', 'g5f3']),
  ];

  const recordsByPly: Record<number, ClassifiedMoveRecord> = {};
  for (const r of records) {
    recordsByPly[r.ply] = r;
  }

  const savedGame: SavedGame = {
    id: 'test-game-1',
    dateIso: '2026-12-09T10:00:00.000Z',
    title: '',
    pgn: chess.pgn(),
    finalFen: chess.fen(),
    playerColor: 'w',
    skillLevel: 10,
    mode: 'coach',
    result: 'loss',
    outcome: 'resigned',
    resultMessage: 'You resigned',
    moveCount: 6,
    opening: 'Italian Game (Two Knights)',
    accuracy: 68,
    blunders: 1,
    mistakes: 1,
    inaccuracies: 1,
    takeBacks: 0,
    moveRecords: records,
  };

  return { savedGame, recordsByPly };
}

describe('Walkthrough ordering, Comment On filter, and Lesson Length', () => {
  it('orders steps from Intro -> moves/turning point -> Summary and filters cleanly by Comment On', () => {
    const { savedGame, recordsByPly } = buildSampleGame();
    const { history } = parseSavedGameMoves(savedGame);

    const mistakesOnly = buildWalkthroughSteps({
      savedGame,
      history,
      recordsByPly,
      style: 'simple',
      movesAhead: 6,
      lessonLength: 'normal',
      commentOn: 'mistakes',
      explainOpponent: 'off',
    });

    expect(mistakesOnly[0].kind).toBe('intro');
    expect(mistakesOnly[mistakesOnly.length - 1].kind).toBe('summary');
    // Only the 3 mistake plies (7, 9, 11) in player moves
    const mistakeMoveSteps = mistakesOnly.filter(
      (s) => s.kind === 'player-move' || s.kind === 'turning-point',
    );
    expect(mistakeMoveSteps.map((s) => s.ply)).toEqual([7, 9, 11]);
    // Ply 9 had the biggest swing (48 -> 22 = 26 win%) -> marked as turning point
    const tp = mistakesOnly.find((s) => s.isTurningPoint);
    expect(tp?.ply).toBe(9);
    expect(tp?.lessonSteps[0].text).toContain('This was the turning point.');

    // Mistakes and key moments includes Great move (ply 5) in addition to mistakes
    const mistakesAndKey = buildWalkthroughSteps({
      savedGame,
      history,
      recordsByPly,
      style: 'simple',
      movesAhead: 6,
      lessonLength: 'normal',
      commentOn: 'mistakes-and-key',
      explainOpponent: 'off',
    });
    const keyMovePlies = mistakesAndKey
      .filter((s) => s.kind === 'player-move' || s.kind === 'turning-point')
      .map((s) => s.ply);
    expect(keyMovePlies).toEqual([5, 7, 9, 11]);

    // Every move includes all 6 White moves
    const everyMove = buildWalkthroughSteps({
      savedGame,
      history,
      recordsByPly,
      style: 'simple',
      movesAhead: 6,
      lessonLength: 'normal',
      commentOn: 'every-move',
      explainOpponent: 'every-move',
    });
    const playerPlies = everyMove
      .filter((s) => s.kind === 'player-move' || s.kind === 'turning-point')
      .map((s) => s.ply);
    expect(playerPlies).toEqual([1, 3, 5, 7, 9, 11]);
    const oppSteps = everyMove.filter((s) => s.kind === 'opponent-move');
    expect(oppSteps.length).toBe(6);

    // Mistake ply navigation list matches
    expect(buildReviewMistakePlies(history, recordsByPly, 'w', false)).toEqual([
      7, 9, 11,
    ]);
  });

  it('produces increasing step counts for Short < Normal < Full lesson lengths', () => {
    const { recordsByPly } = buildSampleGame();
    const blunderRec = recordsByPly[9];

    const warning = {
      ply: blunderRec.ply,
      moveRecord: blunderRec,
      hintLevel: 0 as const,
      bestMoveFrom: 'c4' as const,
      bestMoveTo: 'b5' as const,
      opponentReplySan: 'Na5',
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: null,
      pattern: 'loose-piece' as const,
    };

    const shortSteps = buildWarningLesson(warning, 'simple', null, {
      movesAhead: 6,
      lessonLength: 'short',
    });
    const normalSteps = buildWarningLesson(warning, 'simple', null, {
      movesAhead: 6,
      lessonLength: 'normal',
    });
    const fullSteps = buildWarningLesson(warning, 'simple', null, {
      movesAhead: 6,
      lessonLength: 'full',
    });

    expect(shortSteps.length).toBe(2);
    expect(normalSteps.length).toBeGreaterThan(shortSteps.length);
    expect(fullSteps.length).toBeGreaterThan(normalSteps.length);
    // Full includes alternatives + Next time takeaway even in Simple style
    expect(fullSteps.some((s) => s.text.includes('Other strong options'))).toBe(true);
    expect(fullSteps[fullSteps.length - 1].text).toContain('Next time');
  });
});

describe('Line truncation, lazy extension, and spoken line summarization', () => {
  it('truncates lines at the chosen movesAhead length and stops early on checkmate', () => {
    // Fool's Mate position: 1. f3 e5 2. g4 — Qh4# ends in checkmate on ply 1!
    const mateFen = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';
    const mateRes = truncateLineAtLimitAndTerminal(
      mateFen,
      ['d8h4', 'e1f2', 'h4f2'],
      10,
    );
    expect(mateRes.san).toEqual(['Qh4#']);
    expect(mateRes.termination).toBe('checkmate');
    expect(mateRes.terminationNote).toBe('The line ends in checkmate.');

    // Normal opening PV truncated cleanly to 3 vs 6 moves ahead
    const startFen = new Chess().fen();
    const pv = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5'];
    expect(truncateLineAtLimitAndTerminal(startFen, pv, 3).san).toEqual([
      'e4',
      'e5',
      'Nf3',
    ]);
    expect(truncateLineAtLimitAndTerminal(startFen, pv, 6).san).toEqual([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
      'Bc4',
      'Nf6',
    ]);

    // Numbered line marks later moves as muted tail only when movesAhead > 10
    const numberedShort = formatNumberedLine(startFen, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], 6);
    expect(numberedShort.every((item) => !item.isMutedTail)).toBe(true);
    const numberedLong = formatNumberedLine(startFen, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], 14);
    expect(numberedLong[3].isMutedTail).toBe(false);
    expect(numberedLong[4].isMutedTail).toBe(true);
  });

  it('extends a short PV lazily with a mocked engine using higher depth and per-FEN caching', async () => {
    const startFen = new Chess().fen();
    const sequence = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5'];
    // Pre-build fen -> next move lookup
    const fenToNext = new Map<string, string>();
    const c = new Chess(startFen);
    for (const uci of sequence) {
      fenToNext.set(c.fen().split(' ').slice(0, 4).join(' '), uci);
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    }

    const calledDepths: number[] = [];
    const mockAnalyze = vi.fn(
      async (fen: string, opts?: { depth?: number }): Promise<AnalysisLine[]> => {
        if (opts?.depth) calledDepths.push(opts.depth);
        const key = fen.split(' ').slice(0, 4).join(' ');
        const move = fenToNext.get(key);
        if (!move) return [];
        return [{ move, cp: 30, mate: null, pv: [move] }];
      },
    );

    const cache = new BoundedLineCache(20, 40);
    const res = await extendLineLazily({
      baseFen: startFen,
      initialPvUci: ['e2e4', 'e7e5'],
      targetPlies: 8,
      perspectiveColor: 'w',
      analyzeFen: mockAnalyze,
      cache,
    });

    expect(res).not.toBeNull();
    expect(res!.uci).toEqual(sequence);
    expect(res!.reachedTarget).toBe(true);
    // First pass used depth = max(14, targetPlies + 6) = max(14, 14) = 14
    expect(calledDepths[0]).toBe(14);

    // Second call hits cache with zero extra engine calls
    const callCountBefore = mockAnalyze.mock.calls.length;
    const cachedRes = await extendLineLazily({
      baseFen: startFen,
      initialPvUci: ['e2e4', 'e7e5'],
      targetPlies: 8,
      perspectiveColor: 'w',
      analyzeFen: mockAnalyze,
      cache,
    });
    expect(cachedRes?.fromCache).toBe(true);
    expect(mockAnalyze.mock.calls.length).toBe(callCountBefore);
  });

  it('speaks only the first 4 moves plus an outcome summary for long lines, while fullReadText includes every move', () => {
    const startFen = new Chess().fen();
    const longPv = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5'];
    const summary = summarizeSpokenLine({
      baseFen: startFen,
      lineUci: longPv,
      perspectiveColor: 'w',
      targetPlies: 8,
      finalEvalCp: 240,
      finalMate: null,
    });

    expect(summary.firstMovesSan).toHaveLength(SPOKEN_LINE_PREVIEW_PLIES);
    expect(summary.isTruncatedForSpeech).toBe(true);
    expect(summary.spokenSummary).toContain('e4, e5, Nf3, Nc6');
    expect(summary.spokenSummary).not.toContain('Bc5');
    expect(summary.fullReadText).toContain('Bc5');
  });
});

describe('Try a better move & CoachSettings migration', () => {
  it('Try a better move is as strict in the opening as anywhere else', () => {
    const line = (move: string, cp: number) => ({ move, cp, mate: null, pv: [move] });
    const feedback = judgeTryBetterAttempt({
      record: {
        ply: 5,
        color: 'w',
        san: 'Ke2',
        uci: 'e1e2',
        fenBefore: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        bestMoveUci: 'f1b5',
        bestMoveSan: 'Bb5',
        class: 'blunder',
      } as ClassifiedMoveRecord,
      attemptFrom: 'f3',
      attemptTo: 'g1',
      linesBefore: [line('f1b5', 40), line('d2d4', 35)],
      linesAfter: [line('g8f6', 130)],
      style: 'simple',
    });
    expect(feedback.kind).toBe('worse');
  });

  it('judges same-mistake, better move, and progressive 3-level hints cleanly', () => {
    const { recordsByPly } = buildSampleGame();
    const blunder = recordsByPly[9]; // played exd5 (e4d5), best was Bb5+ (c4b5)

    // Same mistake
    const sameFb = judgeTryBetterAttempt({
      record: blunder,
      attemptFrom: 'e4',
      attemptTo: 'd5',
      linesBefore: blunder.topLines,
      linesAfter: [],
      style: 'simple',
    });
    expect(sameFb.kind).toBe('same-mistake');
    expect(sameFb.headline).toContain('same mistake');

    // Better move (engine's #1 Bb5+)
    const betterFb = judgeTryBetterAttempt({
      record: blunder,
      attemptFrom: 'c4',
      attemptTo: 'b5',
      linesBefore: blunder.topLines,
      linesAfter: [{ move: 'c7c6', cp: 10, mate: null, pv: ['c7c6'] }],
      style: 'simple',
    });
    expect(betterFb.kind).toBe('better');
    expect(betterFb.solved).toBe(true);

    // Progressive hints 1 -> 2 -> 3
    const h1 = buildTryBetterHint(blunder, 1, 'simple');
    const h2 = buildTryBetterHint(blunder, 2, 'simple');
    const h3 = buildTryBetterHint(blunder, 3, 'simple');
    expect(h1.highlights.length).toBe(1);
    expect(h1.arrows.length).toBe(0);
    expect(h2.arrows.length).toBe(1);
    expect(h3.text).toContain('Bb5+');
  });

  it('migrates legacy CoachSettings safely with new defaults and clamps movesAhead', () => {
    expect(clampMovesAhead(0)).toBe(1);
    expect(clampMovesAhead(99)).toBe(20);
    expect(clampMovesAhead(Number.NaN)).toBe(MOVES_AHEAD_DEFAULT);

    const store = new Map<string, string>();
    store.set(
      'test-settings-key',
      JSON.stringify({
        enabled: true,
        style: 'detailed',
        voiceRate: 1.0,
      }),
    );

    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      const migrated = loadCoachSettings('test-settings-key');
      expect(migrated.style).toBe('detailed');
      expect(migrated.movesAhead).toBe(DEFAULT_COACH_SETTINGS.movesAhead);
      expect(migrated.lessonLength).toBe('normal');
      expect(migrated.reviewCommentOn).toBe('mistakes-and-key');
      expect(migrated.reviewExplainOpponent).toBe('key-moments');
      expect(migrated.reviewPacing).toBe('auto');

      // Corrupt JSON falls back cleanly without throwing
      store.set('test-settings-key', '{corrupt-json');
      expect(loadCoachSettings('test-settings-key')).toEqual(
        DEFAULT_COACH_SETTINGS,
      );
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
    }
  });
});
