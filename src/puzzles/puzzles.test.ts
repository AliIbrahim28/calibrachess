import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  validateBackupText,
} from '../data/exportImport';
import { loadSavedGames } from '../history/storage';
import { computePlayerStats } from '../stats/computeStats';
import {
  getPuzzleVoiceChannel,
  getVoiceChannelEnabled,
  resetVoiceStoreForTests,
  setVoiceChannelEnabled,
} from '../voice/voiceStore';
import { checkPuzzleMove, type AnalyzeFenFn } from './checker';
import {
  selectDailyPuzzleFromList,
  selectDailyPuzzleLevel,
} from './daily';
import {
  buildPuzzleLearningExplanation,
  validatePuzzleGeminiFields,
} from './explain';
import { pickNextPuzzle } from './picker';
import {
  createEmptyPuzzleProgress,
  migratePuzzleProgress,
  recordPuzzleResult,
  savePuzzleSettings,
} from './progress';
import {
  getDueFailedPuzzles,
  isFailedEntryDue,
  SPACED_STAGE_0_PUZZLES,
  SPACED_STAGE_1_PUZZLES,
  SPACED_STAGE_2_MS,
  updateSpacedReviewQueue,
} from './queue';
import {
  computePuzzleRatingUpdate,
  MIN_PUZZLE_RATING,
} from './rating';
import {
  getThemeInfo,
  humanizeThemeTag,
  mapWeaknessKeyToPuzzleTheme,
} from './themes';
import {
  DEFAULT_PUZZLE_SETTINGS,
  getPuzzleLevelForRating,
  type PuzzleIndexJson,
  type PuzzleRecord,
} from './types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function installMockWindowStorage(): Storage {
  const storage = createMemoryStorage();
  vi.stubGlobal('window', { localStorage: storage });
  vi.stubGlobal('localStorage', storage);
  return storage;
}

function makePuzzle(overrides: Partial<PuzzleRecord> = {}): PuzzleRecord {
  return {
    id: 'P001',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4',
    // Black plays a7a6 (setup), White plays h5f7# (mate in 1)
    moves: ['a7a6', 'h5f7'],
    rating: 850,
    level: 'beginner',
    themes: ['mateIn1', 'oneMove', 'short'],
    openingTag: 'Kings_Pawn_Game',
    ...overrides,
  };
}

describe('Puzzles — level bucketing & themes', () => {
  it('buckets Lichess ratings into the 6 levels accurately', () => {
    expect(getPuzzleLevelForRating(600)).toBe('beginner');
    expect(getPuzzleLevelForRating(899)).toBe('beginner');
    expect(getPuzzleLevelForRating(900)).toBe('easy');
    expect(getPuzzleLevelForRating(1199)).toBe('easy');
    expect(getPuzzleLevelForRating(1200)).toBe('medium');
    expect(getPuzzleLevelForRating(1599)).toBe('medium');
    expect(getPuzzleLevelForRating(1600)).toBe('hard');
    expect(getPuzzleLevelForRating(1999)).toBe('hard');
    expect(getPuzzleLevelForRating(2000)).toBe('expert');
    expect(getPuzzleLevelForRating(2399)).toBe('expert');
    expect(getPuzzleLevelForRating(2400)).toBe('master');
    expect(getPuzzleLevelForRating(2850)).toBe('master');
  });

  it('humanizes unknown theme tags safely and maps game weaknesses to puzzle themes', () => {
    expect(humanizeThemeTag('customNewTactic2')).toBe('Custom new tactic 2');
    expect(getThemeInfo('fork').name).toBe('Fork');
    expect(getThemeInfo('totallyUnknownTag').name).toBe('Totally unknown tag');
    expect(mapWeaknessKeyToPuzzleTheme('hung-piece')?.themeId).toBe(
      'hangingPiece',
    );
    expect(mapWeaknessKeyToPuzzleTheme('fork')?.themeId).toBe('fork');
    expect(mapWeaknessKeyToPuzzleTheme('back-rank')?.themeId).toBe(
      'backRankMate',
    );
  });
});

describe('Puzzles — solution checking (exact, wrong, alt mate, alt winning, promotion)', () => {
  // Position after opponent's setup move (White to move, Qxf7#)
  const mateIn1Fen =
    'r1bqkb1r/1ppp1ppp/p1n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 5';

  it('accepts the exact solution move', async () => {
    const res = await checkPuzzleMove({
      fenBeforeMove: mateIn1Fen,
      attemptUci: 'h5f7',
      expectedSolutionUci: 'h5f7',
      puzzleRequiresMate: true,
      acceptOtherWinningMoves: true,
      analyzeFen: null,
    });
    expect(res.kind).toBe('correct');
    if (res.kind === 'correct') {
      expect(res.isMate).toBe(true);
      expect(res.playedSan).toBe('Qxf7#');
    }
  });

  it('rejects a wrong move when it is not winning', async () => {
    const res = await checkPuzzleMove({
      fenBeforeMove: mateIn1Fen,
      attemptUci: 'd2d3',
      expectedSolutionUci: 'h5f7',
      puzzleRequiresMate: true,
      acceptOtherWinningMoves: false,
      analyzeFen: null,
    });
    expect(res.kind).toBe('wrong');
  });

  it('accepts an alternative checkmate even if it differs from the stored solution', async () => {
    // Both Ra8# and Rh8# deliver checkmate in 1 (Black king on e8, White king on e6)
    const twoMatesFen = '4k3/8/4K3/8/8/8/R6R/8 w - - 0 1';
    const res = await checkPuzzleMove({
      fenBeforeMove: twoMatesFen,
      attemptUci: 'h2h8',
      expectedSolutionUci: 'a2a8',
      puzzleRequiresMate: true,
      acceptOtherWinningMoves: false,
      analyzeFen: null,
    });
    expect(res.kind).toBe('correct-mate');
    if (res.kind === 'correct-mate') {
      expect(res.playedSan).toBe('Rh8#');
    }
  });

  it('accepts an alternative winning move via engine when setting is ON and rejects when OFF', async () => {
    // Non-mate tactical position where White has two strong moves
    const fen = '4k3/8/8/8/8/8/4Q2R/4K3 w - - 0 1';
    const mockAnalyze: AnalyzeFenFn = async (targetFen) => {
      if (targetFen === fen) {
        return [
          {
            move: 'e2e4',
            cp: 620,
            mate: null,
            pv: ['e2e4'],
          },
        ];
      }
      // After Black to move, Black is down -600 cp -> White is +600 cp (within 50 cp of 620 & >= +200 cp)
      return [
        {
          move: 'e8d7',
          cp: -600,
          mate: null,
          pv: ['e8d7'],
        },
      ];
    };

    const accepted = await checkPuzzleMove({
      fenBeforeMove: fen,
      attemptUci: 'h2h7',
      expectedSolutionUci: 'e2e4',
      puzzleRequiresMate: false,
      acceptOtherWinningMoves: true,
      analyzeFen: mockAnalyze,
    });
    expect(accepted.kind).toBe('also-winning');
    if (accepted.kind === 'also-winning') {
      expect(accepted.note).toContain('Also a good move');
      expect(accepted.note).toContain('Qe4');
      expect(accepted.opponentReplyUci).toBe('e8d7');
    }

    const rejected = await checkPuzzleMove({
      fenBeforeMove: fen,
      attemptUci: 'h2h7',
      expectedSolutionUci: 'e2e4',
      puzzleRequiresMate: false,
      acceptOtherWinningMoves: false,
      analyzeFen: mockAnalyze,
    });
    expect(rejected.kind).toBe('wrong');
  });

  it('handles promotion moves accurately (e7e8q)', async () => {
    const promoFen = '8/4P1k1/8/8/8/8/8/6K1 w - - 0 1';
    const res = await checkPuzzleMove({
      fenBeforeMove: promoFen,
      attemptUci: 'e7e8q',
      expectedSolutionUci: 'e7e8q',
      puzzleRequiresMate: false,
      acceptOtherWinningMoves: true,
      analyzeFen: null,
    });
    expect(res.kind).toBe('correct');
    if (res.kind === 'correct') {
      expect(res.playedSan).toBe('e8=Q');
    }
  });
});

describe('Puzzles — Elo rating formula', () => {
  it('uses K=40 for first 20 puzzles and K=24 after 20', () => {
    const early = computePuzzleRatingUpdate({
      myRating: 1000,
      puzzleRating: 1000,
      outcome: 'solved-clean',
      hintsUsed: 0,
      ratedCountBefore: 5,
    });
    expect(early.kFactor).toBe(40);
    expect(early.delta).toBe(20);
    expect(early.ratingAfter).toBe(1020);

    const later = computePuzzleRatingUpdate({
      myRating: 1000,
      puzzleRating: 1000,
      outcome: 'solved-clean',
      hintsUsed: 0,
      ratedCountBefore: 25,
    });
    expect(later.kFactor).toBe(24);
    expect(later.delta).toBe(12);
    expect(later.ratingAfter).toBe(1012);
  });

  it('applies help/hint score penalties with a 0.3 floor and leaves skipped unchanged', () => {
    const withOneHint = computePuzzleRatingUpdate({
      myRating: 1000,
      puzzleRating: 1000,
      outcome: 'solved-help',
      hintsUsed: 1,
      ratedCountBefore: 0,
    });
    // Base help score 0.5 - 0.1 = 0.4; (0.4 - 0.5) * 40 = -4
    expect(withOneHint.actualScore).toBeCloseTo(0.4, 5);
    expect(withOneHint.delta).toBe(-4);

    const withManyHints = computePuzzleRatingUpdate({
      myRating: 1000,
      puzzleRating: 1000,
      outcome: 'solved-help',
      hintsUsed: 5,
      ratedCountBefore: 0,
    });
    expect(withManyHints.actualScore).toBeCloseTo(0.3, 5);

    const skipped = computePuzzleRatingUpdate({
      myRating: 1000,
      puzzleRating: 1400,
      outcome: 'skipped',
      hintsUsed: 0,
      ratedCountBefore: 10,
    });
    expect(skipped.delta).toBe(0);
    expect(skipped.ratingAfter).toBe(1000);
  });

  it('never drops below the 400 rating floor', () => {
    const res = computePuzzleRatingUpdate({
      myRating: 405,
      puzzleRating: 400,
      outcome: 'failed',
      hintsUsed: 0,
      ratedCountBefore: 0,
    });
    expect(res.ratingAfter).toBeGreaterThanOrEqual(MIN_PUZZLE_RATING);
  });
});

describe('Puzzles — adaptive picker & reshuffle notice', () => {
  it('picks within ±100 rating band, avoids last 30 puzzles, and reshuffles with notice when exhausted', () => {
    const progress = createEmptyPuzzleProgress();
    const near = makePuzzle({ id: 'NEAR', rating: 840, themes: ['fork'] });
    const far = makePuzzle({ id: 'FAR', rating: 1450, themes: ['fork'] });

    const pickedNear = pickNextPuzzle({
      pool: [near, far],
      level: 'auto',
      myRating: 800,
      themeFilter: '',
      progress,
      rng: () => 0.9,
    });
    expect(pickedNear.puzzle?.id).toBe('NEAR');
    expect(pickedNear.reshuffledNotice).toBeNull();

    // Mark NEAR as seen recently -> FAR should be selected instead
    const withRecent = {
      ...progress,
      history: [
        {
          puzzleId: 'NEAR',
          level: 'beginner' as const,
          puzzleRating: 840,
          outcome: 'solved-clean' as const,
          attempts: 1,
          hintsUsed: 0,
          timeMs: 1000,
          ratingBefore: 800,
          ratingAfter: 820,
          delta: 20,
          themes: ['fork'],
          mode: 'practice' as const,
          dateIso: '2026-05-01T00:00:00Z',
          dateKey: '2026-05-01',
        },
      ],
    };
    const pickedAvoidRecent = pickNextPuzzle({
      pool: [near, far],
      level: 'beginner',
      myRating: 800,
      themeFilter: '',
      progress: withRecent,
      rng: () => 0.9,
    });
    expect(pickedAvoidRecent.puzzle?.id).toBe('FAR');

    // Mark BOTH as solved in manual level -> reshuffle notice triggers!
    const exhausted = {
      ...withRecent,
      solved: {
        NEAR: {
          result: 'solved-clean' as const,
          attempts: 1,
          timeMs: 1000,
          date: '2026-05-01T00:00:00Z',
          level: 'beginner' as const,
        },
        FAR: {
          result: 'solved-clean' as const,
          attempts: 1,
          timeMs: 1000,
          date: '2026-05-01T00:00:00Z',
          level: 'beginner' as const,
        },
      },
    };
    const reshuffled = pickNextPuzzle({
      pool: [near, far],
      level: 'beginner',
      myRating: 800,
      themeFilter: '',
      progress: exhausted,
      rng: () => 0.1,
    });
    expect(reshuffled.puzzle).not.toBeNull();
    expect(reshuffled.reshuffledNotice).toBe(
      'You finished this level, starting over.',
    );
  });

  it('filters strictly by theme when a theme is chosen', () => {
    const progress = createEmptyPuzzleProgress();
    const forkPuzzle = makePuzzle({ id: 'FORK1', themes: ['fork', 'short'] });
    const pinPuzzle = makePuzzle({ id: 'PIN1', themes: ['pin', 'short'] });

    const res = pickNextPuzzle({
      pool: [forkPuzzle, pinPuzzle],
      level: 'beginner',
      myRating: 800,
      themeFilter: 'pin',
      progress,
      rng: () => 0.2,
    });
    expect(res.puzzle?.id).toBe('PIN1');
  });
});

describe('Puzzles — spaced review queue ("My mistakes")', () => {
  it('adds failed puzzles at stage 0 (+3 puzzles), advances on clean solve (+10), and removes after 2 clean solves', () => {
    let queue = updateSpacedReviewQueue({
      queue: [],
      puzzleId: 'M1',
      level: 'easy',
      outcome: 'failed',
      totalPuzzlesSeen: 10,
      nowMs: 1_000_000,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0].stage).toBe(0);
    expect(queue[0].dueAtPuzzleCount).toBe(10 + SPACED_STAGE_0_PUZZLES);
    expect(getDueFailedPuzzles(queue, 12, 1_000_000)).toHaveLength(0);
    expect(getDueFailedPuzzles(queue, 13, 1_000_000)).toHaveLength(1);

    // 1st clean solve advances to stage 1 (+10 puzzles)
    queue = updateSpacedReviewQueue({
      queue,
      puzzleId: 'M1',
      level: 'easy',
      outcome: 'solved-clean',
      totalPuzzlesSeen: 13,
      nowMs: 1_001_000,
    });
    expect(queue).toHaveLength(1);
    expect(queue[0].stage).toBe(1);
    expect(queue[0].cleanSolves).toBe(1);
    expect(queue[0].dueAtPuzzleCount).toBe(13 + SPACED_STAGE_1_PUZZLES);

    // Second stage: due again after 3 days
    const stage2Entry = {
      ...queue[0],
      stage: 2 as const,
      dueAtMs: 2_000_000 + SPACED_STAGE_2_MS,
    };
    expect(isFailedEntryDue(stage2Entry, 999, 2_000_000 + 1000)).toBe(false);
    expect(
      isFailedEntryDue(stage2Entry, 999, 2_000_000 + SPACED_STAGE_2_MS),
    ).toBe(true);

    // 2nd clean solve graduates & removes from queue!
    queue = updateSpacedReviewQueue({
      queue,
      puzzleId: 'M1',
      level: 'easy',
      outcome: 'solved-clean',
      totalPuzzlesSeen: 23,
      nowMs: 1_002_000,
    });
    expect(queue).toHaveLength(0);
  });
});

describe('Puzzles — deterministic daily puzzle', () => {
  it('picks the exact same puzzle for a calendar date offline', () => {
    const idx: PuzzleIndexJson = {
      version: 1,
      generatedAt: '2026-01-01T00:00:00Z',
      source: 'Lichess',
      license: 'CC0',
      isTestData: false,
      totalCount: 30,
      levels: {
        beginner: { id: 'beginner', label: 'Beginner', count: 0, file: 'puzzles-beginner.json', minRating: 0, maxRating: 899 },
        easy: { id: 'easy', label: 'Easy', count: 10, file: 'puzzles-easy.json', minRating: 900, maxRating: 1199 },
        medium: { id: 'medium', label: 'Medium', count: 10, file: 'puzzles-medium.json', minRating: 1200, maxRating: 1599 },
        hard: { id: 'hard', label: 'Hard', count: 10, file: 'puzzles-hard.json', minRating: 1600, maxRating: 1999 },
        expert: { id: 'expert', label: 'Expert', count: 0, file: 'puzzles-expert.json', minRating: 2000, maxRating: 2399 },
        master: { id: 'master', label: 'Master', count: 0, file: 'puzzles-master.json', minRating: 2400, maxRating: 9999 },
      },
      themes: {},
    };
    const list = Array.from({ length: 10 }, (_, i) =>
      makePuzzle({ id: `DAILY_${i}`, rating: 1000 + i * 10, level: 'easy' }),
    );

    const lvl1 = selectDailyPuzzleLevel(idx, '2026-05-14');
    const lvl2 = selectDailyPuzzleLevel(idx, '2026-05-14');
    expect(lvl1).toBe(lvl2);

    const p1 = selectDailyPuzzleFromList(list, '2026-05-14');
    const p2 = selectDailyPuzzleFromList(list, '2026-05-14');
    expect(p1?.id).toBe(p2?.id);
  });
});

describe('Puzzles — independent voice channel', () => {
  beforeEach(() => {
    installMockWindowStorage();
    resetVoiceStoreForTests();
  });

  it('defaults puzzle voice to ON and stays independent from play, watch, and review channels', () => {
    expect(getPuzzleVoiceChannel()).toBe('puzzle');
    expect(getVoiceChannelEnabled('puzzle')).toBe(true);

    // Muting play, watch, and review must NOT mute puzzle
    setVoiceChannelEnabled('play', false);
    setVoiceChannelEnabled('watch', false);
    setVoiceChannelEnabled('review', false);
    expect(getVoiceChannelEnabled('puzzle')).toBe(true);

    // Muting puzzle must NOT change play, watch, or review
    setVoiceChannelEnabled('play', true);
    setVoiceChannelEnabled('puzzle', false);
    expect(getVoiceChannelEnabled('puzzle')).toBe(false);
    expect(getVoiceChannelEnabled('play')).toBe(true);
  });
});

describe('Puzzles — stats isolation, storage migration & backup v4', () => {
  beforeEach(() => {
    installMockWindowStorage();
  });

  it('keeps puzzle results completely separate from saved games and My Weaknesses stats', () => {
    const initial = createEmptyPuzzleProgress();
    const { nextProgress } = recordPuzzleResult({
      progress: initial,
      puzzle: makePuzzle(),
      outcome: 'solved-clean',
      hintsUsed: 0,
      attempts: 1,
      timeMs: 3200,
      mode: 'practice',
      countInRating: true,
    });
    expect(nextProgress.history).toHaveLength(1);
    expect(loadSavedGames()).toHaveLength(0);

    const gameStats = computePlayerStats(loadSavedGames());
    expect(gameStats.gamesWithRecords).toBe(0);
  });

  it('migrates missing or malformed progress safely and exports backup v4 without puzzle JSON or API keys', () => {
    const migrated = migratePuzzleProgress({ rating: 120, streak: -5 });
    expect(migrated.rating).toBe(MIN_PUZZLE_RATING);
    expect(migrated.streak).toBe(0);

    savePuzzleSettings({ ...DEFAULT_PUZZLE_SETTINGS, dailyGoal: 8 });
    const backup = buildBackupPayload();
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(backup.schemaVersion).toBeGreaterThanOrEqual(4);
    expect(backup.puzzleProgress).toBeDefined();
    expect(backup.settings.puzzles).toBeDefined();
    expect(JSON.stringify(backup)).not.toContain('apiKey');

    const validation = validateBackupText(JSON.stringify(backup));
    expect(validation.ok).toBe(true);
  });
});

describe('Puzzles — explanation builder & Gemini move-token validator', () => {
  it('builds a clean template explanation and rejects Gemini output with invented chess moves', () => {
    const puzzle = makePuzzle();
    const expl = buildPuzzleLearningExplanation({
      puzzle,
      outcome: 'solved-clean',
      wrongAttempt: null,
      movesAhead: 4,
      style: 'simple',
    });

    expect(expl.solutionSan).toContain('Qxf7#');
    expect(expl.whyItWorks.length).toBeGreaterThan(10);
    expect(expl.allowedMoveTokens).toContain('Qxf7#');

    const valid = validatePuzzleGeminiFields(
      {
        whyItWorks: 'Qxf7# delivers checkmate right away.',
        wrongAttemptText: '',
        nextTimeTip: 'Always scan checks on f7 first.',
      },
      expl.allowedMoveTokens,
    );
    expect(valid).not.toBeNull();

    const invalid = validatePuzzleGeminiFields(
      {
        whyItWorks: 'You could also try Nf6 and Rg8 to win material.',
        wrongAttemptText: '',
        nextTimeTip: 'Check your tactical ideas.',
      },
      expl.allowedMoveTokens,
    );
    expect(invalid).toBeNull();
  });
});
