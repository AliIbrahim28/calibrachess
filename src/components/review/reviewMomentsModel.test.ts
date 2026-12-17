import { describe, expect, it } from 'vitest';
import type { MoveClass, MoveFlags } from '../../analysis/types';
import {
  buildReviewMoments,
  momentCounts,
  momentMoveLabel,
  momentReason,
  momentRows,
  type MomentSourceMove,
} from './reviewMomentsModel';

const noFlags: MoveFlags = { hungPiece: false, missedMate: false, allowedMate: false, missedOpportunity: false };

function mv(ply: number, san: string, cls: MoveClass | null, flags: Partial<MoveFlags> = {}): MomentSourceMove {
  return {
    ply,
    moveNumber: Math.ceil(ply / 2),
    color: ply % 2 === 1 ? 'w' : 'b',
    san,
    record: cls ? { class: cls, flags: { ...noFlags, ...flags } } : null,
  };
}

const game: MomentSourceMove[] = [
  mv(1, 'e4', 'best'),
  mv(2, 'e5', 'best'),
  mv(3, 'Nf3', 'good'),
  mv(4, 'Qh4', 'blunder'),
  mv(5, 'Nxh4', 'great'),
  mv(6, 'd6', 'inaccuracy'),
  mv(7, 'Bc4', 'mistake', { hungPiece: true }),
  mv(8, 'Bg4', 'good'),
  mv(9, 'h3', null),
];

describe('buildReviewMoments', () => {
  it('keeps my mistakes, opponent blunders, great moves and the turning point', () => {
    const moments = buildReviewMoments(game, { playerColor: 'w', bothSides: false, turningPointPly: 8 });
    expect(moments.map((m) => [m.ply, m.kind])).toEqual([
      [4, 'opponent-blunder'],
      [5, 'great'],
      [7, 'mistake'],
      [8, 'turning-point'],
    ]);
    expect(moments[2].reason).toBe('Left a piece hanging');
    expect(moments[1].reason).toBe('The only strong move');
    expect(moments[3].reason).toBe('The game turned here');
  });

  it('treats every move as mine when the review covers both sides', () => {
    const moments = buildReviewMoments(game, { playerColor: 'w', bothSides: true, turningPointPly: null });
    expect(moments.map((m) => m.ply)).toEqual([4, 5, 6, 7]);
    expect(moments.every((m) => m.isPlayerMove)).toBe(true);
    expect(moments[0].kind).toBe('mistake');
  });

  it('never uses a flag reason on a move that is not a mistake', () => {
    expect(momentReason('good', { ...noFlags, hungPiece: true }, 'current')).toBe('A solid move');
    expect(momentReason('blunder', { ...noFlags, allowedMate: true, hungPiece: true }, 'mistake')).toBe(
      'Allowed a forced mate',
    );
  });
});

describe('momentRows', () => {
  const opts = { playerColor: 'w' as const, bothSides: false, turningPointPly: null };
  const moments = buildReviewMoments(game, opts);

  it('inserts the move on the board in order when it is not a moment', () => {
    const rows = momentRows(moments, 6, game, opts);
    expect(rows.map((r) => r.ply)).toEqual([4, 5, 6, 7]);
    expect(rows[2].kind).toBe('current');
  });

  it('adds nothing at the start or when the move is already a moment', () => {
    expect(momentRows(moments, 0, game, opts)).toBe(moments);
    expect(momentRows(moments, 5, game, opts)).toBe(moments);
  });

  it('appends a later move and labels an unanalysed one', () => {
    const rows = momentRows(moments, 9, game, opts);
    expect(rows[rows.length - 1]).toMatchObject({ ply: 9, kind: 'current', moveClass: null, reason: 'Not analyzed yet' });
  });
});

describe('labels', () => {
  it('formats move numbers and counts', () => {
    expect(momentMoveLabel(12, 'w')).toBe('12.');
    expect(momentMoveLabel(12, 'b')).toBe('12…');
    const moments = buildReviewMoments(game, { playerColor: 'w', bothSides: true, turningPointPly: null });
    expect(momentCounts(moments)).toBe('1 blunder · 1 mistake · 1 inaccuracy');
    expect(momentCounts([])).toBe('No mistakes found');
  });
});
