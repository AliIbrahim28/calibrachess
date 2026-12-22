import { describe, expect, it } from 'vitest';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import type { MoveRecord as GameMove } from '../game/types';
import { buildWatchMoveCommentary } from '../watch/commentary';
import {
  filterBotNameInput,
  formatBotDisplayLabel,
  MAX_BOT_NAME_LENGTH,
  normalizeBotName,
  suggestBotNamePair,
} from '../watch/names';
import { detectPunishment } from '../watch/punish';
import { cleanCommentary } from './cleanCommentary';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_NF3_FEN =
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1';

function makeMove(overrides: Partial<GameMove> = {}): GameMove {
  return {
    ply: 1,
    moveNumber: 1,
    color: 'w',
    from: 'g1',
    to: 'f3',
    san: 'Nf3',
    fenBefore: START_FEN,
    fenAfter: AFTER_NF3_FEN,
    piece: 'n',
    ...overrides,
  };
}

function makeRecord(
  overrides: Partial<ClassifiedMoveRecord> = {},
): ClassifiedMoveRecord {
  return {
    ply: 1,
    san: 'Nf3',
    uci: 'g1f3',
    color: 'w',
    fenBefore: START_FEN,
    fenAfter: AFTER_NF3_FEN,
    evalBeforeCp: 20,
    evalAfterCp: 25,
    mateBefore: null,
    mateAfter: null,
    winPctBefore: 51,
    winPctAfter: 51,
    cpLoss: 0,
    winPctLoss: 0,
    class: 'best',
    bestMoveUci: 'g1f3',
    bestMoveSan: 'Nf3',
    bestLineSan: ['Nf3', 'd5', 'd4'],
    topLines: [
      { move: 'g1f3', cp: 25, mate: null, pv: ['g1f3', 'd7d5'] },
      { move: 'e2e4', cp: 20, mate: null, pv: ['e2e4', 'e7e5'] },
    ],
    opponentReplyUci: 'd7d5',
    flags: {
      missedMate: false,
      allowedMate: false,
      hungPiece: false,
      missedOpportunity: false,
    },
    ...overrides,
  };
}

describe('Bot name validation and suggestions (src/watch/names.ts)', () => {
  it('enforces max length 12, allowed characters, trimming, and empty fallback', () => {
    expect(normalizeBotName('  Ada-1  ', 'w')).toBe('Ada-1');
    expect(normalizeBotName('Ada!@#_$%^&*', 'w')).toBe('Ada');
    expect(normalizeBotName('SuperLongName12345', 'w').length).toBeLessThanOrEqual(
      MAX_BOT_NAME_LENGTH,
    );
    expect(normalizeBotName('   ', 'w')).toBe('White');
    expect(normalizeBotName('!!!', 'b')).toBe('Black');
    expect(normalizeBotName(undefined, 'b')).toBe('Black');
    expect(filterBotNameInput('Bruno!! 2025 extra')).toBe('Bruno 2025 e');
  });

  it('suggests two distinct friendly names and formats display labels with approx rating', () => {
    const pair = suggestBotNamePair('Ada', 'Bruno');
    expect(pair.whiteName).not.toBe(pair.blackName);
    expect(pair.whiteName.length).toBeLessThanOrEqual(MAX_BOT_NAME_LENGTH);
    expect(pair.blackName.length).toBeLessThanOrEqual(MAX_BOT_NAME_LENGTH);
    expect(formatBotDisplayLabel('Ada', 2000)).toBe('Ada ~2000');
    expect(formatBotDisplayLabel('Bruno', 3000)).toBe('Bruno ~3000+');
  });
});

describe('cleanCommentary sanitizer (src/voice/cleanCommentary.ts)', () => {
  it('removes Stockfish, ratings, tilde, Lvl/level N, and approximately while keeping chess content', () => {
    const c1 = cleanCommentary('Stockfish White ~2000 played Nf3', {
      botRatings: [2000],
    });
    expect(c1).toBe('White played Nf3');
    expect(c1).not.toMatch(/Stockfish|~|2000/i);

    const c2 = cleanCommentary('Ada (~1600) plays e4, eval is +1.4.', {
      botRatings: [1600],
    });
    expect(c2).toBe('Ada plays e4, eval is +1.4.');

    const c3 = cleanCommentary(
      'Stockfish Lvl 12 (approximately 1600 rated) moves to e4 with +1.4 advantage.',
      { botRatings: [1600] },
    );
    expect(c3).not.toMatch(/Stockfish|Lvl|level|approximately|approx|1600|rated/i);
    expect(c3).toContain('e4');
    expect(c3).toContain('+1.4');
  });

  it('strips bare bot rating numbers but preserves unrelated 4-digit numbers', () => {
    const cleaned = cleanCommentary(
      'Like the 1972 game, 2000 plays Nf3 on e4 for +1.4.',
      { botRatings: [800, 2000] },
    );
    expect(cleaned).toContain('1972');
    expect(cleaned).toContain('Nf3');
    expect(cleaned).toContain('e4');
    expect(cleaned).toContain('+1.4');
    expect(cleaned).not.toContain('2000');
  });

  it('deduplicates repeated bot names when dedupeNames is provided', () => {
    const cleaned = cleanCommentary(
      'Ada played poorly and Ada missed d4.',
      { dedupeNames: ['Ada'] },
    );
    const matches = cleaned.match(/\bAda\b/g) ?? [];
    expect(matches.length).toBe(1);
  });
});

describe('sentence starts', () => {
  it('are capitalized, but moves are left alone', () => {
    const text = 'Ada plays d5. Ada left the bishop hanging. exd5 took it. e4 was better.';
    expect(cleanCommentary(text, { dedupeNames: ['Ada'] })).toBe(
      'Ada plays d5. It left the bishop hanging. exd5 took it. e4 was better.',
    );
  });
});

describe('Commentary name rules (at most once, consecutive omit, sayNamesMode)', () => {
  it('uses each bot name at most once per commentary and omits on consecutive same-bot commentary', () => {
    const blunder1 = buildWatchMoveCommentary({
      move: makeMove({ color: 'w', san: 'g4', from: 'g2', to: 'g4', piece: 'p' }),
      record: makeRecord({
        color: 'w',
        san: 'g4',
        uci: 'g2g4',
        class: 'blunder',
        winPctLoss: 30,
        bestMoveSan: 'Nf3',
        bestMoveUci: 'g1f3',
      }),
      botName: 'Ada',
      style: 'detailed',
      sayNamesMode: 'name',
      previousCommentedSide: 'b',
      botRatings: [800, 2000],
    });

    const adaCount = (blunder1.text.match(/\bAda\b/g) ?? []).length;
    expect(adaCount).toBe(1);
    expect(blunder1.text).not.toMatch(/Stockfish|~|800|2000|approx|Lvl/i);

    // Second commentary in a row for the same bot ('w') omits the name
    const blunder2 = buildWatchMoveCommentary({
      move: makeMove({ color: 'w', san: 'f3', from: 'f2', to: 'f3', piece: 'p' }),
      record: makeRecord({
        color: 'w',
        san: 'f3',
        uci: 'f2f3',
        class: 'blunder',
        winPctLoss: 25,
        bestMoveSan: 'd4',
        bestMoveUci: 'd2d4',
      }),
      botName: 'Ada',
      style: 'simple',
      sayNamesMode: 'name',
      previousCommentedSide: 'w',
      botRatings: [800, 2000],
    });
    expect(blunder2.text).not.toContain('Ada');
  });

  it('respects Color only and Never settings in commentary and punish sentences', () => {
    const colorOnly = buildWatchMoveCommentary({
      move: makeMove({ color: 'w', san: 'g4', from: 'g2', to: 'g4', piece: 'p' }),
      record: makeRecord({
        color: 'w',
        san: 'g4',
        uci: 'g2g4',
        class: 'mistake',
        winPctLoss: 18,
      }),
      botName: 'Ada',
      style: 'simple',
      sayNamesMode: 'color',
      previousCommentedSide: 'b',
    });
    expect(colorOnly.text).toContain('White');
    expect(colorOnly.text).not.toContain('Ada');

    const never = buildWatchMoveCommentary({
      move: makeMove({ color: 'w', san: 'g4', from: 'g2', to: 'g4', piece: 'p' }),
      record: makeRecord({
        color: 'w',
        san: 'g4',
        uci: 'g2g4',
        class: 'mistake',
        winPctLoss: 18,
      }),
      botName: 'Ada',
      style: 'simple',
      sayNamesMode: 'never',
      previousCommentedSide: 'b',
    });
    expect(never.text).not.toContain('Ada');
    expect(never.text).not.toContain('White');

    const punish = detectPunishment({
      previousMove: makeMove({ ply: 10, color: 'w', san: 'Ne4', piece: 'n' }),
      previousRecord: makeRecord({
        ply: 10,
        color: 'w',
        opponentReplyUci: 'd3e4',
        class: 'blunder',
        flags: {
          missedMate: false,
          allowedMate: false,
          hungPiece: true,
          missedOpportunity: false,
        },
      }),
      previousBotName: 'Ada',
      currentMove: makeMove({
        ply: 11,
        color: 'b',
        san: 'Bxe4',
        captured: 'n',
        from: 'd3',
        to: 'e4',
        fenBefore: 'rnbqkb1r/pppp1ppp/8/4p3/4n3/3B4/PPPP1PPP/RNBQK1NR w KQkq - 0 4',
      }),
      currentRecord: makeRecord({
        ply: 11,
        color: 'b',
        class: 'best',
        bestMoveUci: 'd3e4',
      }),
      currentBotName: 'Bruno',
      sayNamesMode: 'name',
      botRatings: [800, 2000],
    });
    expect(punish?.sentence).toBe(
      'Ada left the knight hanging and Bruno took it.',
    );
  });
});
