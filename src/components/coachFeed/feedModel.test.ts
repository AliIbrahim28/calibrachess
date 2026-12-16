import { describe, expect, it } from 'vitest';
import type { MoveClass, MoveRecord } from '../../analysis/types';
import {
  buildCoachFeed,
  findLessonMoveId,
  formatMoveLabel,
  upsertLessonLog,
  type BuildCoachFeedParams,
  type FeedMoveEntry,
  type FeedMoveInput,
  type LessonLogItem,
} from './feedModel';

function move(ply: number, san: string, to: string): FeedMoveInput {
  return {
    ply,
    moveNumber: Math.floor((ply - 1) / 2) + 1,
    color: ply % 2 === 1 ? 'w' : 'b',
    san,
    to: to as FeedMoveInput['to'],
  };
}

function record(ply: number, san: string, cls: MoveClass, bestMoveSan = 'Nf3'): MoveRecord {
  return {
    ply,
    san,
    uci: 'e2e4',
    color: ply % 2 === 1 ? 'w' : 'b',
    fenBefore: '',
    fenAfter: '',
    evalBeforeCp: 0,
    evalAfterCp: 0,
    bestMoveUci: 'g1f3',
    bestMoveSan,
    bestLineSan: [],
    winPctBefore: 50,
    winPctAfter: 50,
    winPctLoss: 0,
    cpLoss: 0,
    class: cls,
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
  };
}

function params(overrides: Partial<BuildCoachFeedParams>): BuildCoachFeedParams {
  return {
    moves: [],
    playerColor: 'w',
    recordsByPly: {},
    unclassifiedPlies: [],
    engineUnavailable: false,
    notes: {},
    lessonLog: [],
    activeLesson: null,
    ...overrides,
  };
}

function moveEntries(entries: ReturnType<typeof buildCoachFeed>): FeedMoveEntry[] {
  return entries.filter((e): e is FeedMoveEntry => e.kind === 'move');
}

describe('formatMoveLabel', () => {
  it('labels white and black moves like a score sheet', () => {
    expect(formatMoveLabel({ moveNumber: 12, color: 'w', san: 'Nf3' })).toBe('12. Nf3');
    expect(formatMoveLabel({ moveNumber: 12, color: 'b', san: 'Nf6' })).toBe('12... Nf6');
  });
});

describe('buildCoachFeed pending messages', () => {
  const moves = [move(1, 'e4', 'e4'), move(2, 'e5', 'e5'), move(3, 'Nf3', 'f3')];

  it('shows only the player moves and marks unanalysed ones as thinking', () => {
    const feed = moveEntries(buildCoachFeed(params({ moves })));
    expect(feed.map((e) => e.moveLabel)).toEqual(['1. e4', '2. Nf3']);
    expect(feed.every((e) => e.status === 'thinking')).toBe(true);
    expect(feed.every((e) => e.text === '')).toBe(true);
  });

  it('replaces the thinking message in place (same id) once classified', () => {
    const before = moveEntries(buildCoachFeed(params({ moves })));
    const after = moveEntries(
      buildCoachFeed(
        params({
          moves,
          recordsByPly: { 3: record(3, 'Nf3', 'best') },
        }),
      ),
    );
    expect(after[1].id).toBe(before[1].id);
    expect(after[1].status).toBe('ready');
    expect(after[1].moveClass).toBe('best');
    expect(after[1].text.length).toBeGreaterThan(0);
    expect(after).toHaveLength(before.length);
  });

  it('ignores a stale record for a different move at the same ply (taken back and replayed)', () => {
    const replayed = [move(1, 'e4', 'e4'), move(2, 'e5', 'e5'), move(3, 'Bc4', 'c4')];
    const feed = moveEntries(
      buildCoachFeed(
        params({ moves: replayed, recordsByPly: { 3: record(3, 'Nf3', 'blunder') } }),
      ),
    );
    expect(feed[1].moveLabel).toBe('2. Bc4');
    expect(feed[1].status).toBe('thinking');
    expect(feed[1].id).not.toBe('move-3-Nf3');
  });

  it('drops the message of a taken-back move with no duplicate left behind', () => {
    const feed = moveEntries(
      buildCoachFeed(params({ moves: moves.slice(0, 2) })),
    );
    expect(feed.map((e) => e.id)).toEqual(['move-1-e4']);
  });

  it('marks moves the analysis gave up on', () => {
    const feed = moveEntries(
      buildCoachFeed(params({ moves, unclassifiedPlies: [3] })),
    );
    expect(feed[1].status).toBe('unclassified');
    expect(feed[1].text).toMatch(/couldn/);
  });

  it('uses captured coach text over the default line', () => {
    const feed = moveEntries(
      buildCoachFeed(
        params({
          moves,
          recordsByPly: { 3: record(3, 'Nf3', 'blunder', 'd4') },
          notes: { 'move-3-Nf3': { text: 'That drops a knight.', detail: 'Bxf3 wins it.' } },
        }),
      ),
    );
    expect(feed[1].text).toBe('That drops a knight.');
    expect(feed[1].detail).toBe('Bxf3 wins it.');
  });

  it('falls back to a short verdict naming the better move', () => {
    const feed = moveEntries(
      buildCoachFeed(
        params({ moves, recordsByPly: { 3: record(3, 'Nf3', 'mistake', 'd4') } }),
      ),
    );
    expect(feed[1].text).toBe('Mistake. d4 was stronger.');
  });
});

describe('lesson log', () => {

  it('appends a new lesson and updates the same lesson in place', () => {
    const first = upsertLessonLog([], [{ id: 'threat-e4', text: 'Watch e4.' }], 3, 'lesson-1');
    expect(first).toHaveLength(1);
    const reworded = upsertLessonLog(
      first,
      [{ id: 'threat-e4', text: 'Your e4 pawn is attacked.' }],
      3,
      'lesson-2',
    );
    expect(reworded).toHaveLength(1);
    expect(reworded[0].id).toBe(first[0].id);
    expect(reworded[0].lines[0].text).toBe('Your e4 pawn is attacked.');
    const unchanged = upsertLessonLog(reworded, [{ id: 'threat-e4', text: 'Your e4 pawn is attacked.' }], 3, 'lesson-1');
    expect(unchanged).toBe(reworded);
  });

  it('drops lessons anchored after an undo', () => {
    const log: LessonLogItem[] = [
      { id: 'a', anchorPly: 2, firstStepId: 'x', lines: [] },
      { id: 'b', anchorPly: 5, firstStepId: 'y', lines: [] },
    ];
    expect(upsertLessonLog(log, [], 3, 'lesson-1').map((l) => l.id)).toEqual(['a']);
  });

  it('matches warning and praise lessons to their move', () => {
    const playerMoves = [move(1, 'e4', 'e4'), move(3, 'Nf3', 'f3')];
    expect(findLessonMoveId('warn-3-played', playerMoves)).toBe('move-3-Nf3');
    expect(findLessonMoveId('praise-Nf3-f3', playerMoves)).toBe('move-3-Nf3');
    expect(findLessonMoveId('threat-e4', playerMoves)).toBeNull();
  });

  it('attaches warning narration to its move and reveals it step by step', () => {
    const moves = [move(1, 'e4', 'e4'), move(2, 'e5', 'e5'), move(3, 'Qh5', 'h5')];
    const lessonLog: LessonLogItem[] = [
      {
        id: 'lesson-w',
        anchorPly: 3,
        firstStepId: 'warn-3-played',
        lines: [
          { id: 'warn-3-played', text: 'You played Qh5.' },
          { id: 'warn-3-why', text: 'The queen comes out too early.' },
        ],
      },
    ];
    const feed = buildCoachFeed(
      params({
        moves,
        recordsByPly: { 3: record(3, 'Qh5', 'inaccuracy') },
        lessonLog,
        activeLesson: { firstStepId: 'warn-3-played', stepIndex: 0 },
      }),
    );
    const entries = moveEntries(feed);
    expect(feed.filter((e) => e.kind === 'lesson')).toHaveLength(0);
    expect(entries[1].lessonLines.map((l) => l.text)).toEqual(['You played Qh5.']);
  });

  it('places a standalone lesson after the move it followed', () => {
    const moves = [move(1, 'e4', 'e4'), move(2, 'e5', 'e5'), move(3, 'Nf3', 'f3'), move(4, 'Nc6', 'c6')];
    const lessonLog: LessonLogItem[] = [
      { id: 'lesson-t', anchorPly: 2, firstStepId: 'threat-e5', lines: [{ id: 'threat-e5', text: 'Black eyes e4.' }] },
    ];
    const feed = buildCoachFeed(params({ moves, lessonLog }));
    expect(feed.map((e) => e.id)).toEqual(['move-1-e4', 'lesson-t', 'move-3-Nf3']);
  });
});
