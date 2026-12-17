import { useSyncExternalStore } from 'react';
import { DEFAULT_DESIGN, type DesignId } from './designs';

/**
 * The current design, shared with any component that needs it (Settings,
 * the board picker's names) without threading props through every screen.
 * useAppearance owns the value and registers how to change it.
 */
type Chooser = (design: DesignId) => void;

let current: DesignId = DEFAULT_DESIGN;
let chooser: Chooser | null = null;
const listeners = new Set<() => void>();

export function syncDesignSettings(design: DesignId, choose: Chooser) {
  chooser = choose;
  if (design === current) return;
  current = design;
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

export function useDesign(): { design: DesignId; chooseDesign: Chooser } {
  const design = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    design,
    chooseDesign: (next) => chooser?.(next),
  };
}
