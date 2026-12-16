export type PuzzleLevelId =
  | 'beginner'
  | 'easy'
  | 'medium'
  | 'hard'
  | 'expert'
  | 'master';

export type PuzzleSelectableLevel = 'auto' | PuzzleLevelId;

export type PuzzleMode = 'practice' | 'streak' | 'rush';

export type PuzzlePracticeLength = 5 | 10 | 20 | 'endless';

export type PuzzleRushMinutes = 3 | 5;

export type PuzzleSolveOutcome =
  | 'solved-clean'
  | 'solved-help'
  | 'failed'
  | 'skipped';

/** Compact tuple stored in public/puzzles/puzzles-<level>.json */
export type CompactPuzzleTuple = [
  id: string,
  fen: string,
  moves: string,
  rating: number,
  themes: string[],
  openingTag: string,
];

export interface PuzzleRecord {
  id: string;
  /** Position BEFORE opponent's first move (which creates the puzzle). */
  fen: string;
  /** UCI moves: moves[0] is opponent's setup move; moves[1], moves[3]... are player's solution. */
  moves: string[];
  rating: number;
  themes: string[];
  openingTag: string;
  level: PuzzleLevelId;
}

export interface PuzzleIndexLevelMeta {
  id: PuzzleLevelId;
  label: string;
  minRating: number;
  maxRating: number;
  count: number;
  file: string;
}

export interface PuzzleIndexJson {
  version: number;
  source: string;
  license: string;
  isTestData: boolean;
  generatedAt: string;
  totalCount: number;
  levels: Record<PuzzleLevelId, PuzzleIndexLevelMeta>;
  themes: Record<string, number>;
}

export interface PuzzleLevelMeta {
  id: PuzzleLevelId;
  label: string;
  rangeLabel: string;
  minRating: number;
  maxRating: number;
}

export const PUZZLE_LEVELS: readonly PuzzleLevelMeta[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    rangeLabel: 'Under 900',
    minRating: 0,
    maxRating: 899,
  },
  {
    id: 'easy',
    label: 'Easy',
    rangeLabel: '900–1199',
    minRating: 900,
    maxRating: 1199,
  },
  {
    id: 'medium',
    label: 'Medium',
    rangeLabel: '1200–1599',
    minRating: 1200,
    maxRating: 1599,
  },
  {
    id: 'hard',
    label: 'Hard',
    rangeLabel: '1600–1999',
    minRating: 1600,
    maxRating: 1999,
  },
  {
    id: 'expert',
    label: 'Expert',
    rangeLabel: '2000–2399',
    minRating: 2000,
    maxRating: 2399,
  },
  {
    id: 'master',
    label: 'Master',
    rangeLabel: '2400+',
    minRating: 2400,
    maxRating: 9999,
  },
] as const;

export function getPuzzleLevelForRating(rating: number): PuzzleLevelId {
  for (const lvl of PUZZLE_LEVELS) {
    if (rating >= lvl.minRating && rating <= lvl.maxRating) {
      return lvl.id;
    }
  }
  return rating < 900 ? 'beginner' : 'master';
}

export function getPuzzleLevelLabel(level: PuzzleSelectableLevel): string {
  if (level === 'auto') return 'Auto';
  return PUZZLE_LEVELS.find((l) => l.id === level)?.label ?? level;
}

export interface PuzzleSettings {
  acceptOtherWinningMoves: boolean;
  showThemeWhileSolving: boolean;
  autoSpeakExplanation: boolean;
  dailyGoal: number;
  countRushStreakInRating: boolean;
  autoAdvanceNext: boolean;
}

export const DEFAULT_PUZZLE_SETTINGS: PuzzleSettings = {
  acceptOtherWinningMoves: true,
  showThemeWhileSolving: false,
  autoSpeakExplanation: true,
  dailyGoal: 5,
  countRushStreakInRating: false,
  autoAdvanceNext: false,
};

export interface PuzzleSessionConfig {
  level: PuzzleSelectableLevel;
  mode: PuzzleMode;
  practiceLength: PuzzlePracticeLength;
  rushMinutes: PuzzleRushMinutes;
  /** Empty string means "Any theme". */
  theme: string;
  /** Special launch mode: daily puzzle or spaced review mistakes queue. */
  special?: 'daily' | 'mistakes' | null;
}

export const DEFAULT_PUZZLE_SESSION_CONFIG: PuzzleSessionConfig = {
  level: 'auto',
  mode: 'practice',
  practiceLength: 10,
  rushMinutes: 3,
  theme: '',
  special: null,
};
