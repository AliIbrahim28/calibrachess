export type UiTheme = 'dark' | 'light';
export type BoardTheme = 'wood' | 'green' | 'slate';
export type PieceSet = 'pebble' | 'classic';

export interface AppearanceSettings {
  theme: UiTheme;
  boardTheme: BoardTheme;
  pieceSet: PieceSet;
  pieceFaces: boolean;
}

/** Bumped when a saved appearance needs a one-time change on load. */
export const APPEARANCE_VERSION = 2;

export const BOARD_THEMES: { id: BoardTheme; label: string }[] = [
  { id: 'wood', label: 'Walnut' },
  { id: 'green', label: 'Olive' },
  { id: 'slate', label: 'Ebony' },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  boardTheme: 'wood',
  pieceSet: 'pebble',
  pieceFaces: true,
};

const BOARD_IDS = new Set<string>(BOARD_THEMES.map((b) => b.id));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the saved appearance and applies one-time migrations.
 * Version 2 (Batch 3): everyone moves to the default board and Pebble pieces
 * once; after that their own pick is kept. Batch 4 retired the Claret board:
 * a saved Claret becomes Walnut. Garbage never throws.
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

  return {
    settings: {
      theme,
      boardTheme:
        typeof parsed.boardTheme === 'string' && BOARD_IDS.has(parsed.boardTheme)
          ? (parsed.boardTheme as BoardTheme)
          : DEFAULT_APPEARANCE.boardTheme,
      pieceSet:
        parsed.pieceSet === 'pebble' || parsed.pieceSet === 'classic'
          ? parsed.pieceSet
          : DEFAULT_APPEARANCE.pieceSet,
      pieceFaces:
        typeof parsed.pieceFaces === 'boolean'
          ? parsed.pieceFaces
          : DEFAULT_APPEARANCE.pieceFaces,
    },
    migrated: retiredClaret,
  };
}

export function serializeAppearance(settings: AppearanceSettings): string {
  return JSON.stringify({ version: APPEARANCE_VERSION, ...settings });
}
