import { beforeEach, describe, expect, it } from 'vitest';
import type { MoveRecord } from '../analysis/types';
import { DEFAULT_HISTORY_FILTERS, filterAndSortGames } from './filters';
import { clearSaveFailure, currentSaveFailure, dismissSaveFailure } from './saveFailure';
import {
  formatGamePgn,
  HISTORY_SCHEMA_VERSION,
  loadSavedGames,
  MAX_SAVED_GAMES,
  migrateHistoryPayload,
  persistSavedGames,
  upsertSavedGame,
  type SavedGame,
} from './storage';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  /** Set to make every write fail the way a browser does. */
  refuse: 'QuotaExceededError' | 'SecurityError' | null = null;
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
    if (this.refuse) throw new DOMException('refused', this.refuse);
    this.map.set(key, value);
  }
}

const SAMPLE_RECORD: MoveRecord = {
  ply: 3,
  san: 'g4',
  uci: 'g2g4',
  color: 'w',
  fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
  fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
  evalBeforeCp: -70,
  evalAfterCp: -10000,
  bestMoveUci: 'e2e3',
  bestMoveSan: 'e3',
  bestLineSan: ['e3', 'Nc6', 'c4'],
  winPctBefore: 44,
  winPctAfter: 0,
  winPctLoss: 44,
  cpLoss: 9930,
  class: 'blunder',
  flags: {
    hungPiece: false,
    missedMate: false,
    allowedMate: true,
    missedOpportunity: false,
  },
  topLines: [],
  opponentReplyUci: 'd8h4',
  mateBefore: null,
  mateAfter: -1,
};

function makeGame(overrides: Partial<SavedGame>): SavedGame {
  return {
    id: 'g-1',
    dateIso: '2026-12-01T10:00:00.000Z',
    title: '',
    pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5',
    finalFen: '',
    playerColor: 'w',
    skillLevel: 10,
    mode: 'coach',
    result: 'win',
    outcome: 'checkmate',
    resultMessage: 'Checkmate — White wins!',
    moveCount: 3,
    opening: 'Italian Game (Giuoco Piano)',
    accuracy: 85,
    blunders: 0,
    mistakes: 1,
    inaccuracies: 0,
    takeBacks: 0,
    moveRecords: [SAMPLE_RECORD],
    ...overrides,
  };
}

describe('history/storage.ts & filters.ts', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    clearSaveFailure();
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('migrates legacy version 1 saved games safely to version 2 and fills missing fields', () => {
    const legacyV1 = {
      version: 1,
      games: [
        {
          id: 'old-1',
          date: '2026-11-20T12:00:00.000Z',
          pgn: '1. e4 c5 2. Nf3 d6 3. d4',
          color: 'w',
          skillLevel: 8,
          result: 'loss',
          records: [SAMPLE_RECORD],
        },
      ],
    };

    const migrated = migrateHistoryPayload(legacyV1);
    expect(migrated.version).toBe(HISTORY_SCHEMA_VERSION);
    expect(migrated.games).toHaveLength(1);
    const g = migrated.games[0];
    expect(g.id).toBe('old-1');
    expect(g.opening).toBe('Sicilian Defense (Open)');
    expect(g.blunders).toBe(1);
    expect(g.moveCount).toBe(3);
    expect(g.mode).toBe('coach');
    expect(g.moveRecords).toHaveLength(1);

    // Persists upgraded schema when loaded via loadSavedGames
    storage.setItem('test-hist-v1', JSON.stringify(legacyV1));
    const loaded = loadSavedGames('test-hist-v1');
    expect(loaded).toHaveLength(1);
    const storedAfter = JSON.parse(storage.getItem('test-hist-v1')!) as {
      version: number;
    };
    expect(storedAfter.version).toBe(HISTORY_SCHEMA_VERSION);
  });

  it('caps saved games at 200 and trims the oldest games first', () => {
    const many: SavedGame[] = [];
    for (let i = 0; i < MAX_SAVED_GAMES + 5; i += 1) {
      many.push(
        makeGame({
          id: `game-${i}`,
          dateIso: new Date(1_700_000_000_000 + i * 60_000).toISOString(),
        }),
      );
    }

    const res = persistSavedGames(many, 'test-hist-cap');
    expect(res.saved).toBe(true);
    expect(res.trimmedCount).toBe(5);

    const loaded = loadSavedGames('test-hist-cap');
    expect(loaded).toHaveLength(MAX_SAVED_GAMES);
    // Newest kept, oldest removed
    expect(loaded[0].id).toBe(`game-${MAX_SAVED_GAMES + 4}`);
    expect(loaded.some((g) => g.id === 'game-0')).toBe(false);
  });

  it('sets a damaged history aside instead of saving over it', () => {
    const damaged = JSON.stringify({ version: 5, games: [makeGame({ id: 'old' })] }).slice(0, -10);
    for (const raw of [damaged, '{"version":5}', 'null']) {
      storage.setItem('test-damaged', raw);
      expect(loadSavedGames('test-damaged')).toEqual([]);
      expect(currentSaveFailure()).toContain('could not be read');
      upsertSavedGame(makeGame({ id: 'new' }), 'test-damaged');
      expect(storage.getItem('test-damaged-damaged')).toBe(raw);
      expect(loadSavedGames('test-damaged').map((g) => g.id)).toEqual(['new']);
    }
  });

  it('says so when a game cannot be saved, once per problem', () => {
    for (const [reason, words] of [
      ['QuotaExceededError', 'storage is full'],
      ['SecurityError', 'blocking storage'],
    ] as const) {
      storage.refuse = reason;
      expect(upsertSavedGame(makeGame({}), 'test-refused').result.saved).toBe(false);
      expect(currentSaveFailure()).toContain(words);
      dismissSaveFailure();
      upsertSavedGame(makeGame({}), 'test-refused');
      expect(currentSaveFailure()).toBeNull();
      storage.refuse = null;
      upsertSavedGame(makeGame({}), 'test-refused');
    }
  });

  it('leaves out a damaged move rating and brings old ones up to date', () => {
    // 'was lost anyway': walking into a mate used to be a Blunder whatever it cost.
    const lost = { ...SAMPLE_RECORD, ply: 5, winPctBefore: 1, winPctAfter: 0, winPctLoss: 1 };
    const noFlags = { ...SAMPLE_RECORD, ply: 7, class: 'mistake', flags: undefined };
    const noScore = { ...SAMPLE_RECORD, ply: 9, evalAfterCp: undefined };
    const game = makeGame({ blunders: 9 });
    const { games } = migrateHistoryPayload({
      version: 5,
      games: [{ ...game, moveRecords: [SAMPLE_RECORD, lost, noFlags, noScore, null] }],
    });
    expect(games[0].moveRecords.map((r) => [r.ply, r.class])).toEqual([
      [3, 'blunder'],
      [5, 'good'],
      [7, 'mistake'],
    ]);
    expect(games[0].moveRecords[2].flags.hungPiece).toBe(false);
    expect([games[0].blunders, games[0].mistakes]).toEqual([1, 1]);
  });

  it('filters by opening/title, result, color, mode, strength range and sorts accurately', () => {
    const games = [
      makeGame({
        id: 'a',
        dateIso: '2026-12-01T10:00:00Z',
        opening: 'Italian Game',
        result: 'win',
        playerColor: 'w',
        mode: 'coach',
        skillLevel: 6,
        accuracy: 91,
        blunders: 0,
      }),
      makeGame({
        id: 'b',
        dateIso: '2026-12-03T10:00:00Z',
        opening: 'Sicilian Defense',
        title: 'Tough game',
        result: 'loss',
        playerColor: 'b',
        mode: 'review',
        skillLevel: 16,
        accuracy: 58,
        blunders: 3,
      }),
      makeGame({
        id: 'c',
        dateIso: '2026-12-02T10:00:00Z',
        opening: 'French Defense',
        result: 'draw',
        playerColor: 'b',
        mode: 'coach',
        skillLevel: 12,
        accuracy: 77,
        blunders: 1,
      }),
    ];

    expect(
      filterAndSortGames(games, { ...DEFAULT_HISTORY_FILTERS, query: 'sicilian' }).map(
        (g) => g.id,
      ),
    ).toEqual(['b']);

    expect(
      filterAndSortGames(games, { ...DEFAULT_HISTORY_FILTERS, result: 'loss' }).map(
        (g) => g.id,
      ),
    ).toEqual(['b']);

    expect(
      filterAndSortGames(games, {
        ...DEFAULT_HISTORY_FILTERS,
        color: 'b',
        mode: 'coach',
      }).map((g) => g.id),
    ).toEqual(['c']);

    expect(
      filterAndSortGames(games, {
        ...DEFAULT_HISTORY_FILTERS,
        minStrength: 2700,
        maxStrength: 2950,
      }).map((g) => g.id),
    ).toEqual(['c']);

    expect(
      filterAndSortGames(games, {
        ...DEFAULT_HISTORY_FILTERS,
        sortBy: 'accuracy-desc',
      }).map((g) => g.id),
    ).toEqual(['a', 'c', 'b']);

    expect(
      filterAndSortGames(games, {
        ...DEFAULT_HISTORY_FILTERS,
        sortBy: 'blunders-desc',
      }).map((g) => g.id),
    ).toEqual(['b', 'c', 'a']);
  });

  it('formats a clean PGN with headers for single game download', () => {
    const pgn = formatGamePgn(
      makeGame({
        title: 'Morning Practice',
        opening: 'Italian Game',
        playerColor: 'w',
        skillLevel: 12,
        result: 'win',
      }),
    );
    expect(pgn).toContain('[Event "Morning Practice"]');
    expect(pgn).toContain('[White "You"]');
    expect(pgn).toContain('[Black "Stockfish ~2900"]');
    expect(pgn).toContain('[Result "1-0"]');
    expect(pgn).toContain('[Opening "Italian Game"]');
  });
});
