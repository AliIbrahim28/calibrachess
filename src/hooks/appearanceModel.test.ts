import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_VERSION,
  DEFAULT_APPEARANCE,
  parseAppearance,
  serializeAppearance,
} from './appearanceModel';

describe('parseAppearance', () => {
  it('uses Hall, Walnut and Pebble with faces when nothing is saved', () => {
    expect(parseAppearance(null)).toEqual({
      settings: DEFAULT_APPEARANCE,
      migrated: false,
    });
    expect(DEFAULT_APPEARANCE).toEqual({
      theme: 'dark',
      boardTheme: 'wood',
      pieceSet: 'pebble',
      pieceFaces: true,
    });
  });

  it('moves an old save to the default board and Pebble once but keeps the theme', () => {
    const old = JSON.stringify({ theme: 'light', boardTheme: 'slate' });
    const { settings, migrated } = parseAppearance(old);
    expect(migrated).toBe(true);
    expect(settings).toEqual({ ...DEFAULT_APPEARANCE, theme: 'light' });
  });

  it('keeps a later pick after the migration ran', () => {
    const saved = serializeAppearance({
      theme: 'dark',
      boardTheme: 'wood',
      pieceSet: 'classic',
      pieceFaces: false,
    });
    expect(JSON.parse(saved).version).toBe(APPEARANCE_VERSION);
    expect(parseAppearance(saved)).toEqual({
      settings: {
        theme: 'dark',
        boardTheme: 'wood',
        pieceSet: 'classic',
        pieceFaces: false,
      },
      migrated: false,
    });
  });

  it('falls back field by field on bad values', () => {
    const raw = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'purple',
      boardTheme: 42,
      pieceSet: 'merida',
      pieceFaces: 'yes',
    });
    expect(parseAppearance(raw).settings).toEqual(DEFAULT_APPEARANCE);
  });

  it('turns a saved Claret board into Walnut (Batch 4)', () => {
    const raw = JSON.stringify({
      version: APPEARANCE_VERSION,
      theme: 'light',
      boardTheme: 'claret',
      pieceSet: 'classic',
      pieceFaces: true,
    });
    const { settings, migrated } = parseAppearance(raw);
    expect(migrated).toBe(true);
    expect(settings).toEqual({
      theme: 'light',
      boardTheme: 'wood',
      pieceSet: 'classic',
      pieceFaces: true,
    });
  });

  it('never throws on garbage', () => {
    for (const raw of ['{', 'null', '[]', '"wood"', '12', 'undefined']) {
      expect(() => parseAppearance(raw)).not.toThrow();
      expect(parseAppearance(raw).settings).toEqual(DEFAULT_APPEARANCE);
    }
  });
});
