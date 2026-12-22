import { describe, expect, it } from 'vitest';
import {
  findLessonMoveId,
  formatMoveLabel,
  upsertLessonLog,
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

describe('formatMoveLabel', () => {
  it('labels white and black moves like a score sheet', () => {
    expect(formatMoveLabel({ moveNumber: 12, color: 'w', san: 'Nf3' })).toBe('12. Nf3');
    expect(formatMoveLabel({ moveNumber: 12, color: 'b', san: 'Nf6' })).toBe('12... Nf6');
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
});
