import { afterEach, describe, expect, it, vi } from 'vitest';
import { Engine } from './Engine';
import {
  BOT_STRENGTH_LEVELS,
  clampBotRating,
  formatApproxRating,
  formatBotName,
  parseUciStrengthCapabilities,
  resolveBotEnginePlan,
} from './strength';

const STOCKFISH_CAPS = parseUciStrengthCapabilities([
  'id name Stockfish 19',
  'option name Skill Level type spin default 20 min 0 max 20',
  'option name UCI_LimitStrength type check default false',
  'option name UCI_Elo type spin default 1320 min 1320 max 3190',
  'uciok',
]);

const NO_ELO_CAPS = parseUciStrengthCapabilities([
  'id name MinimalEngine',
  'option name Skill Level type spin default 20 min 0 max 20',
  'uciok',
]);

describe('parseUciStrengthCapabilities', () => {
  it('parses UCI_LimitStrength and UCI_Elo min/max bounds', () => {
    expect(STOCKFISH_CAPS).toEqual({
      hasLimitStrength: true,
      eloMin: 1320,
      eloMax: 3190,
    });
  });

  it('returns null bounds when UCI_Elo options are absent', () => {
    expect(NO_ELO_CAPS).toEqual({
      hasLimitStrength: false,
      eloMin: null,
      eloMax: null,
    });
  });
});

describe('resolveBotEnginePlan', () => {
  it('exposes 6 preset levels from Beginner (~800) to Maximum (~3000+)', () => {
    expect(BOT_STRENGTH_LEVELS).toHaveLength(6);
    expect(BOT_STRENGTH_LEVELS[0].approxRating).toBe(800);
    expect(BOT_STRENGTH_LEVELS[5].approxRating).toBe(3000);
  });

  it('uses UCI_LimitStrength and UCI_Elo inside the engine range', () => {
    const club = resolveBotEnginePlan(1600, STOCKFISH_CAPS);
    expect(club.mode).toBe('uci-elo');
    expect(club.useLimitStrength).toBe(true);
    expect(club.uciElo).toBe(1600);
    expect(club.depthCap).toBeNull();

    const custom = resolveBotEnginePlan(2150, STOCKFISH_CAPS);
    expect(custom.mode).toBe('uci-elo');
    expect(custom.useLimitStrength).toBe(true);
    expect(custom.uciElo).toBe(2150);
    expect(custom.depthCap).toBeNull();
  });

  it('uses low Skill Level and shallow depth cap below UCI_Elo min', () => {
    const beginner = resolveBotEnginePlan(800, STOCKFISH_CAPS);
    expect(beginner.mode).toBe('skill-depth-cap');
    expect(beginner.useLimitStrength).toBe(false);
    expect(beginner.skillLevel).toBe(0);
    expect(beginner.depthCap).toBe(2);

    const casual = resolveBotEnginePlan(1200, STOCKFISH_CAPS);
    expect(casual.mode).toBe('skill-depth-cap');
    expect(casual.useLimitStrength).toBe(false);
    expect(casual.skillLevel).toBeGreaterThanOrEqual(2);
    expect(casual.skillLevel).toBeLessThanOrEqual(4);
    expect(casual.depthCap).toBe(4);
  });

  it('falls back to Skill Level when UCI_Elo options are absent', () => {
    const club = resolveBotEnginePlan(1600, NO_ELO_CAPS);
    expect(club.mode).toBe('skill-fallback');
    expect(club.useLimitStrength).toBe(false);
    expect(club.uciElo).toBeNull();
    expect(club.skillLevel).toBeGreaterThanOrEqual(5);
    expect(club.skillLevel).toBeLessThanOrEqual(10);
    expect(club.depthCap).toBeNull();

    const beginner = resolveBotEnginePlan(800, NO_ELO_CAPS);
    expect(beginner.mode).toBe('skill-fallback');
    expect(beginner.skillLevel).toBe(0);
    expect(beginner.depthCap).toBe(2);
  });

  it('always uses Skill Level 20 with no limits for Maximum (~3000+)', () => {
    const maxWithCaps = resolveBotEnginePlan(3000, STOCKFISH_CAPS);
    expect(maxWithCaps.mode).toBe('maximum');
    expect(maxWithCaps.useLimitStrength).toBe(false);
    expect(maxWithCaps.skillLevel).toBe(20);
    expect(maxWithCaps.depthCap).toBeNull();

    const maxWithoutCaps = resolveBotEnginePlan(3000, NO_ELO_CAPS);
    expect(maxWithoutCaps.mode).toBe('maximum');
    expect(maxWithoutCaps.skillLevel).toBe(20);
    expect(maxWithoutCaps.depthCap).toBeNull();
  });
});

describe('bot naming and rating formatting', () => {
  it('clamps out-of-range ratings and formats approximate labels', () => {
    expect(clampBotRating(400)).toBe(800);
    expect(clampBotRating(3500)).toBe(3000);
    expect(formatApproxRating(1600)).toBe('~1600');
    expect(formatApproxRating(3000)).toBe('~3000+');
    expect(formatBotName(1600)).toBe('Stockfish ~1600');
    expect(formatBotName(3000)).toBe('Stockfish ~3000+');
  });
});

describe('Engine UCI capability parsing and worker termination', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses UCI options on init, sends depthCap on getBestMove, and terminates worker on destroy()', async () => {
    let activeWorkers = 0;
    const sentMessages: string[] = [];

    class MockWorker {
      public onmessage: ((ev: MessageEvent<string>) => void) | null = null;
      public onerror: ((ev: ErrorEvent) => void) | null = null;
      public onmessageerror: (() => void) | null = null;

      constructor() {
        activeWorkers += 1;
      }

      postMessage(msg: string) {
        sentMessages.push(msg);
        if (msg === 'uci') {
          queueMicrotask(() => {
            this.onmessage?.({
              data: [
                'id name Stockfish Mock',
                'option name UCI_LimitStrength type check default false',
                'option name UCI_Elo type spin default 1320 min 1320 max 3190',
                'uciok',
              ].join('\n'),
            } as MessageEvent<string>);
          });
        } else if (msg === 'isready') {
          queueMicrotask(() => {
            this.onmessage?.({ data: 'readyok' } as MessageEvent<string>);
          });
        } else if (msg.startsWith('go ')) {
          queueMicrotask(() => {
            this.onmessage?.({
              data: 'bestmove e2e4',
            } as MessageEvent<string>);
          });
        }
      }

      terminate() {
        activeWorkers -= 1;
      }
    }

    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    const engine = new Engine('/mock-sf.js');
    await engine.init();
    expect(activeWorkers).toBe(1);
    expect(engine.getUciCapabilities()).toEqual({
      hasLimitStrength: true,
      eloMin: 1320,
      eloMax: 3190,
    });

    const move = await engine.getBestMove(
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      300,
      { depthCap: 2 },
    );
    expect(move).toBe('e2e4');
    expect(sentMessages).toContain('go depth 2 movetime 300');

    engine.destroy();
    expect(activeWorkers).toBe(0);
  });
});
