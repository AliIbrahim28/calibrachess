import { parseFenStrict } from './fen';

export const MY_POSITIONS_STORAGE_KEY = 'chess-coach-my-positions-v1';
export const MY_POSITIONS_SCHEMA_VERSION = 1;
export const MAX_SAVED_POSITIONS = 100;

export interface SavedPosition {
  id: string;
  name: string;
  fen: string;
  dateIso: string;
  note: string;
}

export interface MyPositionsSchema {
  version: number;
  positions: SavedPosition[];
}

export function createSavedPositionId(): string {
  return `pos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizePositionEntry(raw: unknown): SavedPosition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const fen = typeof obj.fen === 'string' ? obj.fen.trim() : '';
  if (!fen || !parseFenStrict(fen).ok) return null;

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 64)
      : createSavedPositionId();
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 80)
      : 'Untitled position';
  const dateIso =
    typeof obj.dateIso === 'string' && !Number.isNaN(Date.parse(obj.dateIso))
      ? obj.dateIso
      : new Date().toISOString();
  const note =
    typeof obj.note === 'string' ? obj.note.trim().slice(0, 280) : '';

  return { id, name, fen, dateIso, note };
}

export function migrateMyPositions(raw: unknown): SavedPosition[] {
  if (!raw) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.positions)) {
      list = obj.positions;
    }
  }

  const seen = new Set<string>();
  const clean: SavedPosition[] = [];
  for (const item of list) {
    const entry = sanitizePositionEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    clean.push(entry);
    if (clean.length >= MAX_SAVED_POSITIONS) break;
  }

  return clean.sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso));
}

export function loadSavedPositions(
  storageKey: string = MY_POSITIONS_STORAGE_KEY,
): SavedPosition[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return migrateMyPositions(parsed);
  } catch {
    return [];
  }
}

export function saveSavedPositions(
  positions: SavedPosition[],
  storageKey: string = MY_POSITIONS_STORAGE_KEY,
): { saved: boolean; trimmedCount: number; error: string | null } {
  const sorted = [...positions].sort(
    (a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso),
  );
  const trimmedCount = Math.max(0, sorted.length - MAX_SAVED_POSITIONS);
  const capped = sorted.slice(0, MAX_SAVED_POSITIONS);

  if (typeof window === 'undefined') {
    return { saved: true, trimmedCount, error: null };
  }

  const payload: MyPositionsSchema = {
    version: MY_POSITIONS_SCHEMA_VERSION,
    positions: capped,
  };

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    return { saved: true, trimmedCount, error: null };
  } catch {
    return {
      saved: false,
      trimmedCount,
      error: 'Browser storage is full. Export your backup and remove old items.',
    };
  }
}

export function addSavedPosition(
  input: { name: string; fen: string; note?: string },
  storageKey: string = MY_POSITIONS_STORAGE_KEY,
): {
  position: SavedPosition;
  positions: SavedPosition[];
  trimmedCount: number;
  error: string | null;
} {
  const existing = loadSavedPositions(storageKey);
  const position: SavedPosition = {
    id: createSavedPositionId(),
    name: input.name.trim().slice(0, 80) || 'Untitled position',
    fen: input.fen.trim(),
    dateIso: new Date().toISOString(),
    note: (input.note ?? '').trim().slice(0, 280),
  };
  const next = [position, ...existing].slice(0, MAX_SAVED_POSITIONS);
  const res = saveSavedPositions([position, ...existing], storageKey);
  return {
    position,
    positions: next,
    trimmedCount: res.trimmedCount,
    error: res.error,
  };
}

export function renameSavedPosition(
  id: string,
  name: string,
  note?: string,
  storageKey: string = MY_POSITIONS_STORAGE_KEY,
): SavedPosition[] {
  const existing = loadSavedPositions(storageKey);
  const next = existing.map((pos) =>
    pos.id === id
      ? {
          ...pos,
          name: name.trim().slice(0, 80) || pos.name,
          note:
            note !== undefined ? note.trim().slice(0, 280) : pos.note,
        }
      : pos,
  );
  saveSavedPositions(next, storageKey);
  return next;
}

export function deleteSavedPosition(
  id: string,
  storageKey: string = MY_POSITIONS_STORAGE_KEY,
): SavedPosition[] {
  const existing = loadSavedPositions(storageKey);
  const next = existing.filter((pos) => pos.id !== id);
  saveSavedPositions(next, storageKey);
  return next;
}

export function mergeSavedPositions(
  existing: SavedPosition[],
  incoming: SavedPosition[],
): { merged: SavedPosition[]; addedCount: number; skippedCount: number } {
  const byId = new Set(existing.map((p) => p.id));
  const byFenAndName = new Set(
    existing.map((p) => `${p.name.toLowerCase()}|${p.fen}`),
  );
  let addedCount = 0;
  let skippedCount = 0;
  const combined = [...existing];

  for (const item of incoming) {
    const key = `${item.name.toLowerCase()}|${item.fen}`;
    if (byId.has(item.id) || byFenAndName.has(key)) {
      skippedCount += 1;
      continue;
    }
    byId.add(item.id);
    byFenAndName.add(key);
    combined.push(item);
    addedCount += 1;
  }

  const sorted = combined
    .sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso))
    .slice(0, MAX_SAVED_POSITIONS);

  return { merged: sorted, addedCount, skippedCount };
}
