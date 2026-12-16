import type {
  CompactPuzzleTuple,
  PuzzleIndexJson,
  PuzzleLevelId,
  PuzzleRecord,
} from './types';

let cachedIndex: PuzzleIndexJson | null = null;
const cachedLevels = new Map<PuzzleLevelId, PuzzleRecord[]>();
const inFlightLevels = new Map<PuzzleLevelId, Promise<PuzzleRecord[]>>();

/**
 * Strips any control characters or HTML brackets so data-file strings always
 * render cleanly as safe plain text.
 */
export function sanitizePuzzleText(value: unknown): string {
  const raw = String(value ?? '');
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (ch === '<' || ch === '>' || code < 32 || code === 127) continue;
    out += ch;
  }
  return out.trim();
}

export function unpackCompactTuple(
  tuple: CompactPuzzleTuple,
  level: PuzzleLevelId,
): PuzzleRecord | null {
  if (!Array.isArray(tuple) || tuple.length < 5) return null;
  const id = sanitizePuzzleText(tuple[0]);
  const fen = sanitizePuzzleText(tuple[1]);
  const movesStr = sanitizePuzzleText(tuple[2]);
  const rating = Number(tuple[3]);
  const themes = Array.isArray(tuple[4])
    ? tuple[4].map((t) => sanitizePuzzleText(t)).filter(Boolean)
    : [];
  const openingTag = sanitizePuzzleText(tuple[5] ?? '');

  const moves = movesStr.split(/\s+/).filter(Boolean);
  if (!id || !fen || moves.length < 2 || !Number.isFinite(rating)) {
    return null;
  }

  return {
    id,
    fen,
    moves,
    rating: Math.round(rating),
    themes,
    openingTag,
    level,
  };
}

export async function loadPuzzleIndex(
  forceReload = false,
): Promise<PuzzleIndexJson> {
  if (cachedIndex && !forceReload) {
    return cachedIndex;
  }
  const resp = await fetch('/puzzles/index.json');
  if (!resp.ok) {
    throw new Error(`Could not load puzzle index (HTTP ${resp.status}).`);
  }
  const json = (await resp.json()) as PuzzleIndexJson;
  if (!json || typeof json !== 'object' || !json.levels) {
    throw new Error('Puzzle index file has an invalid format.');
  }
  cachedIndex = json;
  return json;
}

export async function loadPuzzleLevel(
  level: PuzzleLevelId,
  forceReload = false,
): Promise<PuzzleRecord[]> {
  if (!forceReload && cachedLevels.has(level)) {
    return cachedLevels.get(level)!;
  }

  const existing = inFlightLevels.get(level);
  if (existing && !forceReload) {
    return existing;
  }

  const promise = (async () => {
    const resp = await fetch(`/puzzles/puzzles-${level}.json`);
    if (!resp.ok) {
      throw new Error(
        `Could not load ${level} puzzles (HTTP ${resp.status}).`,
      );
    }
    const raw = (await resp.json()) as CompactPuzzleTuple[];
    if (!Array.isArray(raw)) {
      throw new Error(`Invalid puzzle data format for level "${level}".`);
    }
    const records: PuzzleRecord[] = [];
    for (const tuple of raw) {
      const rec = unpackCompactTuple(tuple, level);
      if (rec) records.push(rec);
    }
    cachedLevels.set(level, records);
    return records;
  })();

  inFlightLevels.set(level, promise);
  try {
    return await promise;
  } finally {
    inFlightLevels.delete(level);
  }
}

export function getCachedPuzzleLevel(
  level: PuzzleLevelId,
): PuzzleRecord[] | null {
  return cachedLevels.get(level) ?? null;
}

export function clearPuzzleLoaderCache(): void {
  cachedIndex = null;
  cachedLevels.clear();
  inFlightLevels.clear();
}
