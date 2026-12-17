import type { BoardTheme, PieceSet, UiTheme } from '../hooks/appearanceModel';

/**
 * Designs (Batch 4): each one swaps the whole token set through
 * data-design on <html>: colours, type, radii, shadows, motion, the three
 * board palettes and the default piece set. "Tournament clock" is the
 * Batch 3 look and stays selectable.
 */
export type DesignId = 'clock' | 'scoresheet' | 'demo-wall' | 'pocket-set';

export interface DesignInfo {
  id: DesignId;
  label: string;
  /** One sentence, shown under the picker. */
  concept: string;
  /** The mode the design was drawn for; picking the design switches to it. */
  firstMode: UiTheme;
  /** Piece set picking the design switches to. */
  pieceSet: PieceSet;
  /** Names of the three board slots in this design's own colour family. */
  boards: Record<BoardTheme, string>;
  /** Picker swatch in the first mode: page, ink, accent, board light, board dark. */
  swatch: [string, string, string, string, string];
}

export const DESIGNS: DesignInfo[] = [
  {
    id: 'clock',
    label: 'Tournament clock',
    concept: 'A walnut chess clock: ivory keys, a green LCD and one red flag.',
    firstMode: 'dark',
    pieceSet: 'calibra',
    boards: { wood: 'Walnut', green: 'Olive', slate: 'Ebony' },
    swatch: ['#22160f', '#f3e9d6', '#f0634d', '#e6d6b8', '#8f6440'],
  },
  {
    id: 'scoresheet',
    label: 'Scoresheet',
    concept: 'A club scoresheet: printed blue rules, navy ink and a red pen for the coach.',
    firstMode: 'light',
    pieceSet: 'calibra',
    boards: { wood: 'Diagram', green: 'Ink', slate: 'Carbon' },
    swatch: ['#fbfcfe', '#14213d', '#c8243a', '#f4f7fb', '#a9b9d4'],
  },
  {
    id: 'demo-wall',
    label: 'Demo wall',
    concept: 'The demonstration board on a tournament hall wall at night: slate green, chalk words and one yellow magnet for what is live.',
    firstMode: 'dark',
    pieceSet: 'chessnut',
    boards: { wood: 'Slate', green: 'Felt', slate: 'Chalk' },
    swatch: ['#1a2a23', '#eef2e9', '#f2cf4a', '#d6dfd0', '#52705f'],
  },
  {
    id: 'pocket-set',
    label: 'Pocket set',
    concept: 'A plastic travel set: one bright body colour that the board and keys share, press-down keys, pieces with a grin.',
    firstMode: 'light',
    pieceSet: 'kiwen-suwi',
    boards: { wood: 'Lemon', green: 'Mint', slate: 'Sky' },
    swatch: ['#eceef3', '#24212c', '#f7c933', '#5fd1a7', '#6cb8f0'],
  },
];

/**
 * Scoresheet is the default (Batch 4 P7): its one accent, the red pen,
 * has exactly the coach's job, and it reads best of the four at 390px.
 */
export const DEFAULT_DESIGN: DesignId = 'scoresheet';

const DESIGN_IDS = new Set<string>(DESIGNS.map((d) => d.id));

export function isDesignId(value: unknown): value is DesignId {
  return typeof value === 'string' && DESIGN_IDS.has(value);
}

export function designInfo(id: DesignId): DesignInfo {
  return DESIGNS.find((d) => d.id === id) ?? DESIGNS.find((d) => d.id === DEFAULT_DESIGN)!;
}

/** `?design=<id>` in the address, or null when missing or unknown. */
export function designFromSearch(search: string): DesignId | null {
  try {
    const value = new URLSearchParams(search).get('design');
    return isDesignId(value) ? value : null;
  } catch {
    return null;
  }
}
