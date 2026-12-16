import type { ExplanationStyle } from '../coach/types';
import type {
  GeminiExplanationFields,
  GeminiReviewSummaryFields,
  PromptVariant,
} from './prompts';

export const GEMINI_CACHE_STORAGE_KEY = 'chess-coach-gemini-cache-v1';
export const GEMINI_CACHE_VERSION = 1;
export const GEMINI_CACHE_MAX_ENTRIES = 500;

export type GeminiCachedPayload =
  | GeminiExplanationFields
  | GeminiReviewSummaryFields;

interface CacheRecord {
  key: string;
  value: GeminiCachedPayload;
  createdAt: number;
}

interface PersistedCacheSchema {
  version: number;
  entries: CacheRecord[];
}

export interface CacheKeyParts {
  fenBefore: string;
  move: string;
  style: ExplanationStyle;
  model: string;
  variant: PromptVariant;
}

export function buildExplanationCacheKey(parts: CacheKeyParts): string {
  return [
    parts.variant,
    parts.model.trim(),
    parts.style,
    parts.move.trim(),
    parts.fenBefore.trim(),
  ].join('|');
}

type CacheListener = () => void;

export class GeminiExplanationCache {
  private memory = new Map<string, CacheRecord>();
  private loaded = false;
  private listeners = new Set<CacheListener>();
  private readonly storageKey: string;
  private readonly maxEntries: number;

  constructor(
    storageKey: string = GEMINI_CACHE_STORAGE_KEY,
    maxEntries: number = GEMINI_CACHE_MAX_ENTRIES,
  ) {
    this.storageKey = storageKey;
    this.maxEntries = maxEntries;
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (typeof window === 'undefined') return;

    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedCacheSchema>;
      if (
        parsed.version !== GEMINI_CACHE_VERSION ||
        !Array.isArray(parsed.entries)
      ) {
        return;
      }

      const validEntries = parsed.entries
        .filter(
          (entry): entry is CacheRecord =>
            Boolean(entry) &&
            typeof entry.key === 'string' &&
            typeof entry.createdAt === 'number' &&
            typeof entry.value === 'object' &&
            entry.value !== null,
        )
        .sort((a, b) => a.createdAt - b.createdAt);

      const trimmed = validEntries.slice(-this.maxEntries);
      for (const entry of trimmed) {
        this.memory.set(entry.key, entry);
      }
    } catch {
      // Ignore corrupt storage or private browsing failures
    }
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedCacheSchema = {
        version: GEMINI_CACHE_VERSION,
        entries: Array.from(this.memory.values()),
      };
      window.localStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private mode failures
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: CacheListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  get<T extends GeminiCachedPayload = GeminiExplanationFields>(
    key: string,
  ): T | null {
    this.ensureLoaded();
    const record = this.memory.get(key);
    return record ? (record.value as T) : null;
  }

  set(key: string, value: GeminiCachedPayload, now: number = Date.now()): void {
    this.ensureLoaded();

    // Re-insert to update timestamp while preserving chronological eviction order
    if (this.memory.has(key)) {
      this.memory.delete(key);
    }

    this.memory.set(key, { key, value, createdAt: now });

    // Remove oldest entries first if we exceed maxEntries
    while (this.memory.size > this.maxEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey === undefined) break;
      this.memory.delete(oldestKey);
    }

    this.persist();
    this.notify();
  }

  clear(): void {
    this.loaded = true;
    this.memory.clear();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(this.storageKey);
      } catch {
        // Ignore storage errors
      }
    }
    this.notify();
  }

  size(): number {
    this.ensureLoaded();
    return this.memory.size;
  }

  /** Reset in-memory state (useful in tests when simulating a page reload). */
  resetMemoryOnly(): void {
    this.memory.clear();
    this.loaded = false;
  }
}

export const sharedGeminiCache = new GeminiExplanationCache();
