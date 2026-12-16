import type { Color } from 'chess.js';
import type { ParsedImportGame } from './pgnParser';

export const IMPORT_IDENTITY_STORAGE_KEY = 'chess-coach-import-identities-v1';

export type ExternalSite = 'chess.com' | 'lichess';

export interface SavedImportIdentities {
  chesscomNames: string[];
  lichessNames: string[];
  otherNames: string[];
  lastChesscomUsername: string;
  lastLichessUsername: string;
}

export const DEFAULT_IMPORT_IDENTITIES: SavedImportIdentities = {
  chesscomNames: [],
  lichessNames: [],
  otherNames: [],
  lastChesscomUsername: '',
  lastLichessUsername: '',
};

const USERNAME_PATTERN = /^[A-Za-z0-9_-]{2,40}$/;

export function validateExternalUsername(
  raw: string,
): { ok: true; username: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter a username.' };
  }
  if (trimmed.length < 2) {
    return { ok: false, error: 'Username must be at least 2 characters.' };
  }
  if (trimmed.length > 40) {
    return { ok: false, error: 'Username must be 40 characters or fewer.' };
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error:
        'Use only letters, digits, underscores (_) and hyphens (-).',
    };
  }
  return { ok: true, username: trimmed };
}

function dedupeNames(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 40);
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
  }
  return out.slice(0, 20);
}

export function loadImportIdentities(
  storageKey: string = IMPORT_IDENTITY_STORAGE_KEY,
): SavedImportIdentities {
  if (typeof window === 'undefined') return { ...DEFAULT_IMPORT_IDENTITIES };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_IMPORT_IDENTITIES };
    const parsed = JSON.parse(raw) as Partial<SavedImportIdentities>;
    return {
      chesscomNames: dedupeNames(parsed.chesscomNames),
      lichessNames: dedupeNames(parsed.lichessNames),
      otherNames: dedupeNames(parsed.otherNames),
      lastChesscomUsername:
        typeof parsed.lastChesscomUsername === 'string'
          ? parsed.lastChesscomUsername.trim().slice(0, 40)
          : '',
      lastLichessUsername:
        typeof parsed.lastLichessUsername === 'string'
          ? parsed.lastLichessUsername.trim().slice(0, 40)
          : '',
    };
  } catch {
    return { ...DEFAULT_IMPORT_IDENTITIES };
  }
}

export function saveImportIdentities(
  identities: SavedImportIdentities,
  storageKey: string = IMPORT_IDENTITY_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(identities));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function rememberSiteUsername(
  site: ExternalSite,
  username: string,
  storageKey: string = IMPORT_IDENTITY_STORAGE_KEY,
): SavedImportIdentities {
  const trimmed = username.trim().slice(0, 40);
  const current = loadImportIdentities(storageKey);
  if (!trimmed) return current;

  if (site === 'chess.com') {
    const next: SavedImportIdentities = {
      ...current,
      chesscomNames: dedupeNames([trimmed, ...current.chesscomNames]),
      lastChesscomUsername: trimmed,
    };
    saveImportIdentities(next, storageKey);
    return next;
  }

  const next: SavedImportIdentities = {
    ...current,
    lichessNames: dedupeNames([trimmed, ...current.lichessNames]),
    lastLichessUsername: trimmed,
  };
  saveImportIdentities(next, storageKey);
  return next;
}

export function rememberAnyPlayerName(
  name: string,
  site?: ExternalSite,
  storageKey: string = IMPORT_IDENTITY_STORAGE_KEY,
): SavedImportIdentities {
  if (site) return rememberSiteUsername(site, name, storageKey);
  const trimmed = name.trim().slice(0, 40);
  const current = loadImportIdentities(storageKey);
  if (!trimmed) return current;
  const next: SavedImportIdentities = {
    ...current,
    otherNames: dedupeNames([trimmed, ...current.otherNames]),
  };
  saveImportIdentities(next, storageKey);
  return next;
}

export function removeRememberedName(
  name: string,
  storageKey: string = IMPORT_IDENTITY_STORAGE_KEY,
): SavedImportIdentities {
  const target = name.trim().toLowerCase();
  const current = loadImportIdentities(storageKey);
  const next: SavedImportIdentities = {
    ...current,
    chesscomNames: current.chesscomNames.filter(
      (n) => n.toLowerCase() !== target,
    ),
    lichessNames: current.lichessNames.filter((n) => n.toLowerCase() !== target),
    otherNames: current.otherNames.filter((n) => n.toLowerCase() !== target),
  };
  saveImportIdentities(next, storageKey);
  return next;
}

export function getAllKnownNames(identities: SavedImportIdentities): string[] {
  return dedupeNames([
    ...identities.chesscomNames,
    ...identities.lichessNames,
    ...identities.otherNames,
  ]);
}

/**
 * Matches a parsed game's White or Black player against known usernames
 * (case-insensitive). Returns 'w', 'b', or null if ambiguous / neither matched.
 */
export function detectPlayerSideForGame(
  game: Pick<ParsedImportGame, 'whiteName' | 'blackName'>,
  knownNames: readonly string[],
): Color | null {
  if (knownNames.length === 0) return null;
  const lowerSet = new Set(
    knownNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  const matchesWhite = lowerSet.has(game.whiteName.trim().toLowerCase());
  const matchesBlack = lowerSet.has(game.blackName.trim().toLowerCase());
  if (matchesWhite && !matchesBlack) return 'w';
  if (matchesBlack && !matchesWhite) return 'b';
  return null;
}
