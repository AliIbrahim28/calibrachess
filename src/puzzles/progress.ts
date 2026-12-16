import { getLocalDateKey } from './daily';
import {
  getDueFailedPuzzles,
  updateSpacedReviewQueue,
  type FailedPuzzleEntry,
} from './queue';
import {
  computePuzzleRatingUpdate,
  DEFAULT_PUZZLE_RATING,
  MIN_PUZZLE_RATING,
  type PuzzleRatingUpdateResult,
} from './rating';
import { SECONDARY_META_THEMES } from './themes';
import {
  DEFAULT_PUZZLE_SESSION_CONFIG,
  DEFAULT_PUZZLE_SETTINGS,
  PUZZLE_LEVELS,
  type PuzzleLevelId,
  type PuzzleMode,
  type PuzzleRecord,
  type PuzzleSessionConfig,
  type PuzzleSettings,
  type PuzzleSolveOutcome,
} from './types';

export const PUZZLE_PROGRESS_STORAGE_KEY = 'chess-coach-puzzle-progress-v1';
export const PUZZLE_SETTINGS_STORAGE_KEY = 'chess-coach-puzzle-settings-v1';
export const PUZZLE_SESSION_PREFS_KEY = 'chess-coach-puzzle-session-prefs-v1';
export const PUZZLE_PROGRESS_SCHEMA_VERSION = 1;
export const MAX_PUZZLE_HISTORY_ENTRIES = 2000;
export const MIN_PUZZLES_FOR_STATS = 10;

export interface PuzzleHistoryEntry {
  puzzleId: string;
  level: PuzzleLevelId;
  puzzleRating: number;
  outcome: PuzzleSolveOutcome;
  attempts: number;
  hintsUsed: number;
  timeMs: number;
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  themes: string[];
  mode: PuzzleMode;
  dateIso: string;
  dateKey: string;
}

export interface SolvedPuzzleRecord {
  result: PuzzleSolveOutcome;
  attempts: number;
  timeMs: number;
  date: string;
  level: PuzzleLevelId;
  skipCount?: number;
}

export interface PuzzleThemeStat {
  attempts: number;
  solvedClean: number;
  solvedHelp: number;
  failed: number;
  totalTimeMs: number;
}

export interface DailyPuzzleDoneRecord {
  puzzleId: string;
  result: PuzzleSolveOutcome;
  dateIso: string;
}

export interface PuzzleProgress {
  version: number;
  rating: number;
  ratedCount: number;
  totalPuzzlesSeen: number;
  history: PuzzleHistoryEntry[];
  solved: Record<string, SolvedPuzzleRecord>;
  themeStats: Record<string, PuzzleThemeStat>;
  streak: number;
  bestStreak: number;
  bestRush: {
    3: number;
    5: number;
  };
  dailyDone: Record<string, DailyPuzzleDoneRecord>;
  failedQueue: FailedPuzzleEntry[];
}

export function createEmptyPuzzleProgress(): PuzzleProgress {
  return {
    version: PUZZLE_PROGRESS_SCHEMA_VERSION,
    rating: DEFAULT_PUZZLE_RATING,
    ratedCount: 0,
    totalPuzzlesSeen: 0,
    history: [],
    solved: {},
    themeStats: {},
    streak: 0,
    bestStreak: 0,
    bestRush: { 3: 0, 5: 0 },
    dailyDone: {},
    failedQueue: [],
  };
}

/**
 * Safely migrates any raw parsed JSON payload into a valid v1 PuzzleProgress.
 * Never throws; invalid or missing fields fall back cleanly to defaults.
 */
export function migratePuzzleProgress(raw: unknown): PuzzleProgress {
  const base = createEmptyPuzzleProgress();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;

  const rating =
    typeof obj.rating === 'number' && Number.isFinite(obj.rating)
      ? Math.max(MIN_PUZZLE_RATING, Math.round(obj.rating))
      : base.rating;

  const history: PuzzleHistoryEntry[] = Array.isArray(obj.history)
    ? (obj.history as PuzzleHistoryEntry[])
        .filter(
          (h) =>
            h &&
            typeof h === 'object' &&
            typeof h.puzzleId === 'string' &&
            typeof h.outcome === 'string',
        )
        .slice(-MAX_PUZZLE_HISTORY_ENTRIES)
    : [];

  const ratedCount =
    typeof obj.ratedCount === 'number' && Number.isFinite(obj.ratedCount)
      ? Math.max(0, Math.floor(obj.ratedCount))
      : history.filter((h) => h.outcome !== 'skipped').length;

  const totalPuzzlesSeen =
    typeof obj.totalPuzzlesSeen === 'number' &&
    Number.isFinite(obj.totalPuzzlesSeen)
      ? Math.max(history.length, Math.floor(obj.totalPuzzlesSeen))
      : history.length;

  const solved: Record<string, SolvedPuzzleRecord> =
    obj.solved && typeof obj.solved === 'object' && !Array.isArray(obj.solved)
      ? (obj.solved as Record<string, SolvedPuzzleRecord>)
      : {};

  const themeStats: Record<string, PuzzleThemeStat> =
    obj.themeStats &&
    typeof obj.themeStats === 'object' &&
    !Array.isArray(obj.themeStats)
      ? (obj.themeStats as Record<string, PuzzleThemeStat>)
      : {};

  const streak =
    typeof obj.streak === 'number' && Number.isFinite(obj.streak)
      ? Math.max(0, Math.floor(obj.streak))
      : 0;
  const bestStreak =
    typeof obj.bestStreak === 'number' && Number.isFinite(obj.bestStreak)
      ? Math.max(streak, Math.floor(obj.bestStreak))
      : streak;

  const rawRush =
    obj.bestRush && typeof obj.bestRush === 'object'
      ? (obj.bestRush as Record<string, unknown>)
      : {};
  const bestRush = {
    3:
      typeof rawRush['3'] === 'number' && Number.isFinite(rawRush['3'])
        ? Math.max(0, Math.floor(rawRush['3']))
        : 0,
    5:
      typeof rawRush['5'] === 'number' && Number.isFinite(rawRush['5'])
        ? Math.max(0, Math.floor(rawRush['5']))
        : 0,
  };

  const dailyDone: Record<string, DailyPuzzleDoneRecord> =
    obj.dailyDone &&
    typeof obj.dailyDone === 'object' &&
    !Array.isArray(obj.dailyDone)
      ? (obj.dailyDone as Record<string, DailyPuzzleDoneRecord>)
      : {};

  const failedQueue: FailedPuzzleEntry[] = Array.isArray(obj.failedQueue)
    ? (obj.failedQueue as FailedPuzzleEntry[]).filter(
        (f) => f && typeof f === 'object' && typeof f.puzzleId === 'string',
      )
    : [];

  return {
    version: PUZZLE_PROGRESS_SCHEMA_VERSION,
    rating,
    ratedCount,
    totalPuzzlesSeen,
    history,
    solved,
    themeStats,
    streak,
    bestStreak,
    bestRush,
    dailyDone,
    failedQueue,
  };
}

export function loadPuzzleProgress(
  storageKey: string = PUZZLE_PROGRESS_STORAGE_KEY,
): PuzzleProgress {
  if (typeof window === 'undefined') return createEmptyPuzzleProgress();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return createEmptyPuzzleProgress();
    return migratePuzzleProgress(JSON.parse(raw));
  } catch {
    return createEmptyPuzzleProgress();
  }
}

export function savePuzzleProgress(
  progress: PuzzleProgress,
  storageKey: string = PUZZLE_PROGRESS_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed: PuzzleProgress = {
      ...progress,
      version: PUZZLE_PROGRESS_SCHEMA_VERSION,
      history: progress.history.slice(-MAX_PUZZLE_HISTORY_ENTRIES),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function resetPuzzleProgress(
  storageKey: string = PUZZLE_PROGRESS_STORAGE_KEY,
): PuzzleProgress {
  const fresh = createEmptyPuzzleProgress();
  savePuzzleProgress(fresh, storageKey);
  return fresh;
}

/**
 * Records one finished puzzle into PuzzleProgress, returning both the updated
 * progress and the rating update delta.
 */
export function recordPuzzleResult(params: {
  progress: PuzzleProgress;
  puzzle: PuzzleRecord;
  outcome: PuzzleSolveOutcome;
  attempts: number;
  hintsUsed: number;
  timeMs: number;
  mode: PuzzleMode;
  countInRating: boolean;
  isDaily?: boolean;
  nowMs?: number;
}): {
  nextProgress: PuzzleProgress;
  ratingUpdate: PuzzleRatingUpdateResult;
} {
  const {
    progress,
    puzzle,
    outcome,
    attempts,
    hintsUsed,
    timeMs,
    mode,
    countInRating,
    isDaily = false,
    nowMs = Date.now(),
  } = params;

  const nowDate = new Date(nowMs);
  const dateIso = nowDate.toISOString();
  const dateKey = getLocalDateKey(nowDate);

  const shouldRate = countInRating && outcome !== 'skipped';
  const ratingUpdate: PuzzleRatingUpdateResult = shouldRate
    ? computePuzzleRatingUpdate({
        myRating: progress.rating,
        puzzleRating: puzzle.rating,
        outcome,
        hintsUsed,
        ratedCountBefore: progress.ratedCount,
      })
    : {
        ratingBefore: progress.rating,
        ratingAfter: progress.rating,
        delta: 0,
        expectedScore: 0.5,
        actualScore: 0,
        kFactor: 0,
      };

  const nextTotalSeen = progress.totalPuzzlesSeen + 1;
  const prevSolved = progress.solved[puzzle.id];
  const nextSkipCount =
    outcome === 'skipped'
      ? (prevSolved?.skipCount ?? 0) + 1
      : (prevSolved?.skipCount ?? 0);

  // Never downgrade a previous solved-clean marker when merely skipping later
  const nextSolvedRecord: SolvedPuzzleRecord = {
    result:
      outcome === 'skipped' && prevSolved ? prevSolved.result : outcome,
    attempts,
    timeMs,
    date: dateIso,
    level: puzzle.level,
    skipCount: nextSkipCount,
  };

  const nextThemeStats: Record<string, PuzzleThemeStat> = {
    ...progress.themeStats,
  };
  if (outcome !== 'skipped') {
    for (const theme of puzzle.themes) {
      const existing = nextThemeStats[theme] ?? {
        attempts: 0,
        solvedClean: 0,
        solvedHelp: 0,
        failed: 0,
        totalTimeMs: 0,
      };
      nextThemeStats[theme] = {
        attempts: existing.attempts + 1,
        solvedClean:
          existing.solvedClean + (outcome === 'solved-clean' ? 1 : 0),
        solvedHelp: existing.solvedHelp + (outcome === 'solved-help' ? 1 : 0),
        failed: existing.failed + (outcome === 'failed' ? 1 : 0),
        totalTimeMs: existing.totalTimeMs + Math.max(0, timeMs),
      };
    }
  }

  const nextStreak =
    outcome === 'solved-clean'
      ? progress.streak + 1
      : outcome === 'skipped'
        ? progress.streak
        : 0;
  const nextBestStreak = Math.max(progress.bestStreak, nextStreak);

  const nextFailedQueue = updateSpacedReviewQueue({
    queue: progress.failedQueue,
    puzzleId: puzzle.id,
    level: puzzle.level,
    outcome,
    totalPuzzlesSeen: nextTotalSeen,
    recentSkipCountForPuzzle: nextSkipCount,
    nowMs,
  });

  const entry: PuzzleHistoryEntry = {
    puzzleId: puzzle.id,
    level: puzzle.level,
    puzzleRating: puzzle.rating,
    outcome,
    attempts,
    hintsUsed,
    timeMs: Math.max(0, Math.round(timeMs)),
    ratingBefore: ratingUpdate.ratingBefore,
    ratingAfter: ratingUpdate.ratingAfter,
    delta: ratingUpdate.delta,
    themes: puzzle.themes,
    mode,
    dateIso,
    dateKey,
  };

  const nextDailyDone = isDaily
    ? {
        ...progress.dailyDone,
        [dateKey]: {
          puzzleId: puzzle.id,
          result: outcome,
          dateIso,
        },
      }
    : progress.dailyDone;

  const nextProgress: PuzzleProgress = {
    ...progress,
    version: PUZZLE_PROGRESS_SCHEMA_VERSION,
    rating: ratingUpdate.ratingAfter,
    ratedCount: progress.ratedCount + (shouldRate ? 1 : 0),
    totalPuzzlesSeen: nextTotalSeen,
    history: [...progress.history, entry].slice(-MAX_PUZZLE_HISTORY_ENTRIES),
    solved: {
      ...progress.solved,
      [puzzle.id]: nextSolvedRecord,
    },
    themeStats: nextThemeStats,
    streak: nextStreak,
    bestStreak: nextBestStreak,
    dailyDone: nextDailyDone,
    failedQueue: nextFailedQueue,
  };

  return { nextProgress, ratingUpdate };
}

export function recordRushBestScore(
  progress: PuzzleProgress,
  minutes: 3 | 5,
  score: number,
): PuzzleProgress {
  const prev = progress.bestRush[minutes] ?? 0;
  if (score <= prev) return progress;
  return {
    ...progress,
    bestRush: {
      ...progress.bestRush,
      [minutes]: score,
    },
  };
}

export function recordStreakBestScore(
  progress: PuzzleProgress,
  streakScore: number,
): PuzzleProgress {
  if (streakScore <= progress.bestStreak) return progress;
  return {
    ...progress,
    bestStreak: streakScore,
  };
}

export function loadPuzzleSettings(
  storageKey: string = PUZZLE_SETTINGS_STORAGE_KEY,
): PuzzleSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_PUZZLE_SETTINGS };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_PUZZLE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PuzzleSettings>;
    return {
      acceptOtherWinningMoves:
        typeof parsed.acceptOtherWinningMoves === 'boolean'
          ? parsed.acceptOtherWinningMoves
          : DEFAULT_PUZZLE_SETTINGS.acceptOtherWinningMoves,
      showThemeWhileSolving:
        typeof parsed.showThemeWhileSolving === 'boolean'
          ? parsed.showThemeWhileSolving
          : DEFAULT_PUZZLE_SETTINGS.showThemeWhileSolving,
      autoSpeakExplanation:
        typeof parsed.autoSpeakExplanation === 'boolean'
          ? parsed.autoSpeakExplanation
          : DEFAULT_PUZZLE_SETTINGS.autoSpeakExplanation,
      dailyGoal:
        typeof parsed.dailyGoal === 'number' &&
        Number.isFinite(parsed.dailyGoal)
          ? Math.max(1, Math.min(50, Math.round(parsed.dailyGoal)))
          : DEFAULT_PUZZLE_SETTINGS.dailyGoal,
      countRushStreakInRating:
        typeof parsed.countRushStreakInRating === 'boolean'
          ? parsed.countRushStreakInRating
          : DEFAULT_PUZZLE_SETTINGS.countRushStreakInRating,
      autoAdvanceNext:
        typeof parsed.autoAdvanceNext === 'boolean'
          ? parsed.autoAdvanceNext
          : DEFAULT_PUZZLE_SETTINGS.autoAdvanceNext,
    };
  } catch {
    return { ...DEFAULT_PUZZLE_SETTINGS };
  }
}

export function savePuzzleSettings(
  settings: PuzzleSettings,
  storageKey: string = PUZZLE_SETTINGS_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function loadPuzzleSessionPrefs(
  storageKey: string = PUZZLE_SESSION_PREFS_KEY,
): PuzzleSessionConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_PUZZLE_SESSION_CONFIG };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_PUZZLE_SESSION_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PuzzleSessionConfig>;
    const validLevels = new Set([
      'auto',
      'beginner',
      'easy',
      'medium',
      'hard',
      'expert',
      'master',
    ]);
    return {
      level:
        typeof parsed.level === 'string' && validLevels.has(parsed.level)
          ? (parsed.level as PuzzleSessionConfig['level'])
          : DEFAULT_PUZZLE_SESSION_CONFIG.level,
      mode:
        parsed.mode === 'practice' ||
        parsed.mode === 'streak' ||
        parsed.mode === 'rush'
          ? parsed.mode
          : DEFAULT_PUZZLE_SESSION_CONFIG.mode,
      practiceLength:
        parsed.practiceLength === 5 ||
        parsed.practiceLength === 10 ||
        parsed.practiceLength === 20 ||
        parsed.practiceLength === 'endless'
          ? parsed.practiceLength
          : DEFAULT_PUZZLE_SESSION_CONFIG.practiceLength,
      rushMinutes:
        parsed.rushMinutes === 3 || parsed.rushMinutes === 5
          ? parsed.rushMinutes
          : DEFAULT_PUZZLE_SESSION_CONFIG.rushMinutes,
      theme: typeof parsed.theme === 'string' ? parsed.theme : '',
      special: null,
    };
  } catch {
    return { ...DEFAULT_PUZZLE_SESSION_CONFIG };
  }
}

export function savePuzzleSessionPrefs(
  config: PuzzleSessionConfig,
  storageKey: string = PUZZLE_SESSION_PREFS_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        level: config.level,
        mode: config.mode,
        practiceLength: config.practiceLength,
        rushMinutes: config.rushMinutes,
        theme: config.theme,
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export interface PuzzleStatsSummary {
  totalAttempted: number;
  totalSolved: number;
  totalClean: number;
  todaySolved: number;
  dueMistakesCount: number;
  ratingTrendLast30: { index: number; rating: number; delta: number }[];
  solvedPerDayLast14: { dateKey: string; label: string; count: number }[];
  byLevel: {
    level: PuzzleLevelId;
    label: string;
    solvedCount: number;
    attemptedCount: number;
    accuracyPct: number | null;
  }[];
  byTheme: {
    theme: string;
    attempts: number;
    accuracyPct: number;
    avgTimeSec: number;
  }[];
  weakestThemes: string[];
  solvedCountByLevel: Record<PuzzleLevelId, number>;
}

export function computePuzzleStatsSummary(
  progress: PuzzleProgress,
  now: Date = new Date(),
): PuzzleStatsSummary {
  const todayKey = getLocalDateKey(now);
  const nonSkipped = progress.history.filter((h) => h.outcome !== 'skipped');
  const totalAttempted = nonSkipped.length;
  const totalClean = nonSkipped.filter(
    (h) => h.outcome === 'solved-clean',
  ).length;
  const totalSolved = nonSkipped.filter(
    (h) => h.outcome === 'solved-clean' || h.outcome === 'solved-help',
  ).length;
  const todaySolved = nonSkipped.filter(
    (h) =>
      h.dateKey === todayKey &&
      (h.outcome === 'solved-clean' || h.outcome === 'solved-help'),
  ).length;

  const dueMistakesCount = getDueFailedPuzzles(
    progress.failedQueue,
    progress.totalPuzzlesSeen,
    now.getTime(),
  ).length;

  // Rating trend over last 30 rated puzzles
  const ratedHistory = nonSkipped.slice(-30);
  const ratingTrendLast30 = ratedHistory.map((h, idx) => ({
    index: idx + 1,
    rating: h.ratingAfter,
    delta: h.delta,
  }));

  // Solved per day for last 14 days
  const dailyCounts = new Map<string, number>();
  for (const h of nonSkipped) {
    if (h.outcome === 'solved-clean' || h.outcome === 'solved-help') {
      dailyCounts.set(h.dateKey, (dailyCounts.get(h.dateKey) ?? 0) + 1);
    }
  }
  const solvedPerDayLast14: { dateKey: string; label: string; count: number }[] =
    [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    const key = getLocalDateKey(d);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    solvedPerDayLast14.push({
      dateKey: key,
      label,
      count: dailyCounts.get(key) ?? 0,
    });
  }

  // Unique solved counts per level (for Level cards) + accuracy by level
  const solvedCountByLevel: Record<PuzzleLevelId, number> = {
    beginner: 0,
    easy: 0,
    medium: 0,
    hard: 0,
    expert: 0,
    master: 0,
  };
  for (const rec of Object.values(progress.solved)) {
    if (rec.result === 'solved-clean' || rec.result === 'solved-help') {
      if (rec.level in solvedCountByLevel) {
        solvedCountByLevel[rec.level] += 1;
      }
    }
  }

  const byLevel = PUZZLE_LEVELS.map((lvl) => {
    const items = nonSkipped.filter((h) => h.level === lvl.id);
    const solvedInLvl = items.filter(
      (h) => h.outcome === 'solved-clean' || h.outcome === 'solved-help',
    ).length;
    return {
      level: lvl.id,
      label: lvl.label,
      solvedCount: solvedCountByLevel[lvl.id],
      attemptedCount: items.length,
      accuracyPct:
        items.length > 0 ? Math.round((solvedInLvl / items.length) * 100) : null,
    };
  });

  // Theme accuracy & average time (tactical themes first, min 1 attempt)
  const byTheme = Object.entries(progress.themeStats)
    .filter(([theme, st]) => st.attempts > 0 && !SECONDARY_META_THEMES.has(theme))
    .map(([theme, st]) => {
      const solvedN = st.solvedClean + st.solvedHelp;
      return {
        theme,
        attempts: st.attempts,
        accuracyPct: Math.round((solvedN / st.attempts) * 100),
        avgTimeSec:
          st.attempts > 0
            ? Math.round((st.totalTimeMs / st.attempts / 1000) * 10) / 10
            : 0,
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.attempts - a.attempts);

  const weakestThemes = byTheme
    .filter((t) => t.attempts >= 2 && t.accuracyPct < 80)
    .slice(0, 5)
    .map((t) => t.theme);

  return {
    totalAttempted,
    totalSolved,
    totalClean,
    todaySolved,
    dueMistakesCount,
    ratingTrendLast30,
    solvedPerDayLast14,
    byLevel,
    byTheme,
    weakestThemes,
    solvedCountByLevel,
  };
}
