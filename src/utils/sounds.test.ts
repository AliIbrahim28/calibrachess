import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SOUND_SETTINGS,
  isSoundEnabledForEvent,
  playSound,
  type AnySoundEvent,
  type SoundSettings,
} from './sounds';

const ALL_ON: SoundSettings = {
  ...DEFAULT_SOUND_SETTINGS,
  ranks: {
    brilliant: true,
    excellent: true,
    great: true,
    best: true,
    good: true,
    inaccuracy: true,
    mistake: true,
    blunder: true,
  },
};

describe('sound settings gating', () => {
  it('plays board, game and coach-moment sounds by default', () => {
    const events = [
      'move',
      'capture',
      'castle',
      'check',
      'win',
      'loss',
      'draw',
      'great',
      'mistake',
      'blunder',
    ] as const;

    for (const event of events) {
      expect(
        isSoundEnabledForEvent(event, DEFAULT_SOUND_SETTINGS, false),
      ).toBe(true);
    }
  });

  it('keeps ordinary move grades quiet by default (chimes only for coach moments)', () => {
    for (const event of ['best', 'good', 'inaccuracy'] as const) {
      expect(
        isSoundEnabledForEvent(event, DEFAULT_SOUND_SETTINGS, false),
      ).toBe(false);
    }
  });

  it('honours the saved mute in the settings as well as the master flag', () => {
    const muted: SoundSettings = { ...DEFAULT_SOUND_SETTINGS, muted: true };
    expect(isSoundEnabledForEvent('move', muted, false)).toBe(false);
    expect(isSoundEnabledForEvent('blunder', muted, false)).toBe(false);
  });

  it('silences every sound when master mute is ON regardless of per-sound settings', () => {
    expect(isSoundEnabledForEvent('move', DEFAULT_SOUND_SETTINGS, true)).toBe(
      false,
    );
    expect(isSoundEnabledForEvent('check', DEFAULT_SOUND_SETTINGS, true)).toBe(
      false,
    );
    expect(isSoundEnabledForEvent('win', DEFAULT_SOUND_SETTINGS, true)).toBe(
      false,
    );
    expect(
      isSoundEnabledForEvent('blunder', DEFAULT_SOUND_SETTINGS, true),
    ).toBe(false);
  });

  it('respects individual category toggles and per-rank toggles independently', () => {
    const custom: SoundSettings = {
      moveAndCapture: false,
      check: true,
      gameOver: false,
      moveRanks: true,
      ranks: {
        ...ALL_ON.ranks,
        good: false,
        blunder: true,
      },
      volume: 0.6,
      muted: false,
    };

    expect(isSoundEnabledForEvent('move', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('capture', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('check', custom, false)).toBe(true);
    expect(isSoundEnabledForEvent('win', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('loss', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('draw', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('good', custom, false)).toBe(false);
    expect(isSoundEnabledForEvent('blunder', custom, false)).toBe(true);
    expect(isSoundEnabledForEvent('best', custom, false)).toBe(true);

    // Master moveRanks OFF disables all rank sounds while keeping per-rank prefs intact
    const ranksMuted: SoundSettings = { ...custom, moveRanks: false };
    expect(isSoundEnabledForEvent('blunder', ranksMuted, false)).toBe(false);
    expect(isSoundEnabledForEvent('best', ranksMuted, false)).toBe(false);
    expect(ranksMuted.ranks.blunder).toBe(true);
  });
});

describe('Web Audio sound synthesis', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('synthesizes distinct frequency profiles for all game events and move ranks without errors', () => {
    const callsByEvent: Record<string, { type: string; freqs: number[] }[]> = {};
    let currentLog: { type: string; freqs: number[] }[] = [];

    class MockAudioContext {
      currentTime = 0;
      sampleRate = 44100;
      state = 'running';
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createBuffer(_ch: number, len: number) {
        return { getChannelData: () => new Float32Array(len) };
      }
      createBufferSource() {
        return {
          buffer: null,
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
      createBiquadFilter() {
        return {
          type: 'lowpass',
          frequency: { setValueAtTime: vi.fn() },
          Q: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
      createOscillator() {
        const entry = { type: 'sine', freqs: [] as number[] };
        currentLog.push(entry);
        return {
          set type(val: string) {
            entry.type = val;
          },
          get type() {
            return entry.type;
          },
          frequency: {
            setValueAtTime: (f: number) => {
              entry.freqs.push(f);
            },
            exponentialRampToValueAtTime: (f: number) => {
              entry.freqs.push(f);
            },
          },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
    }

    vi.stubGlobal('window', {
      AudioContext: MockAudioContext,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const events: AnySoundEvent[] = [
      'move',
      'capture',
      'castle',
      'check',
      'win',
      'loss',
      'draw',
      'great',
      'best',
      'good',
      'inaccuracy',
      'mistake',
      'blunder',
    ];

    for (const event of events) {
      currentLog = [];
      const played = playSound(event, ALL_ON, false);
      expect(played).toBe(true);
      expect(currentLog.length).toBeGreaterThan(0);
      callsByEvent[event] = currentLog;
    }

    // Confirm every single event has a distinct acoustic signature
    const signatures = events.map((e) => JSON.stringify(callsByEvent[e]));
    expect(new Set(signatures).size).toBe(events.length);

    // Confirm silencing master mute produces zero oscillator calls
    currentLog = [];
    expect(playSound('blunder', DEFAULT_SOUND_SETTINGS, true)).toBe(false);
    expect(currentLog).toHaveLength(0);
  });
});
