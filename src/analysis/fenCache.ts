import type { AnalysisLine } from '../engine/types';

const MAX_SHARED_FEN_CACHE = 600;

interface CacheEntry {
  depth: number;
  multiPV: number;
  lines: AnalysisLine[];
}

const fenCache = new Map<string, CacheEntry>();

export function normalizeFenPositionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

export function getCachedFenAnalysis(
  fen: string,
  minDepth: number,
  minMultiPV: number,
): AnalysisLine[] | null {
  const key = normalizeFenPositionKey(fen);
  const entry = fenCache.get(key);
  if (!entry) return null;
  if (entry.depth < minDepth) return null;
  if (entry.multiPV < minMultiPV && entry.lines.length < minMultiPV) {
    // Allow hit when position has fewer legal moves than minMultiPV (already analyzed with >= minMultiPV)
    return null;
  }
  // Refresh LRU recency
  fenCache.delete(key);
  fenCache.set(key, entry);
  return entry.lines;
}

export function setCachedFenAnalysis(
  fen: string,
  depth: number,
  multiPV: number,
  lines: AnalysisLine[],
): void {
  if (lines.length === 0) return;
  const key = normalizeFenPositionKey(fen);
  const existing = fenCache.get(key);

  // Never downgrade a deeper or wider MultiPV entry already in cache
  if (
    existing &&
    existing.depth >= depth &&
    existing.multiPV >= multiPV &&
    existing.lines.length >= lines.length
  ) {
    fenCache.delete(key);
    fenCache.set(key, existing);
    return;
  }

  if (fenCache.has(key)) {
    fenCache.delete(key);
  } else if (fenCache.size >= MAX_SHARED_FEN_CACHE) {
    const oldest = fenCache.keys().next().value;
    if (oldest !== undefined) fenCache.delete(oldest);
  }

  fenCache.set(key, {
    depth: Math.max(depth, existing?.depth ?? 0),
    multiPV: Math.max(multiPV, existing?.multiPV ?? 0),
    lines,
  });
}

export function clearFenAnalysisCache(): void {
  fenCache.clear();
}
