import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_VERSION,
  DEFAULT_APPEARANCE,
  PIECE_SETS,
  parseAppearance,
  serializeAppearance,
} from './appearanceModel';

describe('parseAppearance', () => {
  it('uses Scoresheet in light mode with its first board and Calibra when nothing is saved', () => {
    expect(parseAppearance(null)).toEqual({
      settings: DEFAULT_APPEARANCE,
      migrated: false,
    });
    expect(DEFAULT_APPEARANCE).toEqual({
      theme: 'light',
      boardTheme: 'wood',
      pieceSet: 'calibra',
      design: 'scoresheet',
    });
  });

  it('moves an old save to the default board and pieces once but keeps the theme', () => {
    const old = JSON.stringify({ theme: 'light', boardTheme: 'slate' });
    const { settings, migrated } = parseAppearance(old);
    expect(migrated).toBe(true);
    expect(settings).toEqual({ ...DEFAULT_APPEARANCE, theme: 'light' });
  });

  it('keeps a later pick after the migration ran', () => {
    for (const { id } of PIECE_SETS) {
      const saved = serializeAppearance({ theme: 'dark', boardTheme: 'green', pieceSet: id, design: 'scoresheet' });
      expect(JSON.parse(saved).version).toBe(APPEARANCE_VERSION);
      expect(parseAppearance(saved)).toEqual({
        settings: { theme: 'dark', boardTheme: 'green', pieceSet: id, design: 'scoresheet' },
        migrated: false,
      });
    }
  });

  it('falls back field by field on bad values', () => {
    const raw = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'purple',
      boardTheme: 42,
      pieceSet: 'merida',
      design: 'neon',
    });
    expect(parseAppearance(raw).settings).toEqual(DEFAULT_APPEARANCE);
  });

  it('turns a saved Claret board into Walnut (Batch 4)', () => {
    const raw = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'light',
      boardTheme: 'claret',
      pieceSet: 'classic',
    });
    const { settings, migrated } = parseAppearance(raw);
    expect(migrated).toBe(true);
    expect(settings).toEqual({ theme: 'light', boardTheme: 'wood', pieceSet: 'classic', design: 'scoresheet' });
  });

  it('turns saved Pebble pieces into Calibra and drops the faces switch (Batch 4)', () => {
    const pebble = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'light',
      boardTheme: 'green',
      pieceSet: 'pebble',
      pieceFaces: false,
    });
    expect(parseAppearance(pebble)).toEqual({
      settings: { theme: 'light', boardTheme: 'green', pieceSet: 'calibra', design: 'scoresheet' },
      migrated: true,
    });

    // A Classic player keeps Classic; only the stale faces field goes.
    const classic = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'dark',
      boardTheme: 'wood',
      pieceSet: 'classic',
      pieceFaces: true,
    });
    const out = parseAppearance(classic);
    expect(out.settings.pieceSet).toBe('classic');
    expect(out.migrated).toBe(true);
    expect(JSON.parse(serializeAppearance(out.settings))).not.toHaveProperty('pieceFaces');
  });

  it('gives a save made before designs existed the default design once, keeping the rest (Batch 4)', () => {
    const raw = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'dark',
      boardTheme: 'slate',
      pieceSet: 'chessnut',
    });
    expect(parseAppearance(raw)).toEqual({
      settings: { theme: 'dark', boardTheme: 'slate', pieceSet: 'chessnut', design: 'scoresheet' },
      migrated: true,
    });
  });

  it('never throws on garbage', () => {
    for (const raw of ['{', 'null', '[]', '"wood"', '12', 'undefined']) {
      expect(() => parseAppearance(raw)).not.toThrow();
      expect(parseAppearance(raw).settings).toEqual(DEFAULT_APPEARANCE);
    }
  });
});
