import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildExplanationCacheKey,
  GeminiExplanationCache,
  GEMINI_CACHE_VERSION,
} from './cache';
import type { GeminiExplanationFields } from './prompts';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

const SAMPLE_FIELDS: GeminiExplanationFields = {
  whatWentWrong: 'g4 weakens your king.',
  whyBestMoveIsBetter: 'e3 keeps the king safe.',
  whereTheLineLeads: 'e3 maintains a playable position.',
  lookForNextTime: 'Check opponent checks first.',
  strategyTip: 'Develop pieces before flank pawn pushes.',
};

describe('cache.ts — GeminiExplanationCache', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('builds deterministic cache keys and persists across simulated reloads', () => {
    const cache = new GeminiExplanationCache('test-cache-v1', 500);
    const key = buildExplanationCacheKey({
      fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      move: 'g2g4',
      style: 'simple',
      model: 'gemini-3.5-flash-lite',
      variant: 'mistake',
    });

    cache.set(key, SAMPLE_FIELDS, 1000);
    expect(cache.get(key)).toEqual(SAMPLE_FIELDS);
    expect(cache.size()).toBe(1);

    const raw = storage.getItem('test-cache-v1');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!) as { version: number; entries: unknown[] };
    expect(parsed.version).toBe(GEMINI_CACHE_VERSION);
    expect(parsed.entries.length).toBe(1);

    // Simulate reload: clear memory only and reload from localStorage
    cache.resetMemoryOnly();
    expect(cache.get(key)).toEqual(SAMPLE_FIELDS);
    expect(cache.size()).toBe(1);
  });

  it('evicts the oldest entries first when exceeding max capacity (500)', () => {
    const cache = new GeminiExplanationCache('test-cache-evict', 500);

    for (let i = 0; i < 505; i += 1) {
      cache.set(`key-${i}`, { ...SAMPLE_FIELDS, whatWentWrong: `msg-${i}` }, i);
    }

    expect(cache.size()).toBe(500);
    expect(cache.get('key-0')).toBeNull();
    expect(cache.get('key-4')).toBeNull();
    expect(cache.get('key-5')?.whatWentWrong).toBe('msg-5');
    expect(cache.get('key-504')?.whatWentWrong).toBe('msg-504');
  });

  it('clears both memory and localStorage and handles corrupt storage safely', () => {
    storage.setItem('test-cache-corrupt', '{not-valid-json');
    const cache = new GeminiExplanationCache('test-cache-corrupt', 10);
    expect(cache.size()).toBe(0);

    cache.set('k1', SAMPLE_FIELDS, 10);
    expect(cache.size()).toBe(1);

    cache.clear();
    expect(cache.size()).toBe(0);
    expect(storage.getItem('test-cache-corrupt')).toBeNull();
  });
});
