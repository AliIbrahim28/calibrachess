import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import type { SavedGame } from '../history/storage';
import {
  getReviewVoiceChannel,
  getVoiceChannel,
  getVoiceChannelEnabled,
  LEGACY_VOICE_MUTED_KEY,
  PLAY_VOICE_STORAGE_KEY,
  resetVoiceStoreForTests,
  REVIEW_VOICE_STORAGE_KEY,
  setVoiceChannelEnabled,
  toggleVoiceChannel,
  WATCH_VOICE_STORAGE_KEY,
} from '../voice/voiceStore';
import {
  buildCoachSuggestionArrowDescriptor,
  buildPlayedMoveArrowDescriptor,
  buildThreatArrowDescriptor,
  formatCoachSuggestsSentence,
  formatPlayedSentence,
} from './arrowDescriptors';
import { buildWalkthroughSteps, parseSavedGameMoves } from './walkthrough';
import { deriveReviewOverlays } from './walkthroughState';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

describe('Review independent voice channel (Part 1)', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('window', {
      localStorage: storage,
    });
    resetVoiceStoreForTests();
  });

  it('resolves imported and review games to the dedicated "review" channel and defaults missing/unknown values to ON', () => {
    expect(getReviewVoiceChannel()).toBe('review');
    expect(getVoiceChannel('review')).toBe('review');
    expect(getVoiceChannel('imported', 'w')).toBe('review');
    expect(getVoiceChannel('imported', 'b')).toBe('review');
    expect(getVoiceChannel('imported', 'neither')).toBe('review');

    // Missing storage key -> ON
    expect(getVoiceChannelEnabled('review')).toBe(true);
    // Unknown / undefined channel -> ON (never treated as muted)
    expect(getVoiceChannelEnabled(undefined)).toBe(true);
    expect(getVoiceChannelEnabled('unknown-channel')).toBe(true);
  });

  it('keeps reviewVoiceEnabled completely independent from playVoiceEnabled and watchVoiceEnabled', () => {
    setVoiceChannelEnabled('play', false);
    setVoiceChannelEnabled('watch', false);
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    expect(getVoiceChannelEnabled('review')).toBe(true);

    // Muting review does not affect play or watch
    setVoiceChannelEnabled('play', true);
    setVoiceChannelEnabled('watch', true);
    setVoiceChannelEnabled('review', false);
    expect(getVoiceChannelEnabled('review')).toBe(false);
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(true);

    // Toggle updates state and persists to REVIEW_VOICE_STORAGE_KEY
    const toggled = toggleVoiceChannel('review');
    expect(toggled).toBe(true);
    expect(window.localStorage.getItem(REVIEW_VOICE_STORAGE_KEY)).toBe('true');
  });

  it('does NOT copy legacy single mute keys into reviewVoiceEnabled during migration', () => {
    window.localStorage.setItem(LEGACY_VOICE_MUTED_KEY, 'true');
    window.localStorage.removeItem(PLAY_VOICE_STORAGE_KEY);
    window.localStorage.removeItem(WATCH_VOICE_STORAGE_KEY);
    window.localStorage.removeItem(REVIEW_VOICE_STORAGE_KEY);

    resetVoiceStoreForTests();

    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    // Existing users must still start with review voice ON
    expect(getVoiceChannelEnabled('review')).toBe(true);
  });
});

describe('Arrow descriptor builder & parallel offsets (Part 2 A/B/C/F)', () => {
  const italianFenBeforeBlunder =
    'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

  it('builds played arrows with solid "played" style and accurate owner labels', () => {
    const myArrow = buildPlayedMoveArrowDescriptor({
      from: 'e2',
      to: 'e3',
      san: 'e3',
      moveColor: 'w',
      playerColor: 'w',
      isStudyBothSides: false,
    });
    expect(myArrow.style).toBe('played');
    expect(myArrow.label).toBe('You played e3');
    expect(myArrow.ariaLabel).toContain('Played in the game');

    const oppArrow = buildPlayedMoveArrowDescriptor({
      from: 'b8',
      to: 'c6',
      san: 'Nxc6',
      moveColor: 'b',
      playerColor: 'w',
      isStudyBothSides: false,
    });
    expect(oppArrow.style).toBe('played');
    expect(oppArrow.label).toBe('Opponent played Nxc6');

    const neitherWhite = buildPlayedMoveArrowDescriptor({
      from: 'e2',
      to: 'e4',
      san: 'e4',
      moveColor: 'w',
      playerColor: 'w',
      isStudyBothSides: true,
    });
    expect(neitherWhite.label).toBe('White played e4');

    const neitherBlack = buildPlayedMoveArrowDescriptor({
      from: 'e7',
      to: 'e5',
      san: 'e5',
      moveColor: 'b',
      playerColor: 'w',
      isStudyBothSides: true,
    });
    expect(neitherBlack.label).toBe('Black played e5');
  });

  it('builds coach suggestion arrows with dashed "coach" style, ghost piece, and "Coach suggests ..." label', () => {
    const suggestion = buildCoachSuggestionArrowDescriptor({
      fen: italianFenBeforeBlunder,
      from: 'c2',
      to: 'c3',
      san: 'c3',
    });
    expect(suggestion.style).toBe('coach');
    expect(suggestion.color).toBe('blue');
    expect(suggestion.label).toBe('Coach suggests c3');
    expect(suggestion.ghostPiece).toEqual({
      type: 'p',
      color: 'w',
      square: 'c3',
    });
  });

  it('builds threat arrows with dashed red "threat" style and Threat / Punishment labels', () => {
    const threat = buildThreatArrowDescriptor({
      from: 'd8',
      to: 'g5',
      san: 'Qxg5',
      kind: 'threat',
    });
    expect(threat.style).toBe('threat');
    expect(threat.color).toBe('red');
    expect(threat.label).toBe('Threat: Qxg5');

    const punish = buildThreatArrowDescriptor({
      from: 'd8',
      to: 'g5',
      san: 'Qxg5',
      kind: 'punishment',
    });
    expect(punish.label).toBe('Punishment: Qxg5');
  });

  it('offsets a played arrow and a coach suggestion side-by-side when they share the exact same squares', () => {
    const played = buildPlayedMoveArrowDescriptor({
      from: 'c2',
      to: 'c3',
      san: 'c3',
      moveColor: 'w',
      playerColor: 'w',
      isStudyBothSides: false,
    });
    const overlays = deriveReviewOverlays({
      playedMoveArrow: played,
      walkthroughStep: null,
      bestMoveArrow: {
        from: 'c2',
        to: 'c3',
        key: 'same-sq',
        label: 'Coach suggests c3',
      },
      tryBetter: null,
      isLinePreviewActive: false,
    });

    expect(overlays.arrows).toHaveLength(2);
    expect(overlays.arrows[0].style).toBe('played');
    expect(overlays.arrows[1].style).toBe('coach');
    expect(overlays.arrows[0].parallelOffsetPx).toBe(-7);
    expect(overlays.arrows[1].parallelOffsetPx).toBe(7);
  });
});

describe('Review lesson sentence wording (Part 2 D)', () => {
  it('always names the owner in played and coach-suggestion sentences', () => {
    expect(
      formatPlayedSentence({
        san: 'e3',
        moveColor: 'w',
        playerColor: 'w',
        isStudyBothSides: false,
      }),
    ).toBe('In the game, you played e3.');

    expect(
      formatPlayedSentence({
        san: 'Nxc6',
        moveColor: 'b',
        playerColor: 'w',
        isStudyBothSides: false,
      }),
    ).toBe('In the game, your opponent played Nxc6.');

    expect(
      formatCoachSuggestsSentence({
        bestSan: 'Nxd5',
        isInstead: true,
      }),
    ).toBe('The coach suggests Nxd5 instead.');
  });

  it('generates mistake and opponent walkthrough steps with clear "In the game..." and "The coach suggests..." wording', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. Ng5 Qxg5';
    const savedGame: SavedGame = {
      id: 'wording-test-1',
      dateIso: '2026-12-10T00:00:00.000Z',
      title: 'Italian Game',
      pgn,
      finalFen:
        'r1b1k1nr/pppp1ppp/2n5/2b1p1q1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 5',
      playerColor: 'w',
      skillLevel: 10,
      mode: 'imported',
      result: 'loss',
      outcome: 'resigned',
      resultMessage: 'Resigned',
      moveCount: 4,
      opening: 'Italian Game',
      accuracy: 60,
      blunders: 1,
      mistakes: 0,
      inaccuracies: 0,
      takeBacks: 0,
      moveRecords: [],
      importMeta: {
        source: 'chess.com',
        url: null,
        whiteName: 'me',
        blackName: 'opp',
        whiteRating: 1350,
        blackRating: 1340,
        myName: 'me',
        myRating: 1350,
        opponentName: 'opp',
        opponentRating: 1340,
        timeClass: 'rapid',
        timeControl: '600',
        resultReason: 'resigned',
        initialFen: '',
        sideChoice: 'w',
      },
    };

    const { history } = parseSavedGameMoves(savedGame);
    const mv7 = history[6]; // 4. Ng5
    const rec7: ClassifiedMoveRecord = {
      ply: mv7.ply,
      san: mv7.san,
      uci: `${mv7.from}${mv7.to}`,
      color: 'w',
      fenBefore: mv7.fenBefore,
      fenAfter: mv7.fenAfter,
      class: 'blunder',
      evalBeforeCp: 25,
      evalAfterCp: -450,
      cpLoss: 475,
      mateBefore: null,
      mateAfter: null,
      winPctBefore: 53,
      winPctAfter: 15,
      winPctLoss: 38,
      bestMoveUci: 'c2c3',
      bestMoveSan: 'c3',
      bestLineSan: ['c3', 'Nf6', 'd4'],
      opponentReplyUci: 'd8g5',
      topLines: [
        {
          move: 'c2c3',
          cp: 25,
          mate: null,
          pv: ['c2c3', 'g8f6', 'd2d4', 'e5d4'],
        },
      ],
      flags: {
        hungPiece: true,
        missedMate: false,
        allowedMate: false,
        missedOpportunity: false,
      },
    };

    const steps = buildWalkthroughSteps({
      savedGame,
      history,
      recordsByPly: { [rec7.ply]: rec7 },
      style: 'simple',
      movesAhead: 4,
      lessonLength: 'normal',
      commentOn: 'mistakes-and-key',
      explainOpponent: 'key-moments',
    });

    const mistakeStep = steps.find((s) => s.ply === mv7.ply);
    expect(mistakeStep).toBeDefined();
    const playedSub = mistakeStep!.lessonSteps[0];
    expect(playedSub.text).toMatch(/In the game, you played Ng5/);
    expect(playedSub.arrows.some((a) => a.style === 'played')).toBe(true);

    const bestSub = mistakeStep!.lessonSteps.find((ls) =>
      ls.id.endsWith('-best'),
    );
    expect(bestSub).toBeDefined();
    expect(bestSub!.text).toMatch(/The coach suggests c3 instead\./);
    expect(bestSub!.arrows.some((a) => a.style === 'played')).toBe(true);
    expect(bestSub!.arrows.some((a) => a.style === 'coach' && Boolean(a.ghostPiece))).toBe(true);

    const oppStep = steps.find((s) => s.kind === 'opponent-move' || s.ply === 8);
    expect(oppStep).toBeDefined();
    expect(oppStep!.lessonSteps[0].text).toMatch(
      /In the game, your opponent played Qxg5/,
    );
  });
});
