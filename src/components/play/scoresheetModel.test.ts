import { describe, expect, it } from 'vitest';
import type { MoveClass, MoveRecord } from '../../analysis/types';
import { matchOpeningBook } from '../../history/openings';
import type { FeedNote, LessonLogItem } from '../coachFeed/feedModel';
import {
  momentVerdict,
  buildScoresheet,
  indexOfMove,
  newStandout,
  isPlayerMoment,
  isWinningByLess,
  opponentSlipCp,
  shortReason,
  type BuildScoresheetParams,
  type SheetBookItem,
  type SheetItem,
  type SheetMomentItem,
  type SheetMoveInput,
  type SheetRowItem,
} from './scoresheetModel';

function move(ply: number, san: string, to = 'e4'): SheetMoveInput {
  return {
    ply,
    moveNumber: Math.floor((ply - 1) / 2) + 1,
    color: ply % 2 === 1 ? 'w' : 'b',
    san,
    to: to as SheetMoveInput['to'],
  };
}

function record(
  ply: number,
  san: string,
  cls: MoveClass,
  evals: { before?: number; after?: number } = {},
): MoveRecord {
  return {
    ply,
    san,
    uci: 'e2e4',
    color: ply % 2 === 1 ? 'w' : 'b',
    fenBefore: '',
    fenAfter: '',
    evalBeforeCp: evals.before ?? 20,
    evalAfterCp: evals.after ?? 20,
    bestMoveUci: 'g1f3',
    bestMoveSan: 'Nf3',
    bestLineSan: ['Nf3', 'Nc6', 'd4'],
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

function params(overrides: Partial<BuildScoresheetParams>): BuildScoresheetParams {
  return {
    moves: [],
    playerColor: 'w',
    recordsByPly: {},
    unclassifiedPlies: [],
    engineUnavailable: false,
    coachEnabled: true,
    useBook: true,
    notes: {},
    lessonLog: [],
    activeLesson: null,
    ...overrides,
  };
}

const rows = (items: SheetItem[]) =>
  items.filter((i): i is SheetRowItem => i.kind === 'row');
const moments = (items: SheetItem[]) =>
  items.filter((i): i is SheetMomentItem => i.kind === 'moment');

// A non-book start so rows are plain (1. a3 is not in the book).
const offBook = ['a3', 'a6', 'b3', 'b6', 'c3', 'c6', 'd3', 'd6', 'e3', 'e6'];

describe('scoresheet rows', () => {
  it('puts both halves of a move on one row with the player remark and eval', () => {
    const moves = [move(1, 'a3'), move(2, 'a6')];
    const items = buildScoresheet(
      params({ moves, recordsByPly: { 1: record(1, 'a3', 'good', { after: 30 }) } }),
    );
    const [row] = rows(items);
    expect(row.white?.san).toBe('a3');
    expect(row.black?.san).toBe('a6');
    expect(row.remark).toMatchObject({ status: 'ready', tone: 'good', word: 'Good' });
    expect(row.evalText).toBe('+0.3');
  });

  it('shows a thinking remark first and fills the same row in place once classified', () => {
    const moves = [move(1, 'a3')];
    const before = rows(buildScoresheet(params({ moves })));
    expect(before[0].remark?.status).toBe('thinking');
    const after = rows(
      buildScoresheet(params({ moves, recordsByPly: { 1: record(1, 'a3', 'best') } })),
    );
    expect(after[0].id).toBe(before[0].id);
    expect(after[0].playerFeedId).toBe('move-1-a3');
    expect(after[0].remark?.status).toBe('ready');
  });

  it('ignores a stale record for a different move at the same ply', () => {
    const moves = [move(1, 'b3')];
    const items = buildScoresheet(
      params({ moves, recordsByPly: { 1: record(1, 'a3', 'blunder') } }),
    );
    expect(rows(items)[0].remark?.status).toBe('thinking');
    expect(moments(items)).toHaveLength(0);
  });

  it('marks moves the analysis gave up on', () => {
    const moves = [move(1, 'a3')];
    const items = buildScoresheet(params({ moves, unclassifiedPlies: [1] }));
    expect(rows(items)[0].remark).toMatchObject({ status: 'unclassified', word: 'Not checked' });
  });

  it('gives the remark to Black moves when the player has Black', () => {
    const moves = [move(1, 'a3'), move(2, 'a6')];
    const items = buildScoresheet(
      params({
        moves,
        playerColor: 'b',
        recordsByPly: { 2: record(2, 'a6', 'best') },
      }),
    );
    expect(rows(items)[0].remark?.word).toBe('Best');
    expect(rows(items)[0].playerFeedId).toBe('move-2-a6');
  });
});

describe('routine moves vs moments', () => {
  it('keeps best, good and great-free games as plain rows', () => {
    const moves = offBook.map((san, i) => move(i + 1, san));
    const recordsByPly: Record<number, MoveRecord> = {};
    moves.forEach((m) => {
      if (m.color === 'w') recordsByPly[m.ply] = record(m.ply, m.san, m.ply % 4 === 1 ? 'best' : 'good');
    });
    const items = buildScoresheet(params({ moves, recordsByPly }));
    expect(moments(items)).toHaveLength(0);
    expect(rows(items)).toHaveLength(5);
  });

  it('only inaccuracies or worse and great moves are moments', () => {
    expect(isPlayerMoment(record(1, 'a3', 'best'))).toBe(false);
    expect(isPlayerMoment(record(1, 'a3', 'good'))).toBe(false);
    expect(isPlayerMoment(record(1, 'a3', 'inaccuracy'))).toBe(true);
    expect(isPlayerMoment(record(1, 'a3', 'mistake'))).toBe(true);
    expect(isPlayerMoment(record(1, 'a3', 'blunder'))).toBe(true);
    expect(isPlayerMoment(record(1, 'a3', 'great'))).toBe(true);
  });

  it('adds one moment after a blunder and moves the reply to its own row', () => {
    const moves = [move(1, 'a3'), move(2, 'a6'), move(3, 'b3'), move(4, 'b6')];
    const items = buildScoresheet(
      params({
        moves,
        recordsByPly: {
          1: record(1, 'a3', 'good'),
          3: record(3, 'b3', 'blunder', { before: 30, after: -250 }),
        },
        notes: {
          'move-3-b3': {
            text: 'This drops the knight.',
            detail: 'Black can take on c3 with Nf3 out of play. A second sentence. A third one.',
          },
        },
      }),
    );
    expect(items.map((i) => i.kind)).toEqual(['row', 'row', 'moment', 'row']);
    const moment = moments(items)[0];
    expect(moment.verdict).toBe('That gives away 2.8 pawns.');
    expect(moment.body).toBe('Black can take on c3 with Nf3 out of play. A second sentence.');
    expect(moment.highlight).toBe('Nf3');
    expect(moment.evalBefore).toBe('+0.3');
    expect(moment.evalAfter).toBe('-2.5');
    const reply = rows(items)[2];
    expect(reply.continued).toBe(true);
    expect(reply.white).toBeNull();
    expect(reply.black?.san).toBe('b6');
  });

  it('shows the verdict once: the moment carries it, the row only the class word', () => {
    const moves = [move(1, 'a3')];
    const items = buildScoresheet(
      params({
        moves,
        recordsByPly: { 1: record(1, 'a3', 'mistake') },
        notes: { 'move-1-a3': { text: 'Loses a pawn.', detail: null } },
      }),
    );
    expect(rows(items)[0].remark?.word).toBe('Mistake');
    expect(rows(items)[0].remark?.reason).toBeNull();
    // The coach's own headline repeats the class word, so the verdict is built from the record.
    expect(moments(items)[0].verdict).toBe('That gives something away.');
    expect(items.filter((i) => i.kind === 'moment')).toHaveLength(1);
  });

  it('builds short verdicts from flags and the eval swing', () => {
    const base = record(1, 'a3', 'blunder', { before: 50, after: -350 });
    expect(momentVerdict(base)).toBe('That gives away 4 pawns.');
    expect(momentVerdict({ ...base, flags: { ...base.flags, hungPiece: true } })).toBe(
      'That leaves a piece hanging.',
    );
    expect(momentVerdict({ ...base, flags: { ...base.flags, allowedMate: true } })).toBe(
      'That allows a forced mate.',
    );
    expect(momentVerdict(record(1, 'a3', 'mistake', { before: 0, after: -100 }))).toBe(
      'That costs about 1 pawn.',
    );
    expect(momentVerdict(record(1, 'a3', 'great'))).toBe('The one strong move.');
  });

  it('names the better move once, whatever the coach already said', () => {
    const card = (detail: string | null, patch: object = {}) => {
      const moves = [move(1, 'a3')];
      const notes: Record<string, FeedNote> = detail
        ? { 'move-1-a3': { text: 'x', detail } }
        : {};
      const recordsByPly = { 1: { ...record(1, 'a3', 'mistake'), ...patch } };
      return moments(buildScoresheet(params({ moves, notes, recordsByPly })))[0];
    };
    expect(card('Better was Nf3, which wins a pawn.').body).toBe('Better was Nf3, which wins a pawn.');
    expect(card('Your rook on a1 can now be captured by Bxa1.').body).toBe(
      'Your rook on a1 can now be captured by Bxa1. Better was Nf3, then Nc6 d4.',
    );
    // A square in the text is not the move with the same name.
    const e4 = { bestMoveSan: 'e4', bestLineSan: ['e4'] };
    const onSquare = card('Your queen on e4 can now be captured by Nxe4.', e4);
    expect(onSquare.body).toBe('Your queen on e4 can now be captured by Nxe4. Better was e4.');
    expect(indexOfMove(onSquare.body!, 'e4')).toBe(onSquare.body!.lastIndexOf('e4'));
  });

  it('underlines the better move when the coach has no explanation yet', () => {
    const moves = [move(1, 'a3')];
    const items = buildScoresheet(
      params({ moves, recordsByPly: { 1: record(1, 'a3', 'inaccuracy') } }),
    );
    const moment = moments(items)[0];
    expect(moment.body).toBe('Better was Nf3, then Nc6 d4.');
    expect(moment.highlight).toBe('Nf3');
  });

  it('flags an opponent slip of 1.5 pawns or more as a moment', () => {
    const previous = record(1, 'a3', 'good', { after: 20 });
    expect(opponentSlipCp(previous, record(3, 'b3', 'best', { before: 200 }))).toBe(180);
    expect(opponentSlipCp(previous, record(3, 'b3', 'best', { before: 120 }))).toBeNull();
    // Already winning big: not news.
    const winning = record(1, 'a3', 'good', { after: 600 });
    expect(opponentSlipCp(winning, record(3, 'b3', 'best', { before: 900 }))).toBeNull();

    const moves = [move(1, 'a3'), move(2, 'Qh4'), move(3, 'Nf3')];
    const items = buildScoresheet(
      params({
        moves,
        recordsByPly: {
          1: previous,
          3: record(3, 'Nf3', 'best', { before: 600, after: 600 }),
        },
      }),
    );
    const slip = moments(items)[0];
    expect(slip.side).toBe('opponent');
    expect(slip.moveLabel).toBe('1... Qh4');
    expect(slip.body).toContain('Nf3 took it');
    expect(slip.highlight).toBe('Qh4');
  });

  it('keeps a 20-move steady game down to a few moments', () => {
    const moves: SheetMoveInput[] = [];
    const recordsByPly: Record<number, MoveRecord> = {};
    for (let ply = 1; ply <= 40; ply += 1) {
      const san = ply % 2 === 1 ? `a${ply}` : `h${ply}`;
      moves.push(move(ply, san));
      if (ply % 2 === 1) {
        const cls: MoveClass = ply === 13 ? 'mistake' : ply === 29 ? 'inaccuracy' : ply % 3 === 0 ? 'good' : 'best';
        recordsByPly[ply] = record(ply, san, cls);
      }
    }
    const items = buildScoresheet(params({ moves, recordsByPly, useBook: false }));
    expect(moments(items).length).toBe(2);
    expect(rows(items).length).toBe(22);
  });

  it('shows no moments or thinking dots while the coach is off', () => {
    const moves = [move(1, 'a3'), move(2, 'a6'), move(3, 'b3')];
    const items = buildScoresheet(
      params({
        moves,
        coachEnabled: false,
        recordsByPly: { 1: record(1, 'a3', 'blunder') },
      }),
    );
    expect(moments(items)).toHaveLength(0);
    expect(rows(items)[1].remark).toBeNull();
  });
});

describe('winning by less', () => {
  it('is said when a Good move made a won game less won', () => {
    const slower = record(1, 'a3', 'good', { before: 900, after: 700 });
    expect(shortReason(slower)).toBe('still winning, but by less');
  });

  it('is not said about small drops, worse moves, mates or a lost game', () => {
    const quiet = [
      record(1, 'a3', 'good', { before: 700, after: 600 }),
      record(1, 'a3', 'mistake', { before: 900, after: 700 }),
      record(1, 'a3', 'good', { before: -680, after: -880 }),
      { ...record(1, 'a3', 'best', { before: 10000, after: 500 }), mateBefore: 3 },
    ];
    expect(quiet.map(isWinningByLess)).toEqual([false, false, false, false]);
  });
});

describe('opening book group', () => {
  it('matches leading book plies and the longest named line', () => {
    expect(matchOpeningBook(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'])).toEqual({
      plies: 6,
      name: 'Italian Game (Giuoco Piano)',
    });
    expect(matchOpeningBook(['e4', 'e5'])).toEqual({ plies: 2, name: "King's Pawn Game" });
    expect(matchOpeningBook(['e4', 'c5', 'Nf3', 'a6'])).toEqual({ plies: 3, name: 'Sicilian Defense' });
    expect(matchOpeningBook(['a3'])).toEqual({ plies: 0, name: null });
  });

  it('collapses whole book moves into one group and keeps the rest as rows', () => {
    const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6'];
    const moves = sans.map((san, i) => move(i + 1, san));
    const items = buildScoresheet(params({ moves }));
    expect(items.map((i) => i.kind)).toEqual(['book', 'row']);
    const book = items[0] as SheetBookItem;
    expect(book.fromMove).toBe(1);
    expect(book.toMove).toBe(3);
    expect(book.opening).toBe('Italian Game (Giuoco Piano)');
    expect(book.rows).toHaveLength(3);
    expect(book.rows[0].remark?.word).toBe('Book');
  });

  it('reads Book on a known move before its row is folded away', () => {
    const items = buildScoresheet(
      params({ moves: [move(1, 'e4')], recordsByPly: { 1: record(1, 'e4', 'best') } }),
    );
    expect(rows(items)[0].remark?.word).toBe('Book');
  });

  it('shows a hint the player asked for under the folded book, but no other tip', () => {
    const moves = [move(1, 'e4'), move(2, 'e5')];
    const items = buildScoresheet(
      params({
        moves,
        planNotes: [
          { id: 'plan', anchorPly: 2, text: 'Develop.' },
          { id: 'hint-2', anchorPly: 2, text: 'Hint: look at your piece on g1.', asked: true },
        ],
      }),
    );
    expect(items.map((i) => i.id)).toEqual(['book', 'hint-2']);
  });

  it('groups only whole moves and skips the book for custom positions', () => {
    const moves = ['e4', 'e5', 'Nf3'].map((san, i) => move(i + 1, san));
    const items = buildScoresheet(params({ moves }));
    expect(items.map((i) => i.kind)).toEqual(['book', 'row']);
    expect((items[0] as SheetBookItem).toMove).toBe(1);
    const custom = buildScoresheet(params({ moves, useBook: false }));
    expect(custom.map((i) => i.kind)).toEqual(['row', 'row']);
  });

  it('ends the book before a flagged player move', () => {
    const moves = ['e4', 'e5', 'Nf3', 'Nc6'].map((san, i) => move(i + 1, san));
    const items = buildScoresheet(
      params({ moves, recordsByPly: { 3: record(3, 'Nf3', 'mistake') } }),
    );
    expect(items.map((i) => i.kind)).toEqual(['book', 'row', 'moment', 'row']);
  });
});

describe('coach tips', () => {
  it('places a standalone lesson after the move it followed and skips move narration', () => {
    const moves = offBook.slice(0, 4).map((san, i) => move(i + 1, san));
    const lessonLog: LessonLogItem[] = [
      { id: 'lesson-t', anchorPly: 2, firstStepId: 'threat-e5', lines: [{ id: 'threat-e5', text: 'Black eyes e4.' }] },
      { id: 'lesson-w', anchorPly: 3, firstStepId: 'warn-3-played', lines: [{ id: 'w', text: 'You played b3.' }] },
    ];
    const items = buildScoresheet(params({ moves, lessonLog }));
    expect(items.map((i) => i.id)).toEqual(['row-1-a3', 'lesson-t', 'row-3-b3']);
  });

  it('does not repeat a plan tip that a lesson already says', () => {
    const items = buildScoresheet(
      params({
        moves: [move(1, 'a3'), move(2, 'a6')],
        lessonLog: [
          { id: 'l1', anchorPly: 2, firstStepId: 'plan', lines: [{ id: 'p', text: 'Get your knights out.' }] },
        ],
        planNotes: [{ id: 'plan-opening', anchorPly: 1, text: 'Get your knights out.' }],
      }),
    );
    expect(items.filter((i) => i.kind === 'tip').map((i) => i.id)).toEqual(['l1']);
  });

  it('adds plan notes and drops ones anchored after an undo', () => {
    const moves = offBook.slice(0, 2).map((san, i) => move(i + 1, san));
    const items = buildScoresheet(
      params({
        moves,
        planNotes: [
          { id: 'plan-opening', anchorPly: 1, text: 'Get your knights out.' },
          { id: 'plan-middlegame', anchorPly: 5, text: 'Later.' },
        ],
      }),
    );
    expect(items.map((i) => i.id)).toEqual(['row-1-a3', 'plan-opening', 'row-2-a6']);
  });
});

describe('hanging-piece remark', () => {
  const hung = (cls: MoveClass) => {
    const r = record(1, 'Nd5', cls);
    r.flags = { ...r.flags, hungPiece: true };
    return r;
  };

  it('never says a piece is hanging on a Good-or-better move', () => {
    expect(shortReason(hung('good'))).toBeNull();
    expect(shortReason(hung('best'))).toBeNull();
    expect(shortReason(hung('great'))).toBeNull();
  });

  it('keeps the remark on inaccuracies, mistakes and blunders', () => {
    expect(shortReason(hung('inaccuracy'))).toBe('leaves a piece hanging');
    expect(shortReason(hung('blunder'))).toBe('leaves a piece hanging');
  });
});

describe('brilliant moves', () => {
  it('get a card that says what was given up and what it got', () => {
    const moves = [move(1, 'a3')];
    const card = (patch: object) =>
      moments(
        buildScoresheet(
          params({
            moves,
            recordsByPly: { 1: { ...record(1, 'a3', 'brilliant', { after: 400 }), ...patch } },
          }),
        ),
      )[0];
    expect(card({ sacrificed: 'r' })).toMatchObject({
      tagWord: 'Brilliant',
      verdict: 'A real sacrifice, and it works.',
      body: 'You offered your rook, and you are winning.',
    });
    expect(card({ sacrificed: 'q', mateAfter: 3 }).body).toBe(
      'You offered your queen, and it leads to checkmate.',
    );
  });

  it('stay in view until the next move of yours', () => {
    const sheet = (upTo: number) => {
      const sans = ['a3', 'a6', 'b3'].slice(0, upTo);
      return buildScoresheet(
        params({
          moves: sans.map((san, i) => move(i + 1, san)),
          recordsByPly: { 1: record(1, 'a3', 'brilliant'), 3: record(3, 'b3', 'good') },
        }),
      );
    };
    expect(newStandout(sheet(1))?.id).toBe('moment-1-a3');
    expect(newStandout(sheet(2))?.id).toBe('moment-1-a3');
    expect(newStandout(sheet(3))).toBeNull();
  });
});
