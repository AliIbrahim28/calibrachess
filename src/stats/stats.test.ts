import { beforeEach, describe, expect, it } from 'vitest';
import type { MoveRecord } from '../analysis/types';
import type { SavedGame } from '../history/storage';
import { computePlayerStats } from './computeStats';
import { computeFocusAreas, validateTrainingPlanResponse } from './focusAreas';
import {
  buildPracticeQueue,
  loadSolvedPracticeMap,
  markPracticePositionSolved,
} from './practiceQueue';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

const OPENING_FEN =
  'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
const ENDGAME_FEN = '8/5pk1/6p1/8/8/5P2/5K2/8 w - - 0 40';

function makeMoveRecord(overrides: Partial<MoveRecord>): MoveRecord {
  return {
    ply: 1,
    san: 'e4',
    uci: 'e2e4',
    color: 'w',
    fenBefore: OPENING_FEN,
    fenAfter: OPENING_FEN,
    evalBeforeCp: 30,
    evalAfterCp: 30,
    bestMoveUci: 'e2e4',
    bestMoveSan: 'e4',
    bestLineSan: ['e4', 'e5'],
    winPctBefore: 52,
    winPctAfter: 52,
    winPctLoss: 0,
    cpLoss: 0,
    class: 'best',
    flags: {
      hungPiece: false,
      missedMate: false,
      allowedMate: false,
      missedOpportunity: false,
    },
    topLines: [],
    opponentReplyUci: null,
    mateBefore: null,
    mateAfter: null,
    ...overrides,
  };
}

function makeSampleGame(overrides: Partial<SavedGame>): SavedGame {
  return {
    id: 'sample-1',
    dateIso: '2026-12-01T10:00:00.000Z',
    title: '',
    pgn: '1. e4 e5',
    finalFen: OPENING_FEN,
    playerColor: 'w',
    skillLevel: 10,
    mode: 'coach',
    result: 'win',
    outcome: 'checkmate',
    resultMessage: 'Checkmate — White wins!',
    moveCount: 2,
    opening: "King's Pawn Game",
    accuracy: 80,
    blunders: 0,
    mistakes: 0,
    inaccuracies: 0,
    takeBacks: 0,
    moveRecords: [makeMoveRecord({})],
    ...overrides,
  };
}

describe('stats/computeStats.ts, focusAreas.ts & practiceQueue.ts', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('enforces minimum 3-game rule before unlocking trends', () => {
    const twoGames = [
      makeSampleGame({ id: 'g1' }),
      makeSampleGame({ id: 'g2' }),
    ];
    const stats = computePlayerStats(twoGames);
    expect(stats.hasEnoughData).toBe(false);
    expect(stats.gamesNeeded).toBe(1);
    expect(stats.gamesWithRecords).toBe(2);
  });

  it('computes overview, phases, mistake types, time of damage, color split, and top 3 focus areas', () => {
    const games: SavedGame[] = [
      makeSampleGame({
        id: 'g1',
        dateIso: '2026-12-01T10:00:00Z',
        playerColor: 'w',
        result: 'win',
        accuracy: 88,
        moveRecords: [
          makeMoveRecord({ ply: 1, color: 'w', class: 'best', winPctLoss: 0 }),
          makeMoveRecord({
            ply: 5,
            san: 'Ng5',
            color: 'w',
            class: 'mistake',
            winPctLoss: 14,
            flags: {
              hungPiece: true,
              missedMate: false,
              allowedMate: false,
              missedOpportunity: false,
            },
          }),
        ],
      }),
      makeSampleGame({
        id: 'g2',
        dateIso: '2026-12-02T10:00:00Z',
        playerColor: 'b',
        result: 'loss',
        accuracy: 52,
        moveRecords: [
          makeMoveRecord({
            ply: 4,
            san: 'g5',
            color: 'b',
            fenBefore: OPENING_FEN,
            class: 'blunder',
            winPctLoss: 45,
            flags: {
              hungPiece: true,
              missedMate: false,
              allowedMate: true,
              missedOpportunity: false,
            },
          }),
          makeMoveRecord({
            ply: 10,
            san: 'Kf7',
            color: 'b',
            fenBefore: ENDGAME_FEN,
            class: 'blunder',
            winPctLoss: 30,
            flags: {
              hungPiece: false,
              missedMate: false,
              allowedMate: false,
              missedOpportunity: true,
            },
          }),
        ],
      }),
      makeSampleGame({
        id: 'g3',
        dateIso: '2026-12-03T10:00:00Z',
        playerColor: 'w',
        result: 'draw',
        accuracy: 70,
        moveRecords: [
          makeMoveRecord({
            ply: 3,
            san: 'f4',
            color: 'w',
            fenBefore: OPENING_FEN,
            class: 'blunder',
            winPctLoss: 35,
            flags: {
              hungPiece: true,
              missedMate: false,
              allowedMate: false,
              missedOpportunity: false,
            },
          }),
        ],
      }),
    ];

    const stats = computePlayerStats(games);
    expect(stats.hasEnoughData).toBe(true);
    expect(stats.wins).toBe(1);
    expect(stats.draws).toBe(1);
    expect(stats.losses).toBe(1);
    expect(Math.round(stats.averageAccuracy!)).toBe(70);

    // Color split: White avg = (88+70)/2 = 79, Black = 52
    expect(stats.colorSplit.white.games).toBe(2);
    expect(Math.round(stats.colorSplit.white.averageAccuracy!)).toBe(79);
    expect(stats.colorSplit.black.games).toBe(1);
    expect(Math.round(stats.colorSplit.black.averageAccuracy!)).toBe(52);

    // Time of damage: first mistakes at move 3 (ply 5), move 2 (ply 4), move 2 (ply 3) -> avg 2.33
    expect(stats.avgFirstMistakeMove).toBeCloseTo((3 + 2 + 2) / 3, 2);
    expect(stats.avgBiggestSwingMove).toBeCloseTo((3 + 2 + 2) / 3, 2);

    // Hung piece appears 3 times -> top category
    const hung = stats.mistakeTypes.find((m) => m.id === 'hung-piece');
    expect(hung?.count).toBe(3);

    // Weakest phase should be endgame (1 blunder out of 1 move)
    expect(stats.weakestPhase?.phase).toBe('endgame');

    // Focus areas returns 3 concrete tips and includes hung pieces
    const focus = computeFocusAreas(stats);
    expect(focus).toHaveLength(3);
    expect(focus.some((f) => f.id === 'hung-piece')).toBe(true);
  });

  it('validates Gemini training plans and rejects plans containing chess moves', () => {
    const clean = JSON.stringify({
      plan: 'Focus on checking undefended pieces before each move. Practice short tactical puzzles every day. Review your endgame king activity after each game.',
    });
    expect(validateTrainingPlanResponse(clean)).toContain(
      'undefended pieces',
    );

    const withMove = JSON.stringify({
      plan: 'Play Nf3 more often in the opening and castle early.',
    });
    expect(validateTrainingPlanResponse(withMove)).toBeNull();
  });

  it('orders practice queue by severity/loss, deduplicates FENs, and moves solved positions to the bottom', () => {
    const fenA =
      'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
    const fenB =
      'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const fenC =
      'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3';

    const games: SavedGame[] = [
      makeSampleGame({
        id: 'p1',
        playerColor: 'w',
        moveRecords: [
          makeMoveRecord({
            ply: 3,
            san: 'g4',
            fenBefore: fenA,
            class: 'blunder',
            winPctLoss: 45,
            bestMoveSan: 'e3',
          }),
          // Duplicate FEN with smaller loss -> should deduplicate
          makeMoveRecord({
            ply: 5,
            san: 'a3',
            fenBefore: fenA,
            class: 'mistake',
            winPctLoss: 12,
            bestMoveSan: 'e3',
          }),
          makeMoveRecord({
            ply: 7,
            san: 'Bc4',
            fenBefore: fenB,
            class: 'mistake',
            winPctLoss: 15,
            bestMoveSan: 'Bb5',
          }),
        ],
      }),
      makeSampleGame({
        id: 'p2',
        playerColor: 'b',
        moveRecords: [
          makeMoveRecord({
            ply: 6,
            san: 'f6',
            color: 'b',
            fenBefore: fenC,
            class: 'blunder',
            winPctLoss: 25,
            bestMoveSan: 'a6',
          }),
        ],
      }),
    ];

    const initialQueue = buildPracticeQueue(games, {});
    expect(initialQueue).toHaveLength(3);
    // Unsolved blunders sorted by winPctLoss desc, then mistake
    expect(initialQueue.map((p) => p.playedSan)).toEqual(['g4', 'f6', 'Bc4']);

    // Mark 'g4' (fenA) solved -> moves to the bottom and persists in localStorage
    markPracticePositionSolved(fenA, 'e3', 'test-practice-solved');
    const reloadedSolved = loadSolvedPracticeMap('test-practice-solved');
    const afterSolvedQueue = buildPracticeQueue(games, reloadedSolved);

    expect(afterSolvedQueue.map((p) => p.playedSan)).toEqual([
      'f6',
      'Bc4',
      'g4',
    ]);
    expect(afterSolvedQueue[2].solved).toBe(true);
  });
});
