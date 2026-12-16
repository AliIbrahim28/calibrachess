import {
  parsePgnBatch,
  type ParsedImportGame,
} from './pgnParser';
import { validateExternalUsername } from './identifyMe';

export const LICHESS_TIMEOUT_MS = 10_000;
const LICHESS_RATE_LIMIT_WAIT_MS = 10_000;
const LICHESS_CACHE_TTL_MS = 5 * 60 * 1000;

export interface LichessFetchResult {
  ok: true;
  username: string;
  games: ParsedImportGame[];
  hiddenVariantsCount: number;
  skippedCount: number;
}

export interface LichessFetchError {
  ok: false;
  code: 'invalid' | 'not-found' | 'rate-limit' | 'offline' | 'cors-or-network' | 'http';
  message: string;
  suggestPaste: boolean;
}

export type LichessResponse = LichessFetchResult | LichessFetchError;

const lichessCache = new Map<
  string,
  { result: LichessFetchResult; fetchedAt: number }
>();

export function clearLichessSessionCache(): void {
  lichessCache.clear();
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function fetchLichessPlayerGames(params: {
  username: string;
  max?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  rateLimitWaitMs?: number;
  signal?: AbortSignal;
}): Promise<LichessResponse> {
  const validation = validateExternalUsername(params.username);
  if (!validation.ok) {
    return {
      ok: false,
      code: 'invalid',
      message: validation.error,
      suggestPaste: false,
    };
  }

  const username = validation.username;
  const max = Math.max(1, Math.min(50, params.max ?? 20));
  const cacheKey = `${username.toLowerCase()}|${max}`;

  const cached = lichessCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < LICHESS_CACHE_TTL_MS) {
    return cached.result;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'offline',
      message:
        'You appear to be offline. You can still import games using Paste PGN or Upload file.',
      suggestPaste: true,
    };
  }

  const fetchFn = params.fetchImpl ?? globalThis.fetch;
  const timeoutMs = params.timeoutMs ?? LICHESS_TIMEOUT_MS;
  const rateWaitMs = params.rateLimitWaitMs ?? LICHESS_RATE_LIMIT_WAIT_MS;
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=${max}&pgnInJson=false&clocks=false&evals=false&opening=true`;

  const runOnce = async (): Promise<
    | { status: number; text?: string }
    | { networkError: string; isAbort: boolean }
  > => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    params.signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/x-chess-pgn',
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        return { status: response.status };
      }
      const text = await response.text();
      return { status: response.status, text };
    } catch (err: unknown) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      return {
        networkError: err instanceof Error ? err.message : 'Network error',
        isAbort,
      };
    } finally {
      globalThis.clearTimeout(timer);
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  };

  let attempt = await runOnce();

  if ('status' in attempt && attempt.status === 429) {
    try {
      await waitMs(rateWaitMs, params.signal);
    } catch {
      return {
        ok: false,
        code: 'cors-or-network',
        message: 'Request cancelled.',
        suggestPaste: false,
      };
    }
    attempt = await runOnce();
    if ('status' in attempt && attempt.status === 429) {
      return {
        ok: false,
        code: 'rate-limit',
        message: 'Lichess is busy, try again in a minute.',
        suggestPaste: false,
      };
    }
  }

  if ('networkError' in attempt) {
    if (params.signal?.aborted) {
      return {
        ok: false,
        code: 'cors-or-network',
        message: 'Request cancelled.',
        suggestPaste: false,
      };
    }
    return {
      ok: false,
      code: 'cors-or-network',
      message: attempt.isAbort
        ? 'Request to Lichess timed out. Try Paste PGN instead.'
        : 'Could not reach Lichess (network error or blocked request). Try Paste PGN or Upload file instead.',
      suggestPaste: true,
    };
  }

  if (attempt.status === 404) {
    return {
      ok: false,
      code: 'not-found',
      message: `User "${username}" was not found on Lichess.`,
      suggestPaste: false,
    };
  }

  if (attempt.status < 200 || attempt.status >= 300) {
    return {
      ok: false,
      code: 'http',
      message: `Lichess returned an unexpected error (HTTP ${attempt.status}). Try Paste PGN instead.`,
      suggestPaste: true,
    };
  }

  const parsed = parsePgnBatch(attempt.text ?? '', 'lichess', max);
  const hiddenVariantsCount = parsed.skipped.filter((s) => s.isVariant).length;
  const skippedCount = parsed.skipped.length - hiddenVariantsCount;

  // Sort newest first
  const games = [...parsed.valid].sort(
    (a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso),
  );

  const result: LichessFetchResult = {
    ok: true,
    username,
    games,
    hiddenVariantsCount,
    skippedCount,
  };

  lichessCache.set(cacheKey, { result, fetchedAt: Date.now() });
  return result;
}
