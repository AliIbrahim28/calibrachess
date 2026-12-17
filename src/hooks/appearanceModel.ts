import { DEFAULT_DESIGN, isDesignId, type DesignId } from '../design/designs';

export type UiTheme = 'dark' | 'light';
export type BoardTheme = 'wood' | 'green' | 'slate';
export type PieceSet = 'calibra' | 'kiwen-suwi' | 'chessnut' | 'classic';

export interface AppearanceSettings {
  theme: UiTheme;
  boardTheme: BoardTheme;
  pieceSet: PieceSet;
  design: DesignId;
}

/** Bumped when a saved appearance needs a one-time change on load. */
export const APPEARANCE_VERSION = 2;

export const BOARD_THEMES: { id: BoardTheme; label: string }[] = [
  { id: 'wood', label: 'Walnut' },
  { id: 'green', label: 'Olive' },
  { id: 'slate', label: 'Ebony' },
];

/** Piece sets in the order Settings lists them: our own first, then licensed, then Classic. */
export const PIECE_SETS: { id: PieceSet; label: string; credit?: string }[] = [
  { id: 'calibra', label: 'Calibra' },
  { id: 'kiwen-suwi', label: 'Kiwen Suwi', credit: 'neverRare, CC BY 4.0' },
  { id: 'chessnut', label: 'Chessnut', credit: 'Alexis Luengas, Apache 2.0' },
  { id: 'classic', label: 'Classic' },
];

const PIECE_SET_IDS = new Set<string>(PIECE_SETS.map((p) => p.id));

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  boardTheme: 'wood',
  pieceSet: 'calibra',
  design: DEFAULT_DESIGN,
};

const BOARD_IDS = new Set<string>(BOARD_THEMES.map((b) => b.id));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the saved appearance and applies one-time migrations.
 * Version 2 (Batch 3): everyone moves to the default board and Pebble pieces
 * once; after that their own pick is kept. Batch 4 retired the Claret board:
 * a saved Claret becomes Walnut, and the Pebble pieces (and their faces
 * switch) became Calibra. A save with no design keeps Tournament clock.
 * Garbage never throws.
 */
export function parseAppearance(raw: string | null): {
  settings: AppearanceSettings;
  migrated: boolean;
} {
  if (!raw) return { settings: { ...DEFAULT_APPEARANCE }, migrated: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { settings: { ...DEFAULT_APPEARANCE }, migrated: true };
  }
  if (!isRecord(parsed)) {
    return { settings: { ...DEFAULT_APPEARANCE }, migrated: true };
  }

  const theme: UiTheme =
    parsed.theme === 'dark' || parsed.theme === 'light'
      ? parsed.theme
      : DEFAULT_APPEARANCE.theme;
  const version = typeof parsed.version === 'number' ? parsed.version : 1;

  if (version < APPEARANCE_VERSION) {
    return {
      settings: { ...DEFAULT_APPEARANCE, theme },
      migrated: true,
    };
  }

  const retiredClaret = parsed.boardTheme === 'claret';
  const retiredPebble = parsed.pieceSet === 'pebble' || 'pieceFaces' in parsed;

  return {
    settings: {
      theme,
      boardTheme:
        typeof parsed.boardTheme === 'string' && BOARD_IDS.has(parsed.boardTheme)
          ? (parsed.boardTheme as BoardTheme)
          : DEFAULT_APPEARANCE.boardTheme,
      pieceSet:
        typeof parsed.pieceSet === 'string' && PIECE_SET_IDS.has(parsed.pieceSet)
          ? (parsed.pieceSet as PieceSet)
          : DEFAULT_APPEARANCE.pieceSet,
      // Saves from before designs existed keep Tournament clock.
      design: isDesignId(parsed.design) ? parsed.design : DEFAULT_DESIGN,
    },
    migrated: retiredClaret || retiredPebble,
  };
}

export function serializeAppearance(settings: AppearanceSettings): string {
  return JSON.stringify({ version: APPEARANCE_VERSION, ...settings });
}
