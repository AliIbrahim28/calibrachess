import { useSyncExternalStore } from 'react';
import { defaultPieces, type PieceRenderObject } from 'react-chessboard';
import type { PieceSet } from '../hooks/appearanceModel';
import { pieceKeyFromPath, splitSvg } from './svgModel';

// Calibra, the default, is ours: src/pieces/calibra/<wK..bP>.svg. Classic is
// the set built into react-chessboard.
const files = import.meta.glob('./calibra/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function renderer(source: string): PieceRenderObject[string] {
  const { viewBox, inner } = splitSvg(source);
  return (props) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width="100%"
      height="100%"
      className="piece-svg"
      aria-hidden="true"
      style={props?.svgStyle}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}

// A missing file falls back to the classic piece, so the board never breaks.
const calibra: PieceRenderObject = { ...defaultPieces };
for (const [path, source] of Object.entries(files)) {
  const key = pieceKeyFromPath(path);
  if (key) calibra[key] = renderer(source);
}

export function pieceRenderersFor(set: PieceSet): PieceRenderObject {
  return set === 'classic' ? defaultPieces : calibra;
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

function snapshot() {
  return current;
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
