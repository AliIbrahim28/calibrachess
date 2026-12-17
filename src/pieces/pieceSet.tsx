import { useSyncExternalStore } from 'react';
import { defaultPieces, type PieceRenderObject } from 'react-chessboard';
import type { PieceSet } from '../hooks/appearanceModel';
import { pieceFileFromPath, splitSvg } from './svgModel';

// Every drawn set lives in src/pieces/<set>/<wK..bP>.svg next to its licence.
// Calibra (the default) ships in the main bundle; the other sets load the
// first time something asks for them, so they cost nothing on first paint.
const bundled = import.meta.glob('./calibra/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const lazy = import.meta.glob(['./*/*.svg', '!./calibra/*.svg'], {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

function renderer(set: string, key: string, source: string): PieceRenderObject[string] {
  const { viewBox, inner } = splitSvg(source, `${set}-${key}-`);
  return (props) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width="100%"
      height="100%"
      className={`piece-svg piece-svg--${set}`}
      aria-hidden="true"
      style={props?.svgStyle}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}

function addSources(target: Record<string, PieceRenderObject>, files: [string, string][]) {
  for (const [path, source] of files) {
    const file = pieceFileFromPath(path);
    if (!file) continue;
    (target[file.set] ??= {})[file.key] = renderer(file.set, file.key, source);
  }
  // Any missing file falls back to the classic piece so the board never breaks.
  for (const pieces of Object.values(target)) {
    for (const key of Object.keys(defaultPieces)) {
      if (!pieces[key]) pieces[key] = defaultPieces[key];
    }
  }
}

const SETS: Record<string, PieceRenderObject> = {};
addSources(SETS, Object.entries(bundled));

const loading = new Set<string>();
let loadedVersion = 0;

/** Loads a lazy set once; listeners re-render when it arrives. */
export function loadPieceSet(set: PieceSet): Promise<void> {
  if (set === 'classic' || SETS[set] || loading.has(set)) return Promise.resolve();
  loading.add(set);
  const entries = Object.entries(lazy).filter(([path]) => pieceFileFromPath(path)?.set === set);
  return Promise.all(entries.map(async ([path, load]) => [path, await load()] as [string, string]))
    .then((files) => {
      addSources(SETS, files);
      loadedVersion += 1;
      for (const listener of listeners) listener();
    })
    .finally(() => loading.delete(set));
}

/** The renderers for a set; until a lazy set arrives, Calibra stands in. */
export function pieceRenderersFor(set: PieceSet): PieceRenderObject {
  if (set === 'classic') return defaultPieces;
  if (!SETS[set]) void loadPieceSet(set);
  return SETS[set] ?? SETS.calibra ?? defaultPieces;
}

export interface PieceSettings {
  pieceSet: PieceSet;
}

type Writer = (patch: Partial<PieceSettings>) => void;

let current: PieceSettings = { pieceSet: 'calibra' };
let writer: Writer | null = null;
const listeners = new Set<() => void>();

/** Called by useAppearance whenever the saved piece set changes. */
export function syncPieceSettings(next: PieceSettings, write: Writer) {
  writer = write;
  if (next.pieceSet === current.pieceSet) return;
  current = { pieceSet: next.pieceSet };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let snap = { ...current, loadedVersion };
function snapshot() {
  if (snap.pieceSet !== current.pieceSet || snap.loadedVersion !== loadedVersion) {
    snap = { ...current, loadedVersion };
  }
  return snap;
}

/** The piece set picked in Settings, plus a way to change it. */
export function usePieceSettings(): PieceSettings & { update: Writer } {
  const { pieceSet } = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    pieceSet,
    update: (patch) => writer?.(patch),
  };
}

/** The renderer map for the piece set picked in Settings (same shape as react-chessboard's). */
export function usePieceRenderers(): PieceRenderObject {
  const { pieceSet } = useSyncExternalStore(subscribe, snapshot, snapshot);
  return pieceRenderersFor(pieceSet);
}
