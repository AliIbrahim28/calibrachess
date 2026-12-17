/**
 * The Puzzles coach feed (Batch 3 P8). One short row per moment of a
 * puzzle: progress, a good move, a wrong move, a hint, the result.
 * Rows never repeat back to back, progress notes replace each other
 * instead of piling up, and every new puzzle starts a fresh feed.
 */

export type PuzzleFeedKind =
  | 'progress'
  | 'good'
  | 'info'
  | 'wrong'
  | 'hint'
  | 'solved'
  | 'failed';

export interface PuzzleFeedRow {
  id: number;
  kind: PuzzleFeedKind;
  text: string;
  /** Hint number (1-3) on hint rows. */
  level?: number;
}

export interface PuzzleFeedState {
  rows: PuzzleFeedRow[];
  nextId: number;
}

export type PuzzleFeedTone = 'neutral' | 'good' | 'wrong' | 'info';

export type PuzzleFeedAction =
  | { type: 'reset'; text: string }
  | { type: 'banner'; tone: PuzzleFeedTone; text: string }
  | { type: 'hint'; level: number; text: string }
  | { type: 'finish'; failed: boolean; text: string };

export const PUZZLE_FEED_MAX_ROWS = 20;

export const PUZZLE_FEED_LABEL: Record<PuzzleFeedKind, string> = {
  progress: 'Your move',
  good: 'Correct',
  info: 'Also works',
  wrong: 'Not this',
  hint: 'Hint',
  solved: 'Solved',
  failed: 'Solution',
};

export function startPuzzleFeed(text: string): PuzzleFeedState {
  return { rows: [{ id: 0, kind: 'progress', text }], nextId: 1 };
}

function kindForTone(tone: PuzzleFeedTone): PuzzleFeedKind {
  if (tone === 'good') return 'good';
  if (tone === 'wrong') return 'wrong';
  if (tone === 'info') return 'info';
  return 'progress';
}

export function appendPuzzleFeedRow(
  state: PuzzleFeedState,
  kind: PuzzleFeedKind,
  text: string,
  level?: number,
): PuzzleFeedState {
  const clean = text.trim();
  if (!clean) return state;
  const last = state.rows[state.rows.length - 1];
  if (last && last.kind === kind && last.text === clean && last.level === level) {
    return state;
  }
  const row: PuzzleFeedRow = { id: state.nextId, kind, text: clean };
  if (level !== undefined) row.level = level;
  const keep =
    last && last.kind === 'progress' && kind === 'progress'
      ? state.rows.slice(0, -1)
      : state.rows;
  return {
    rows: [...keep, row].slice(-PUZZLE_FEED_MAX_ROWS),
    nextId: state.nextId + 1,
  };
}

export function puzzleFeedReducer(
  state: PuzzleFeedState,
  action: PuzzleFeedAction,
): PuzzleFeedState {
  switch (action.type) {
    case 'reset':
      return { rows: [{ id: state.nextId, kind: 'progress', text: action.text }], nextId: state.nextId + 1 };
    case 'banner':
      return appendPuzzleFeedRow(state, kindForTone(action.tone), action.text);
    case 'hint':
      return appendPuzzleFeedRow(state, 'hint', action.text, action.level);
    case 'finish':
      return appendPuzzleFeedRow(state, action.failed ? 'failed' : 'solved', action.text);
    default:
      return state;
  }
}

/** Label shown in front of a row ("Hint 2/3" for hints). */
export function puzzleFeedLabel(row: PuzzleFeedRow): string {
  if (row.kind === 'hint' && row.level) return `Hint ${row.level}/3`;
  return PUZZLE_FEED_LABEL[row.kind];
}
