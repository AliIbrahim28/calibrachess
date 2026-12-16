import {
  parseSinglePgnGame,
  type ParsedImportGame,
} from './pgnParser';
import { validateExternalUsername } from './identifyMe';

export const CHESSCOM_TIMEOUT_MS = 10_000;
export const CHESSCOM_RATE_LIMIT_WAIT_MS = 10_000;
const ARCHIVES_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHED_MONTH_ARCHIVES = 24;

export interface ChesscomApiPlayer {
  username?: string;
  rating?: number;
  result?: string;
}

export interface ChesscomApiGame {
  url?: string;
  pgn?: string;
  time_control?: string;
  time_class?: string;
  rules?: string;
  end_time?: number;
  white?: ChesscomApiPlayer;
  black?: ChesscomApiPlayer;
}

export interface ChesscomFetchResult {
  ok: true;
  username: string;
  games: ParsedImportGame[];
  hiddenVariantsCount: number;
  skippedCount: number;
  totalArchives: number;
  loadedArchives: number;
  hasMoreArchives: boolean;
}

export interface ChesscomFetchError {
  ok: false;
  code: 'invalid' | 'not-found' | 'rate-limit' | 'offline' | 'cors-or-network' | 'http';
  message: string;
  suggestPaste: boolean;
}

export type ChesscomResponse = ChesscomFetchResult | ChesscomFetchError;

// Polite in-memory session caches
const archiveListCache = new Map<
  string,
  { urls: string[]; fetchedAt: number }
>();
const monthGamesCache = new Map<string, ChesscomApiGame[]>();

// Serial request queue: at most 1 request at a time
let serialChain: Promise<void> = Promise.resolve();

function enqueueSerial<T>(fn: () => Promise<T>): Promise<T> {
  const result = serialChain.then(fn, fn);
  serialChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export function clearChesscomSessionCache(): void {
  archiveListCache.clear();
  monthGamesCache.clear();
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

interface PoliteFetchOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  rateLimitWaitMs?: number;
  signal?: AbortSignal;
}

async function fetchJsonPolitely(
  url: string,
  options: PoliteFetchOptions = {},
): Promise<
  | { ok: true; data: unknown }
  | {
      ok: false;
      code: ChesscomFetchError['code'];
      message: string;
      suggestPaste: boolean;
    }
> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? CHESSCOM_TIMEOUT_MS;
  const rateWaitMs = options.rateLimitWaitMs ?? CHESSCOM_RATE_LIMIT_WAIT_MS;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'offline',
      message:
        'You appear to be offline. You can still import games using Paste PGN or Upload file.',
      suggestPaste: true,
    };
  }

  const runOnce = async (): Promise<
    | { status: number; data?: unknown }
    | { networkError: string; isAbort: boolean }
  > => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    const onParentAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      // Zero custom headers to avoid triggering unnecessary CORS preflight
      const response = await fetchFn(url, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!response.ok) {
        return { status: response.status };
      }
      const data: unknown = await response.json();
      return { status: response.status, data };
    } catch (err: unknown) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      return {
        networkError: err instanceof Error ? err.message : 'Network error',
        isAbort,
      };
    } finally {
      globalThis.clearTimeout(timer);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
  };

  let attempt = await runOnce();

  // On 429 rate-limit: wait 10s and retry ONCE
  if ('status' in attempt && attempt.status === 429) {
    try {
      await waitMs(rateWaitMs, options.signal);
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
        message: 'chess.com is busy, try again in a minute.',
        suggestPaste: false,
      };
    }
  }

  if ('networkError' in attempt) {
    if (options.signal?.aborted) {
      return {
        ok: false,
        code: 'cors-or-network',
        message: 'Request cancelled.',
        suggestPaste: false,
      };
    }
    if (attempt.isAbort) {
      return {
        ok: false,
        code: 'cors-or-network',
        message:
          'Request to chess.com timed out. Check your connection or use Paste PGN instead.',
        suggestPaste: true,
      };
    }
    return {
      ok: false,
      code: 'cors-or-network',
      message:
        'Could not reach chess.com (network error or browser blocked the request). Try Paste PGN or Upload file instead.',
      suggestPaste: true,
    };
  }

  if (attempt.status === 404) {
    return {
      ok: false,
      code: 'not-found',
      message: 'Username not found on chess.com.',
      suggestPaste: false,
    };
  }

  if (attempt.status < 200 || attempt.status >= 300) {
    return {
      ok: false,
      code: 'http',
      message: `chess.com returned an unexpected error (HTTP ${attempt.status}). Try again or use Paste PGN.`,
      suggestPaste: true,
    };
  }

  return { ok: true, data: attempt.data };
}

/**
 * Pure converter from a single chess.com API game object into a ParsedImportGame.
 */
export function convertChesscomApiGame(
  apiGame: ChesscomApiGame,
  index: number,
):
  | { ok: true; game: ParsedImportGame }
  | { ok: false; isVariant: boolean; reason: string } {
  const rules = (apiGame.rules ?? 'chess').trim().toLowerCase();
  if (rules !== 'chess') {
    return {
      ok: false,
      isVariant: true,
      reason: `${apiGame.rules ?? 'Variant'} is not standard chess.`,
    };
  }

  if (!apiGame.pgn || !apiGame.pgn.trim()) {
    return {
      ok: false,
      isVariant: false,
      reason: 'Game has no PGN data.',
    };
  }

  const parsed = parseSinglePgnGame(apiGame.pgn, {
    index,
    source: 'chess.com',
    overrideUrl: apiGame.url ?? null,
    overrideRules: apiGame.rules ?? 'chess',
    overrideTimeClass: apiGame.time_class,
    overrideTimeControl: apiGame.time_control,
    overrideEndTimeSec: apiGame.end_time,
    overrideWhiteName: apiGame.white?.username,
    overrideBlackName: apiGame.black?.username,
    overrideWhiteRating: apiGame.white?.rating ?? null,
    overrideBlackRating: apiGame.black?.rating ?? null,
    overrideWhiteResult: apiGame.white?.result,
    overrideBlackResult: apiGame.black?.result,
  });

  if (!parsed.ok) {
    return {
      ok: false,
      isVariant: Boolean(parsed.skipped.isVariant),
      reason: parsed.skipped.reason,
    };
  }

  return { ok: true, game: parsed.game };
}

/**
 * Fetches monthly archives for a chess.com player (newest first).
 * Loads `archiveCount` newest archives (default 2) or extends by loading older ones.
 */
export async function fetchChesscomPlayerGames(params: {
  username: string;
  archiveLimit?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  rateLimitWaitMs?: number;
  signal?: AbortSignal;
}): Promise<ChesscomResponse> {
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
  const lower = username.toLowerCase();
  const archiveLimit = Math.max(1, params.archiveLimit ?? 2);

  return enqueueSerial(async () => {
    let archiveUrls: string[] | null = null;
    const cachedList = archiveListCache.get(lower);
    if (
      cachedList &&
      Date.now() - cachedList.fetchedAt < ARCHIVES_CACHE_TTL_MS
    ) {
      archiveUrls = cachedList.urls;
    }

    if (!archiveUrls) {
      const listRes = await fetchJsonPolitely(
        `https://api.chess.com/pub/player/${encodeURIComponent(lower)}/games/archives`,
        {
          fetchImpl: params.fetchImpl,
          timeoutMs: params.timeoutMs,
          rateLimitWaitMs: params.rateLimitWaitMs,
          signal: params.signal,
        },
      );
      if (!listRes.ok) {
        return {
          ok: false,
          code: listRes.code,
          message:
            listRes.code === 'not-found'
              ? `User "${username}" was not found on chess.com.`
              : listRes.message,
          suggestPaste: listRes.suggestPaste,
        };
      }

      const rawArchives =
        listRes.data &&
        typeof listRes.data === 'object' &&
        Array.isArray((listRes.data as { archives?: unknown }).archives)
          ? ((listRes.data as { archives: unknown[] }).archives.filter(
              (u): u is string => typeof u === 'string',
            ))
          : [];

      // Newest first
      archiveUrls = [...rawArchives].reverse();
      archiveListCache.set(lower, { urls: archiveUrls, fetchedAt: Date.now() });
    }

    if (archiveUrls.length === 0) {
      return {
        ok: true,
        username,
        games: [],
        hiddenVariantsCount: 0,
        skippedCount: 0,
        totalArchives: 0,
        loadedArchives: 0,
        hasMoreArchives: false,
      };
    }

    const toFetch = archiveUrls.slice(0, archiveLimit);
    const collectedRaw: ChesscomApiGame[] = [];

    for (const monthUrl of toFetch) {
      let monthGames = monthGamesCache.get(monthUrl);
      if (!monthGames) {
        const monthRes = await fetchJsonPolitely(monthUrl, {
          fetchImpl: params.fetchImpl,
          timeoutMs: params.timeoutMs,
          rateLimitWaitMs: params.rateLimitWaitMs,
          signal: params.signal,
        });
        if (!monthRes.ok) {
          // If we already loaded at least 1 month, return what we have; otherwise error
          if (collectedRaw.length > 0) break;
          return {
            ok: false,
            code: monthRes.code,
            message: monthRes.message,
            suggestPaste: monthRes.suggestPaste,
          };
        }

        const rawList =
          monthRes.data &&
          typeof monthRes.data === 'object' &&
          Array.isArray((monthRes.data as { games?: unknown }).games)
            ? ((monthRes.data as { games: ChesscomApiGame[] }).games)
            : [];
        monthGames = rawList;

        if (monthGamesCache.size >= MAX_CACHED_MONTH_ARCHIVES) {
          const oldest = monthGamesCache.keys().next().value;
          if (oldest) monthGamesCache.delete(oldest);
        }
        monthGamesCache.set(monthUrl, monthGames);
      }

      collectedRaw.push(...monthGames);
    }

    // Sort newest first by end_time
    collectedRaw.sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));

    const games: ParsedImportGame[] = [];
    let hiddenVariantsCount = 0;
    let skippedCount = 0;

    collectedRaw.forEach((rawGame, idx) => {
      const converted = convertChesscomApiGame(rawGame, idx + 1);
      if (converted.ok) {
        games.push(converted.game);
      } else if (converted.isVariant) {
        hiddenVariantsCount += 1;
      } else {
        skippedCount += 1;
      }
    });

    return {
      ok: true,
      username,
      games,
      hiddenVariantsCount,
      skippedCount,
      totalArchives: archiveUrls.length,
      loadedArchives: toFetch.length,
      hasMoreArchives: toFetch.length < archiveUrls.length,
    };
  });
}
