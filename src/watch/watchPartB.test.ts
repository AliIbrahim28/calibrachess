import { describe, expect, it } from 'vitest';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import {
  BACKUP_SCHEMA_VERSION,
  validateBackupText,
} from '../data/exportImport';
import type { MoveRecord as GameMove } from '../game/types';
import {
  formatGamePgn,
  HISTORY_SCHEMA_VERSION,
  migrateHistoryPayload,
  type SavedGame,
} from '../history/storage';
import { computePlayerStats } from '../stats/computeStats';
import { buildPracticeQueue } from '../stats/practiceQueue';
import {
  buildWatchMoveCommentary,
  detectKeyMoment,
} from './commentary';
import { detectPunishment } from './punish';
import { buildAnnotatedWatchPgn, buildWatchMatchReport } from './report';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN =
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

function makeMove(overrides: Partial<GameMove> = {}): GameMove {
  return {
    ply: 1,
    moveNumber: 1,
    color: 'w',
    from: 'e2',
    to: 'e4',
    san: 'e4',
    fenBefore: START_FEN,
    fenAfter: AFTER_E4_FEN,
    piece: 'p',
    ...overrides,
  };
}

function makeRecord(
  overrides: Partial<ClassifiedMoveRecord> = {},
): ClassifiedMoveRecord {
  return {
    ply: 1,
    san: 'e4',
    uci: 'e2e4',
    color: 'w',
    fenBefore: START_FEN,
    fenAfter: AFTER_E4_FEN,
    evalBeforeCp: 20,
    evalAfterCp: 20,
    mateBefore: null,
    mateAfter: null,
    winPctBefore: 51,
    winPctAfter: 51,
    cpLoss: 0,
    winPctLoss: 0,
    class: 'best',
    bestMoveUci: 'e2e4',
    bestMoveSan: 'e4',
    bestLineSan: ['e4', 'e5', 'Nf3'],
    topLines: [
      { move: 'e2e4', cp: 20, mate: null, pv: ['e2e4', 'e7e5'] },
      { move: 'd2d4', cp: 15, mate: null, pv: ['d2d4', 'd7d5'] },
    ],
    opponentReplyUci: 'e7e5',
    flags: {
      missedMate: false,
      allowedMate: false,
      hungPiece: false,
      missedOpportunity: false,
    },
    ...overrides,
  };
}

describe('Watch key-moment detection and commentary', () => {
  it('flags blunders, major captures, only-moves, mating checks, big swings, and draw-counter start', () => {
    const blunder = detectKeyMoment({
      move: makeMove(),
      record: makeRecord({ class: 'blunder', winPctLoss: 28 }),
    });
    expect(blunder.isKeyMoment).toBe(true);
    expect(blunder.isCritical).toBe(true);
    expect(blunder.reasons).toContain('error');
    expect(blunder.reasons).toContain('big-swing');

    const queenCapture = detectKeyMoment({
      move: makeMove({ captured: 'q', san: 'Qxd5' }),
      record: makeRecord({ class: 'best' }),
    });
    expect(queenCapture.isKeyMoment).toBe(true);
    expect(queenCapture.reasons).toContain('major-capture');

    const onlyMove = detectKeyMoment({
      move: makeMove(),
      record: makeRecord({
        class: 'best',
        topLines: [
          { move: 'e2e4', cp: 350, mate: null, pv: ['e2e4'] },
          { move: 'd2d4', cp: -50, mate: null, pv: ['d2d4'] },
        ],
      }),
    });
    expect(onlyMove.isKeyMoment).toBe(true);
    expect(onlyMove.reasons).toContain('only-move');

    const matingCheck = detectKeyMoment({
      move: makeMove({ san: 'Qh7+' }),
      record: makeRecord({ class: 'best', mateAfter: 2 }),
    });
    expect(matingCheck.reasons).toContain('mating-check');

    const drawStart = buildWatchMoveCommentary({
      move: makeMove(),
      record: makeRecord({ class: 'good' }),
      botName: 'Stockfish ~3000+',
      style: 'simple',
      drawCounterJustStarted: true,
    });
    expect(drawStart.isKeyMoment).toBe(true);
    expect(drawStart.text).toBe(
      'The position is level and neither side can make progress.',
    );
  });
});

describe('Punish detection', () => {
  it('detects when the opponent captures a hung piece on the next move', () => {
    const prevMove = makeMove({
      ply: 10,
      moveNumber: 5,
      color: 'b',
      san: 'Ne4',
      from: 'f6',
      to: 'e4',
      piece: 'n',
    });
    const prevRec = makeRecord({
      ply: 10,
      color: 'b',
      san: 'Ne4',
      uci: 'f6e4',
      opponentReplyUci: 'd3e4',
      class: 'blunder',
      winPctLoss: 35,
      flags: {
        missedMate: false,
        allowedMate: false,
        hungPiece: true,
        missedOpportunity: false,
      },
    });
    const currMove = makeMove({
      ply: 11,
      moveNumber: 6,
      color: 'w',
      san: 'Bxe4',
      from: 'd3',
      to: 'e4',
      piece: 'b',
      captured: 'n',
      fenBefore: 'rnbqkb1r/pppp1ppp/8/4p3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4',
    });
    const currRec = makeRecord({
      ply: 11,
      color: 'w',
      san: 'Bxe4',
      uci: 'd3e4',
      bestMoveUci: 'd3e4',
      bestMoveSan: 'Bxe4',
      class: 'best',
    });

    const result = detectPunishment({
      previousMove: prevMove,
      previousRecord: prevRec,
      previousBotName: 'Ada',
      currentMove: currMove,
      currentRecord: currRec,
      currentBotName: 'Bruno',
      sayNamesMode: 'name',
      botRatings: [1200, 2000],
    });
    expect(result?.kind).toBe('punished');
    expect(result?.sentence).toContain('Ada');
    expect(result?.sentence).toContain('Bruno');
    expect(result?.sentence).toContain('knight');
    expect(result?.sentence).not.toMatch(/Stockfish|~|1200|2000/i);
  });

  it('does not call one half of a trade a won piece', () => {
    const sentence = (fenBefore: string, captured: 'n' | 'p') =>
      detectPunishment({
        previousMove: makeMove({ ply: 10, color: 'b', san: 'Ne4', from: 'f6', to: 'e4', piece: 'n' }),
        previousRecord: makeRecord({ ply: 10, color: 'b', class: 'mistake' }),
        previousBotName: 'Ada',
        currentMove: makeMove({
          ply: 11,
          color: 'w',
          san: 'Bxe4',
          from: 'd3',
          to: 'e4',
          piece: 'b',
          captured,
          fenBefore,
        }),
        currentRecord: makeRecord({ ply: 11, color: 'w', san: 'Bxe4', uci: 'd3e4', class: 'best' }),
        currentBotName: 'Bruno',
      })?.sentence;
    // The knight is guarded by the d5 pawn: bishop for knight.
    expect(sentence('rnbqkb1r/ppp2ppp/8/3pp3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4', 'n')).toBe(
      "Bruno punished Ada's mistake immediately with Bxe4.",
    );
    expect(sentence('rnbqkb1r/pppp1ppp/8/4p3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4', 'n')).toContain('winning the knight');
  });

  it('detects when the opponent misses the punishment', () => {
    const prevMove = makeMove({ ply: 10, moveNumber: 5, color: 'b' });
    const prevRec = makeRecord({
      ply: 10,
      color: 'b',
      class: 'blunder',
      winPctLoss: 30,
    });
    const currMove = makeMove({
      ply: 11,
      moveNumber: 6,
      color: 'w',
      san: 'a3',
      from: 'a2',
      to: 'a3',
    });
    const currRec = makeRecord({
      ply: 11,
      color: 'w',
      san: 'a3',
      uci: 'a2a3',
      bestMoveUci: 'd3e4',
      bestMoveSan: 'Bxe4',
      class: 'mistake',
      winPctLoss: 22,
    });

    const result = detectPunishment({
      previousMove: prevMove,
      previousRecord: prevRec,
      previousBotName: 'Stockfish ~1200',
      currentMove: currMove,
      currentRecord: currRec,
      currentBotName: 'Stockfish ~2000',
    });
    expect(result?.kind).toBe('missed');
    expect(result?.sentence).toContain('missed');
    expect(result?.sentence).toContain('Bxe4');
  });
});

describe('Match report stats, verdicts, and annotated PGN', () => {
  it('computes side-by-side accuracy, verdicts for wins and draws, and annotated PGN', () => {
    const history: GameMove[] = [
      makeMove({ ply: 1, moveNumber: 1, color: 'w', san: 'e4' }),
      makeMove({
        ply: 2,
        moveNumber: 1,
        color: 'b',
        san: 'f6',
        from: 'f7',
        to: 'f6',
      }),
      makeMove({
        ply: 3,
        moveNumber: 2,
        color: 'w',
        san: 'd4',
        from: 'd2',
        to: 'd4',
      }),
      makeMove({
        ply: 4,
        moveNumber: 2,
        color: 'b',
        san: 'g5',
        from: 'g7',
        to: 'g5',
      }),
    ];
    const recordsByPly: Record<number, ClassifiedMoveRecord> = {
      1: makeRecord({ ply: 1, color: 'w', class: 'best', winPctLoss: 0, cpLoss: 0 }),
      2: makeRecord({
        ply: 2,
        color: 'b',
        san: 'f6',
        uci: 'f7f6',
        class: 'inaccuracy',
        winPctLoss: 8,
        cpLoss: 90,
        bestMoveSan: 'e5',
        bestMoveUci: 'e7e5',
      }),
      3: makeRecord({ ply: 3, color: 'w', san: 'd4', class: 'great', winPctLoss: 0, cpLoss: 0 }),
      4: makeRecord({
        ply: 4,
        color: 'b',
        san: 'g5',
        uci: 'g7g5',
        class: 'blunder',
        winPctLoss: 45,
        cpLoss: 500,
        evalAfterCp: -600,
        bestMoveSan: 'd5',
        bestMoveUci: 'd7d5',
      }),
    };

    const winReport = buildWatchMatchReport({
      history,
      recordsByPly,
      whiteBotName: 'Stockfish ~2000',
      blackBotName: 'Stockfish ~800',
      whiteRating: 2000,
      blackRating: 800,
      opening: 'Barnes Defense',
      gameStatus: {
        isGameOver: true,
        isCheck: true,
        outcome: 'checkmate',
        winner: 'w',
        message: 'Checkmate — White wins',
      },
      drawReason: null,
      finalEvalWhite: { cp: null, mate: 1 },
    });

    expect(winReport.white.accuracy).toBeGreaterThan(95);
    expect(winReport.black.counts.blunder).toBe(1);
    expect(winReport.black.biggestMistake?.san).toBe('g5');
    expect(winReport.verdictTitle).toBe('Why Stockfish ~2000 won');
    expect(winReport.verdictText).toContain('blunder');
    expect(winReport.keyMoments.length).toBeGreaterThan(0);

    // Draw verdict (agreement)
    const drawReport = buildWatchMatchReport({
      history: history.slice(0, 2),
      recordsByPly: {
        1: makeRecord({ ply: 1, color: 'w', class: 'best', winPctLoss: 0 }),
        2: makeRecord({ ply: 2, color: 'b', class: 'best', winPctLoss: 0 }),
      },
      whiteBotName: 'Stockfish ~3000+',
      blackBotName: 'Stockfish ~3000+',
      whiteRating: 3000,
      blackRating: 3000,
      opening: 'Open Game',
      gameStatus: {
        isGameOver: true,
        isCheck: false,
        outcome: 'draw',
        winner: null,
        message:
          'Draw by agreement: the position was equal and neither side was making progress.',
      },
      drawReason: 'agreement',
      finalEvalWhite: { cp: 0, mate: null },
    });
    expect(drawReport.verdictTitle).toBe('Why it was a draw');
    expect(drawReport.verdictText).toContain('position stayed level');

    // Annotated PGN includes draw comment & mistake comments
    const pgn = buildAnnotatedWatchPgn({
      history,
      recordsByPly,
      whiteBotName: 'Stockfish ~2000',
      blackBotName: 'Stockfish ~800',
      opening: 'Barnes Defense',
      winner: null,
      drawReason: 'stalemate',
    });
    expect(pgn).toContain('[Result "1/2-1/2"]');
    expect(pgn).toContain('{Draw by stalemate}');
    expect(pgn).toContain('{Blunder, eval -6.0, best d5}');
  });
});

describe('Watch history saving, schema migration, export/import, and Stats exclusion', () => {
  function makeSavedGame(overrides: Partial<SavedGame> = {}): SavedGame {
    return {
      id: 'game-1',
      dateIso: '2026-12-08T12:00:00.000Z',
      title: '',
      pgn: '1. e4 e5 2. Nf3 Nc6',
      finalFen: AFTER_E4_FEN,
      playerColor: 'w',
      skillLevel: 10,
      mode: 'coach',
      result: 'win',
      outcome: 'checkmate',
      resultMessage: 'Checkmate — White wins!',
      moveCount: 2,
      opening: 'Open Game',
      accuracy: 92,
      blunders: 0,
      mistakes: 0,
      inaccuracies: 0,
      takeBacks: 0,
      moveRecords: [
        makeRecord({ ply: 1, color: 'w', class: 'best', winPctLoss: 0 }),
      ],
      ...overrides,
    };
  }

  it('completely excludes Watch games from My Weaknesses stats and practice queue', () => {
    const myGames: SavedGame[] = [
      makeSavedGame({ id: 'p1', result: 'win', accuracy: 90 }),
      makeSavedGame({ id: 'p2', result: 'loss', accuracy: 70 }),
      makeSavedGame({ id: 'p3', result: 'draw', accuracy: 80 }),
    ];

    const watchGames: SavedGame[] = [
      makeSavedGame({
        id: 'w1',
        mode: 'watch',
        result: 'win',
        accuracy: 10,
        blunders: 9,
        drawReason: 'agreement',
        drawReasonLabel: 'Agreement (equal position)',
        moveRecords: [
          makeRecord({
            ply: 1,
            color: 'w',
            class: 'blunder',
            winPctLoss: 60,
          }),
        ],
        watchMeta: {
          whiteRating: 800,
          blackRating: 2000,
          whiteBotName: 'Stockfish ~800',
          blackBotName: 'Stockfish ~2000',
          winner: 'b',
          initialFen: START_FEN,
        },
      }),
    ];

    const statsWithoutWatch = computePlayerStats(myGames);
    const statsWithWatch = computePlayerStats([...myGames, ...watchGames]);

    expect(statsWithWatch.gamesWithRecords).toBe(
      statsWithoutWatch.gamesWithRecords,
    );
    expect(statsWithWatch.wins).toBe(statsWithoutWatch.wins);
    expect(statsWithWatch.draws).toBe(statsWithoutWatch.draws);
    expect(statsWithWatch.losses).toBe(statsWithoutWatch.losses);
    expect(statsWithWatch.averageAccuracy).toBe(
      statsWithoutWatch.averageAccuracy,
    );
    expect(statsWithWatch.accuracyTrend).toHaveLength(
      statsWithoutWatch.accuracyTrend.length,
    );

    const practiceWithoutWatch = buildPracticeQueue(myGames, {});
    const practiceWithWatch = buildPracticeQueue([...myGames, ...watchGames], {});
    expect(practiceWithWatch).toHaveLength(practiceWithoutWatch.length);
  });

  it('migrates v2 games safely alongside v3 Watch games and round-trips through backup validation', () => {
    const legacyV2 = makeSavedGame({ id: 'legacy-1', mode: 'coach' });
    const watchV3 = makeSavedGame({
      id: 'watch-1',
      mode: 'watch',
      result: 'draw',
      drawReason: 'stalemate',
      drawReasonLabel: 'Stalemate',
      watchMeta: {
        whiteRating: 1200,
        blackRating: 2000,
        whiteBotName: 'Stockfish ~1200',
        blackBotName: 'Stockfish ~2000',
        winner: null,
        initialFen: START_FEN,
      },
    });

    const migrated = migrateHistoryPayload({
      version: 2,
      games: [legacyV2, watchV3],
    });
    expect(migrated.version).toBe(HISTORY_SCHEMA_VERSION);
    expect(migrated.games).toHaveLength(2);
    const foundWatch = migrated.games.find((g) => g.id === 'watch-1');
    expect(foundWatch?.mode).toBe('watch');
    expect(foundWatch?.drawReason).toBe('stalemate');
    expect(foundWatch?.watchMeta?.whiteRating).toBe(1200);

    const pgn = formatGamePgn(foundWatch!);
    expect(pgn).toContain('[Result "1/2-1/2"]');
    expect(pgn).toContain('{Draw: Stalemate}');

    // Backup export/import validation keeps Watch games
    const backupJson = JSON.stringify({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-08T12:00:00.000Z',
      games: [legacyV2, watchV3],
      settings: {},
      solvedPractice: {},
    });
    const validated = validateBackupText(backupJson);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.games.some((g) => g.mode === 'watch')).toBe(true);
    }
  });
});
