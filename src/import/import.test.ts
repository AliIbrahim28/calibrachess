import { describe, expect, it, vi } from 'vitest';
import type { MoveRecord } from '../analysis/types';
import {
  HISTORY_SCHEMA_VERSION,
  migrateHistoryPayload,
  type SavedGame,
} from '../history/storage';
import { computePlayerStats } from '../stats/computeStats';
import { buildPracticeQueue } from '../stats/practiceQueue';
import { getVoiceChannel } from '../voice/voiceStore';
import {
  clearChesscomSessionCache,
  convertChesscomApiGame,
  fetchChesscomPlayerGames,
  type ChesscomApiGame,
} from './chesscom';
import { convertParsedToSavedGame, isDuplicateImportGame } from './convert';
import {
  detectPlayerSideForGame,
  validateExternalUsername,
} from './identifyMe';
import {
  mapChesscomResultReason,
  parsePgnBatch,
  parseSinglePgnGame,
  splitPgnGames,
} from './pgnParser';

const CHESSCOM_SAMPLE_PGN = [
  '[Event "Live Chess"]',
  '[Site "Chess.com"]',
  '[Date "2026.12.01"]',
  '[White "Alice_99"]',
  '[Black "Bob-42"]',
  '[Result "1-0"]',
  '[WhiteElo "1450"]',
  '[BlackElo "1420"]',
  '[TimeControl "180+2"]',
  '[Termination "Alice_99 won by resignation"]',
  '[Link "https://www.chess.com/game/live/123456789"]',
  '',
  '1. e4 {[%clk 0:02:59.5]} 1... e5 {[%clk 0:02:58.1]} (1... c5 2. Nf3 d6) 2. Nf3 $1 {[%clk 0:02:55.0]} 2... Nc6 {[%clk 0:02:50.2]} 3. Bb5!? {[%clk 0:00:08.5]} 3... a6 {[%clk 0:02:45.0]} 1-0',
].join('\r\n');

describe('PGN splitter, parser, clocks, variants, and custom FEN', () => {
  it('handles UTF-8 BOM, CRLF, clocks, nested variations, NAGs, broken game in middle, and short games', () => {
    const brokenGame = [
      '[Event "Broken"]',
      '[White "Bad1"]',
      '[Black "Bad2"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 2. QxZ9?? 1-0',
    ].join('\r\n');

    const variantGame = [
      '[Event "Live Chess960"]',
      '[Variant "Chess960"]',
      '[White "Alice_99"]',
      '[Black "Bob-42"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 2. Nf3 Nc6 1-0',
    ].join('\r\n');

    const shortGame = [
      '[Event "Aborted"]',
      '[White "Alice_99"]',
      '[Black "Bob-42"]',
      '[Result "1-0"]',
      '',
      '1. e4 e5 1-0',
    ].join('\r\n');

    const customFenGame = [
      '[Event "Custom Start"]',
      '[White "WhiteP"]',
      '[Black "BlackP"]',
      '[SetUp "1"]',
      '[FEN "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"]',
      '[Result "1/2-1/2"]',
      '',
      '2. Nf3 Nc6 3. Bc4 Bc5 1/2-1/2',
    ].join('\n');

    const blob = `\uFEFF${CHESSCOM_SAMPLE_PGN}\r\n\r\n${brokenGame}\r\n\r\n${variantGame}\r\n\r\n${shortGame}\r\n\r\n${customFenGame}`;

    expect(splitPgnGames(blob)).toHaveLength(5);

    const parsed = parsePgnBatch(blob, 'file');
    expect(parsed.valid).toHaveLength(2);
    expect(parsed.skipped).toHaveLength(3);

    // Game 1: clocks extracted cleanly (including < 10s clock on ply 5)
    const g1 = parsed.valid[0];
    expect(g1.whiteName).toBe('Alice_99');
    expect(g1.blackName).toBe('Bob-42');
    expect(g1.whiteRating).toBe(1450);
    expect(g1.blackRating).toBe(1420);
    expect(g1.timeClass).toBe('blitz');
    expect(g1.movesSan).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    expect(g1.clockSecondsByPly[1]).toBeCloseTo(179.5, 1);
    expect(g1.clockSecondsByPly[5]).toBeCloseTo(8.5, 1);

    // Game 5: custom starting FEN supported
    const gCustom = parsed.valid[1];
    expect(gCustom.initialFen).toContain('4p3/4P3');
    expect(gCustom.movesSan).toEqual(['Nf3', 'Nc6', 'Bc4', 'Bc5']);

    // Skipped games report clear reasons
    expect(parsed.skipped[0].reason).toContain('Could not parse move');
    expect(parsed.skipped[1].isVariant).toBe(true);
    expect(parsed.skipped[2].reason).toContain('Too short');
  });

  it('rejects invalid custom FEN cleanly', () => {
    const badFenPgn = [
      '[Event "Bad FEN"]',
      '[White "A"]',
      '[Black "B"]',
      '[SetUp "1"]',
      '[FEN "not-a-valid-fen"]',
      '',
      '1. e4 e5 2. Nf3 Nc6',
    ].join('\n');
    const res = parseSinglePgnGame(badFenPgn, { index: 1, source: 'pasted' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.skipped.reason).toContain('Invalid custom starting FEN');
    }
  });

  it('maps chess.com result codes and PGN Termination headers accurately', () => {
    expect(mapChesscomResultReason('win', 'checkmated')).toMatchObject({
      winner: 'w',
      reason: 'Checkmate',
    });
    expect(mapChesscomResultReason('resigned', 'win')).toMatchObject({
      winner: 'b',
      reason: 'Resignation',
    });
    expect(mapChesscomResultReason('win', 'timeout')).toMatchObject({
      winner: 'w',
      reason: 'Timeout',
    });
    expect(mapChesscomResultReason('win', 'abandoned')).toMatchObject({
      winner: 'w',
      reason: 'Abandoned',
    });
    expect(mapChesscomResultReason('stalemate', 'stalemate')).toMatchObject({
      winner: null,
      reason: 'Stalemate',
    });
    expect(mapChesscomResultReason('repetition', 'repetition')).toMatchObject({
      winner: null,
      reason: 'Repetition',
    });
    expect(mapChesscomResultReason('agreed', 'agreed')).toMatchObject({
      winner: null,
      reason: 'Agreement',
    });
    expect(
      mapChesscomResultReason('insufficient', 'insufficient'),
    ).toMatchObject({
      winner: null,
      reason: 'Insufficient material',
    });
    expect(
      mapChesscomResultReason('timevsinsufficient', 'timeout'),
    ).toMatchObject({
      winner: null,
      reason: 'Timeout vs insufficient material',
    });
  });
});

describe('Username validation, identity matching, and duplicate detection', () => {
  it('validates external usernames cleanly', () => {
    expect(validateExternalUsername('  Alice_99-x  ')).toEqual({
      ok: true,
      username: 'Alice_99-x',
    });
    expect(validateExternalUsername('')).toMatchObject({ ok: false });
    expect(validateExternalUsername('a')).toMatchObject({ ok: false });
    expect(validateExternalUsername('bad name!')).toMatchObject({ ok: false });
  });

  it('detects player side case-insensitively and returns null when ambiguous', () => {
    expect(
      detectPlayerSideForGame(
        { whiteName: 'Alice_99', blackName: 'Bob' },
        ['alice_99'],
      ),
    ).toBe('w');
    expect(
      detectPlayerSideForGame(
        { whiteName: 'Bob', blackName: 'Alice_99' },
        ['alice_99'],
      ),
    ).toBe('b');
    expect(
      detectPlayerSideForGame(
        { whiteName: 'Carol', blackName: 'Dave' },
        ['alice_99'],
      ),
    ).toBeNull();
  });

  it('detects duplicates by URL and by players+date+moves fingerprint', () => {
    const parsed = parseSinglePgnGame(CHESSCOM_SAMPLE_PGN, {
      index: 1,
      source: 'chess.com',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const saved = convertParsedToSavedGame({
      parsed: parsed.game,
      sideChoice: 'w',
    });

    expect(isDuplicateImportGame(parsed.game, [saved])).toBe(true);

    // Same game pasted without URL still deduplicates via fingerprint
    const withoutUrl = { ...parsed.game, url: null };
    expect(isDuplicateImportGame(withoutUrl, [saved])).toBe(true);
  });
});

describe('chess.com API conversion and polite error handling', () => {
  it('converts a chess.com API game fixture and rejects Chess960 variants', () => {
    const stdFixture: ChesscomApiGame = {
      url: 'https://www.chess.com/game/live/123456789',
      pgn: CHESSCOM_SAMPLE_PGN,
      time_control: '180+2',
      time_class: 'blitz',
      rules: 'chess',
      end_time: 1764590400,
      white: { username: 'Alice_99', rating: 1450, result: 'win' },
      black: { username: 'Bob-42', rating: 1420, result: 'resigned' },
    };

    const okRes = convertChesscomApiGame(stdFixture, 1);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.game.source).toBe('chess.com');
      expect(okRes.game.resultReason).toBe('Resignation');
      expect(okRes.game.whiteRating).toBe(1450);
      expect(okRes.game.timeClass).toBe('blitz');
    }

    const chess960Fixture: ChesscomApiGame = {
      ...stdFixture,
      rules: 'chess960',
    };
    const varRes = convertChesscomApiGame(chess960Fixture, 2);
    expect(varRes.ok).toBe(false);
    if (!varRes.ok) {
      expect(varRes.isVariant).toBe(true);
    }
  });

  it('handles 404, 429 retry-once, and network/CORS errors cleanly', async () => {
    clearChesscomSessionCache();

    // 404 not found
    const fetch404 = vi.fn(
      async () => new Response(null, { status: 404 }),
    ) as unknown as typeof fetch;
    const r404 = await fetchChesscomPlayerGames({
      username: 'nobody_here',
      fetchImpl: fetch404,
    });
    expect(r404.ok).toBe(false);
    if (!r404.ok) {
      expect(r404.code).toBe('not-found');
      expect(r404.message).toContain('not found');
    }

    // 429 rate-limit retries once then shows busy message
    clearChesscomSessionCache();
    const fetch429 = vi.fn(
      async () => new Response(null, { status: 429 }),
    ) as unknown as typeof fetch;
    const r429 = await fetchChesscomPlayerGames({
      username: 'busy_user',
      fetchImpl: fetch429,
      rateLimitWaitMs: 5,
    });
    expect(fetch429).toHaveBeenCalledTimes(2);
    expect(r429.ok).toBe(false);
    if (!r429.ok) {
      expect(r429.code).toBe('rate-limit');
      expect(r429.message).toContain('chess.com is busy');
    }

    // Network/CORS failure suggests Paste PGN
    clearChesscomSessionCache();
    const fetchFail = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const rNet = await fetchChesscomPlayerGames({
      username: 'cors_user',
      fetchImpl: fetchFail,
    });
    expect(rNet.ok).toBe(false);
    if (!rNet.ok) {
      expect(rNet.suggestPaste).toBe(true);
    }
  });
});

describe('Schema v4 migration, voice channel, and Stats/Practice exclusion for Neither games', () => {
  const sampleMoveRec = (color: 'w' | 'b', cls: MoveRecord['class']): MoveRecord => ({
    ply: color === 'w' ? 1 : 2,
    san: color === 'w' ? 'e4' : 'e5',
    uci: color === 'w' ? 'e2e4' : 'e7e5',
    color,
    fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    evalBeforeCp: 20,
    evalAfterCp: cls === 'blunder' ? -300 : 20,
    bestMoveUci: 'e2e4',
    bestMoveSan: 'e4',
    bestLineSan: ['e4'],
    winPctBefore: 52,
    winPctAfter: cls === 'blunder' ? 20 : 52,
    winPctLoss: cls === 'blunder' ? 32 : 0,
    cpLoss: cls === 'blunder' ? 320 : 0,
    class: cls,
    flags: {
      hungPiece: cls === 'blunder',
      missedMate: false,
      allowedMate: false,
      missedOpportunity: false,
    },
    topLines: [],
    opponentReplyUci: null,
    mateBefore: null,
    mateAfter: null,
  });

  it('migrates v3 games cleanly to schema v4 and preserves importMeta', () => {
    const parsed = parseSinglePgnGame(CHESSCOM_SAMPLE_PGN, {
      index: 1,
      source: 'chess.com',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const imported = convertParsedToSavedGame({
      parsed: parsed.game,
      sideChoice: 'w',
    });

    const v3Payload = {
      version: 3,
      games: [
        {
          id: 'legacy-v3',
          dateIso: '2026-11-01T10:00:00.000Z',
          title: '',
          pgn: '1. e4 e5 2. Nf3 Nc6',
          finalFen: '',
          playerColor: 'w',
          skillLevel: 8,
          mode: 'coach',
          result: 'win',
          outcome: 'checkmate',
          resultMessage: 'You won',
          moveCount: 2,
          opening: "King's Pawn Game",
          accuracy: 88,
          blunders: 0,
          mistakes: 0,
          inaccuracies: 0,
          takeBacks: 0,
          moveRecords: [],
        },
        imported,
      ],
    };

    const migrated = migrateHistoryPayload(v3Payload);
    expect(migrated.version).toBe(HISTORY_SCHEMA_VERSION);
    expect(migrated.games).toHaveLength(2);
    const impOut = migrated.games.find((g) => g.mode === 'imported');
    expect(impOut?.importMeta?.source).toBe('chess.com');
    expect(impOut?.importMeta?.opponentRating).toBe(1420);
  });

  it('excludes Neither imported games from Stats and Practice while including player-sided imports', () => {
    const parsed = parseSinglePgnGame(CHESSCOM_SAMPLE_PGN, {
      index: 1,
      source: 'chess.com',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const makeAnalyzedImported = (
      id: string,
      sideChoice: 'w' | 'b' | 'neither',
    ): SavedGame => ({
      ...convertParsedToSavedGame({ parsed: parsed.game, sideChoice }),
      id,
      accuracy: 72,
      moveRecords: [sampleMoveRec('w', 'blunder'), sampleMoveRec('b', 'best')],
    });

    const games: SavedGame[] = [
      makeAnalyzedImported('imp-me-1', 'w'),
      makeAnalyzedImported('imp-me-2', 'w'),
      makeAnalyzedImported('imp-me-3', 'w'),
      makeAnalyzedImported('imp-neither-1', 'neither'),
      makeAnalyzedImported('imp-neither-2', 'neither'),
    ];

    // All eligible player-sided imported games count; Neither games are excluded
    const statsAll = computePlayerStats(games, {
      includeImported: true,
      sourceFilter: 'all',
    });
    expect(statsAll.gamesWithRecords).toBe(3);
    expect(statsAll.avgImportedOpponentRating).toBe(1420);
    expect(statsAll.avgLocalEngineLevel).toBeNull();

    // Turning includeImported OFF excludes them cleanly
    const statsLocalOnly = computePlayerStats(games, {
      includeImported: false,
      sourceFilter: 'all',
    });
    expect(statsLocalOnly.gamesWithRecords).toBe(0);

    // Neither games never enter Practice queue
    const practiceOnlyNeither = buildPracticeQueue(
      [makeAnalyzedImported('only-neither', 'neither')],
      {},
    );
    expect(practiceOnlyNeither).toHaveLength(0);

    const practiceWithMe = buildPracticeQueue(
      [makeAnalyzedImported('with-me', 'w')],
      {},
    );
    expect(practiceWithMe).toHaveLength(1);

    // All reviews (including imported games of any side choice) use the independent 'review' channel
    expect(getVoiceChannel('imported', 'w')).toBe('review');
    expect(getVoiceChannel('imported', 'b')).toBe('review');
    expect(getVoiceChannel('imported', 'neither')).toBe('review');
  });
});
