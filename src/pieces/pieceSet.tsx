import { useSyncExternalStore } from 'react';
import { defaultPieces, type PieceRenderObject } from 'react-chessboard';
import type { PieceSet } from '../hooks/appearanceModel';
import { pieceKeyFromPath, splitSvg } from './pebbleModel';

const pebbleSources = import.meta.glob('../assets/pieces/pebble/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function buildPebble(): PieceRenderObject {
  const pieces: PieceRenderObject = {};
  for (const [path, source] of Object.entries(pebbleSources)) {
    const key = pieceKeyFromPath(path);
    if (!key) continue;
    const { viewBox, inner } = splitSvg(source);
    pieces[key] = (props) => (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={viewBox}
        width="100%"
        height="100%"
        className="pebble-piece"
        aria-hidden="true"
        style={props?.svgStyle}
        dangerouslySetInnerHTML={{ __html: inner }}
      />
    );
  }
  // Any missing file falls back to the classic piece so the board never breaks.
  for (const key of Object.keys(defaultPieces)) {
    if (!pieces[key]) pieces[key] = defaultPieces[key];
  }
  return pieces;
}

const PEBBLE = buildPebble();

export function pieceRenderersFor(set: PieceSet): PieceRenderObject {
  return set === 'classic' ? defaultPieces : PEBBLE;
}

export interface PieceSettings {
  pieceSet: PieceSet;
  pieceFaces: boolean;
}

type Writer = (patch: Partial<PieceSettings>) => void;

let current: PieceSettings = { pieceSet: 'pebble', pieceFaces: true };
let writer: Writer | null = null;
const listeners = new Set<() => void>();

/** Called by useAppearance whenever the saved piece settings change. */
export function syncPieceSettings(next: PieceSettings, write: Writer) {
  writer = write;
  if (next.pieceSet === current.pieceSet && next.pieceFaces === current.pieceFaces) {
    return;
  }
  current = { pieceSet: next.pieceSet, pieceFaces: next.pieceFaces };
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

/** The piece set and faces picked in Settings, plus a way to change them. */
export function usePieceSettings(): PieceSettings & { update: Writer } {
  const settings = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    ...settings,
    update: (patch) => writer?.(patch),
  };
}

/** The renderer map for the piece set picked in Settings (same shape as react-chessboard's). */
export function usePieceRenderers(): PieceRenderObject {
  const { pieceSet } = useSyncExternalStore(subscribe, snapshot, snapshot);
  return pieceRenderersFor(pieceSet);
}
