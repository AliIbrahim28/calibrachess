/** The scheme on <html data-theme>: 'light' is Scoresheet, 'dark' is Night. */
export type UiTheme = 'dark' | 'light';
export type PieceSet = 'calibra' | 'classic';

export interface AppearanceSettings {
  theme: UiTheme;
  pieceSet: PieceSet;
}

/** Bumped when a saved appearance needs a one-time change on load. */
export const APPEARANCE_VERSION = 3;

/** One look in two colour schemes, in the order Settings lists them. */
export const SCHEMES: { id: UiTheme; label: string; note: string }[] = [
  { id: 'light', label: 'Scoresheet', note: 'Paper, navy ink and a red pen.' },
  { id: 'dark', label: 'Night', note: 'The same sheet with the lights down.' },
];

/** Menu text for the button that switches to the other scheme. */
export function otherSchemeLabel(theme: UiTheme): string {
  const other = SCHEMES.find((s) => s.id !== theme) ?? SCHEMES[0];
  return `Switch to ${other.label}`;
}

/** Piece sets in the order Settings lists them: our own first. */
export const PIECE_SETS: { id: PieceSet; label: string }[] = [
  { id: 'calibra', label: 'Calibra' },
  { id: 'classic', label: 'Classic' },
];

const PIECE_SET_IDS = new Set<unknown>(PIECE_SETS.map((p) => p.id));

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'light',
  pieceSet: 'calibra',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the saved appearance and applies one-time migrations.
 * Version 3 kept one look with one board per scheme: a save from any older
 * design keeps its light or dark choice and drops the design and the board.
 * Retired piece sets become Calibra; Classic stays Classic.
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

  return {
    settings: {
      theme:
        parsed.theme === 'dark' || parsed.theme === 'light'
          ? parsed.theme
          : DEFAULT_APPEARANCE.theme,
      pieceSet: PIECE_SET_IDS.has(parsed.pieceSet)
        ? (parsed.pieceSet as PieceSet)
        : DEFAULT_APPEARANCE.pieceSet,
    },
    migrated: parsed.version !== APPEARANCE_VERSION,
  };
}

export function serializeAppearance({ theme, pieceSet }: AppearanceSettings): string {
  return JSON.stringify({ version: APPEARANCE_VERSION, theme, pieceSet });
}
