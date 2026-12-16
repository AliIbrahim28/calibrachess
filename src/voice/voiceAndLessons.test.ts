import { describe, expect, it, vi } from 'vitest';
import {
  buildBestMoveLesson,
  buildStrategyLesson,
  buildThreatLesson,
  buildWarningLesson,
} from '../coach/lessons';
import { generateStrategyPlan } from '../coach/strategy';
import { detectThreat } from '../coach/threats';
import {
  clampVoiceRate,
  formatVoiceRate,
  groupSentencesIntoChunks,
  Speaker,
  VOICE_RATE_DEFAULT,
} from './speech';
import { toSpeakable } from './toSpeakable';

describe('toSpeakable', () => {
  it('converts piece moves, captures, checks, and checkmates naturally', () => {
    expect(toSpeakable('Play Nf3')).toBe('Play knight to f three');
    expect(toSpeakable('Qxd5')).toBe('queen takes d five');
    expect(toSpeakable('Qh4#')).toBe('queen to h four checkmate');
    expect(toSpeakable('Bxf7+')).toBe('bishop takes f seven check');
  });

  it('converts castling and promotions naturally', () => {
    expect(toSpeakable('O-O')).toBe('castles kingside');
    expect(toSpeakable('O-O-O')).toBe('castles queenside');
    expect(toSpeakable('O-O+')).toBe('castles kingside check');
    expect(toSpeakable('e8=Q')).toBe('e eight promotes to queen');
    expect(toSpeakable('bxa8=Q#')).toBe(
      'b takes a eight promotes to queen checkmate',
    );
  });

  it('converts evaluations and preserves readable square names without corrupting prose', () => {
    expect(toSpeakable('Eval +1.4 to -0.8')).toBe(
      'Eval plus one point four to minus zero point eight',
    );
    expect(toSpeakable('M3 is winning')).toBe('mate in three is winning');
    expect(toSpeakable('Your pawn on e4 is attacked')).toBe(
      'Your pawn on e four is attacked',
    );
    expect(toSpeakable('A better move was Nf3.')).toBe(
      'A better move was knight to f three.',
    );
  });

  it('removes ellipses and stray newlines without adding extra commas or periods', () => {
    expect(toSpeakable('Wait... Nf3 is +1.4\nand solid.')).toBe(
      'Wait knight to f three is plus one point four and solid.',
    );
    expect(toSpeakable('First idea.\n\nSecond idea…')).toBe(
      'First idea. Second idea',
    );
  });
});

describe('Speaker chunking, rate on every utterance, and immediate queueing', () => {
  it('groups multiple short sentences into chunks up to 180 chars without splitting mid-sentence', () => {
    const s1 = 'You played g4.';
    const s2 = 'This weakens your king.';
    const s3 = 'Play e3 instead to keep your position safe.';
    const shortCombined = `${s1} ${s2} ${s3}`;
    expect(groupSentencesIntoChunks(shortCombined, 180)).toEqual([
      shortCombined,
    ]);

    const longText = [
      'First sentence explains the tactical idea clearly and stays well under the limit.',
      'Second sentence explains why the alternative move protects your king and develops cleanly.',
      'Third sentence summarizes what to look for next time when your opponent attacks the center.',
    ].join(' ');
    const chunks = groupSentencesIntoChunks(longText, 180);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBeLessThanOrEqual(180);
    expect(chunks[1].length).toBeLessThanOrEqual(180);
    // Never split mid-sentence
    expect(chunks[0].endsWith('.')).toBe(true);
    expect(chunks[1].endsWith('.')).toBe(true);
  });

  it('queues all chunks immediately with utterance.rate applied to every utterance and defaults to 1.15x', () => {
    expect(VOICE_RATE_DEFAULT).toBe(1.15);
    expect(clampVoiceRate(0.5)).toBe(0.8);
    expect(clampVoiceRate(2.2)).toBe(1.8);
    expect(formatVoiceRate(1.15)).toBe('1.15x');
    expect(formatVoiceRate(0.8)).toBe('0.8x');
    expect(formatVoiceRate(1.8)).toBe('1.8x');

    const spoken: Array<{ text: string; rate: number; volume: number; voice: unknown }> = [];

    class FakeUtterance {
      text: string;
      rate = 1;
      volume = 1;
      lang = '';
      voice: unknown = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onboundary: ((ev: unknown) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const fakeVoices = [
      { name: 'Cloud English', lang: 'en-US', localService: false },
      { name: 'Local English', lang: 'en-US', localService: true },
    ];

    const synthMock = {
      cancel: vi.fn(),
      speak: vi.fn((u: FakeUtterance) => {
        spoken.push({ text: u.text, rate: u.rate, volume: u.volume, voice: u.voice });
      }),
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: vi.fn(() => fakeVoices),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const prevWindow = globalThis.window;
    const prevUtt = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
    Object.defineProperty(globalThis, 'window', {
      value: { speechSynthesis: synthMock },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      value: FakeUtterance,
      configurable: true,
      writable: true,
    });

    try {
      const speaker = new Speaker();
      // Default voice prefers local English voice
      expect(speaker.getDefaultVoice()?.name).toBe('Local English');

      const multiChunkText = [
        'Sentence one gives a clear overview of the pawn structure in the center of the board.',
        'Sentence two explains why developing your knight helps control key squares right away.',
        'Sentence three gives a practical reminder to check opponent threats before castling.',
      ].join(' ');

      speaker.configure({ rate: 1.6 });
      speaker.speak(multiChunkText);

      // Both chunks were queued at once without waiting for onend!
      expect(spoken.length).toBe(2);
      expect(spoken.every((u) => u.rate === 1.6)).toBe(true);

      // Changing rate applies to every utterance on the next speak()
      spoken.length = 0;
      speaker.configure({ rate: 0.8 });
      speaker.speak(multiChunkText);
      expect(spoken.length).toBe(2);
      expect(spoken.every((u) => u.rate === 0.8)).toBe(true);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
        value: prevUtt,
        configurable: true,
        writable: true,
      });
    }
  });
});

describe('LessonStep builders', () => {
  it('builds a multi-step warning lesson with highlight, red refutation arrow, blue best-move arrow, and line preview', () => {
    const fenBefore =
      'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
    const fenAfter =
      'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2';

    const warning = {
      ply: 3,
      moveRecord: {
        ply: 3,
        san: 'g4',
        uci: 'g2g4',
        color: 'w' as const,
        fenBefore,
        fenAfter,
        evalBeforeCp: -60,
        evalAfterCp: -10000,
        bestMoveUci: 'b1c3',
        bestMoveSan: 'Nc3',
        bestLineSan: ['Nc3', 'Nf6', 'e3'],
        winPctBefore: 44.5,
        winPctAfter: 0,
        winPctLoss: 44.5,
        cpLoss: 9940,
        class: 'blunder' as const,
        flags: {
          hungPiece: false,
          missedMate: false,
          allowedMate: true,
          missedOpportunity: false,
        },
        topLines: [
          {
            move: 'b1c3',
            cp: -60,
            mate: null,
            pv: ['b1c3', 'g8f6', 'e2e3', 'd7d5'],
          },
        ],
        opponentReplyUci: 'd8h4',
        mateBefore: null,
        mateAfter: -1,
      },
      hintLevel: 0 as const,
      bestMoveFrom: 'b1' as const,
      bestMoveTo: 'c3' as const,
      opponentReplySan: 'Qh4#',
      opponentReplyTargetPiece: null,
      opponentReplyTargetSquare: null,
      pattern: 'mate' as const,
    };

    const simpleSteps = buildWarningLesson(warning, 'simple');
    expect(simpleSteps.length).toBeGreaterThanOrEqual(4);
    // Step 1 highlights g4 in red
    expect(simpleSteps[0].highlights[0]).toEqual({ square: 'g4', color: 'red' });
    // Step 2 has red refutation arrow d8 -> h4
    expect(simpleSteps[1].arrows[0]).toEqual({
      from: 'd8',
      to: 'h4',
      color: 'red',
    });
    // Step 3 has blue best-move arrow b1 -> c3 on fenBefore
    expect(simpleSteps[2].arrows[0]).toEqual({
      from: 'b1',
      to: 'c3',
      color: 'blue',
    });
    expect(simpleSteps[2].previewFen).toBe(fenBefore);
    // Step 4+ previews the continuation on temporary FENs
    expect(simpleSteps[3].previewFen).toBeDefined();

    // Detailed adds the pattern takeaway step at the end
    const detailedSteps = buildWarningLesson(warning, 'detailed');
    expect(detailedSteps.length).toBeGreaterThan(simpleSteps.length);
    expect(detailedSteps[detailedSteps.length - 1].text).toContain('Next time');
  });

  it('builds a best-move lesson with blue arrow and line preview', () => {
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    const advice = {
      moveUci: 'g1f3',
      moveSan: 'Nf3',
      from: 'g1' as const,
      to: 'f3' as const,
      evalCp: 35,
      mate: null,
      isOnlyMove: false,
      hasOpportunity: false,
      reasons: ['develops your knight into the game'],
      explanation: 'Nf3 develops your knight into the game.',
      lineSan: ['Nf3', 'Nc6', 'Bb5'],
      lineUci: ['g1f3', 'b8c6', 'f1b5'],
      lineSummary: 'This line keeps the position well-balanced around +0.4.',
      alternatives: [
        { moveSan: 'Nc3', moveUci: 'b1c3', evalCp: 20, mate: null },
      ],
    };

    const steps = buildBestMoveLesson(fen, advice, 'detailed');
    expect(steps[0].arrows[0]).toEqual({ from: 'g1', to: 'f3', color: 'blue' });
    expect(steps[0].text).toContain('Nf3');
    expect(steps[1].text).toContain('develops your knight');
    expect(steps.some((s) => s.previewFen !== undefined)).toBe(true);
    expect(steps[steps.length - 1].text).toContain('Nc3');
  });

  it('builds threat and strategy lessons anchored to real squares', () => {
    const threatFen =
      'r1bqkbnr/pppp1ppp/2n5/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 1 3';
    const threat = detectThreat(threatFen, [
      { move: 'c6e5', cp: 320, mate: null, pv: ['c6e5'] },
    ]);
    const threatSteps = buildThreatLesson(threat);
    expect(threatSteps).toHaveLength(1);
    expect(threatSteps[0].arrows[0]).toEqual({
      from: 'c6',
      to: 'e5',
      color: 'red',
    });
    expect(threatSteps[0].bubbleSquare).toBe('e5');

    const startFen =
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const plan = generateStrategyPlan(startFen, 'w', 0);
    const stratSteps = buildStrategyLesson(startFen, 'w', plan, 'simple');
    expect(stratSteps.length).toBeGreaterThanOrEqual(2);
    expect(stratSteps.every((s) => s.highlights.length > 0)).toBe(true);
  });
});
