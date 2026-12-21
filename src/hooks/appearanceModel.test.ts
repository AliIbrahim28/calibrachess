import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_VERSION,
  DEFAULT_APPEARANCE,
  PIECE_SETS,
  otherSchemeLabel,
  parseAppearance,
  serializeAppearance,
} from './appearanceModel';

describe('parseAppearance', () => {
  it('starts with Scoresheet and Calibra when nothing is saved', () => {
    expect(parseAppearance(null)).toEqual({ settings: DEFAULT_APPEARANCE, migrated: false });
    expect(DEFAULT_APPEARANCE).toEqual({ theme: 'light', pieceSet: 'calibra' });
  });

  it('keeps what was picked', () => {
    for (const { id } of PIECE_SETS) {
      const saved = serializeAppearance({ theme: 'dark', pieceSet: id });
      expect(JSON.parse(saved)).toEqual({ version: APPEARANCE_VERSION, theme: 'dark', pieceSet: id });
      expect(parseAppearance(saved)).toEqual({
        settings: { theme: 'dark', pieceSet: id },
        migrated: false,
      });
    }
  });

  it('moves every retired design to the one look, keeping light or dark', () => {
    for (const design of ['clock', 'demo-wall', 'pocket-set', 'scoresheet']) {
      for (const theme of ['light', 'dark'] as const) {
        const raw = JSON.stringify({
          version: 2,
          theme,
          boardTheme: 'green',
          pieceSet: 'calibra',
          design,
        });
        const { settings, migrated } = parseAppearance(raw);
        expect(settings).toEqual({ theme, pieceSet: 'calibra' });
        expect(migrated).toBe(true);
      }
    }
  });

  it('turns retired piece sets into Calibra and leaves Classic alone', () => {
    const load = (pieceSet: string) =>
      parseAppearance(JSON.stringify({ version: 2, theme: 'light', pieceSet })).settings.pieceSet;
    for (const retired of ['pebble', 'kiwen-suwi', 'chessnut', 'merida']) {
      expect(load(retired)).toBe('calibra');
    }
    expect(load('classic')).toBe('classic');
  });

  it('never throws on garbage', () => {
    for (const raw of ['{', 'null', '[]', '"wood"', '12', 'undefined']) {
      expect(() => parseAppearance(raw)).not.toThrow();
      expect(parseAppearance(raw).settings).toEqual(DEFAULT_APPEARANCE);
    }
    expect(parseAppearance('{"theme":"purple","pieceSet":42}').settings).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('otherSchemeLabel', () => {
  it('names the scheme you would switch to', () => {
    expect(otherSchemeLabel('light')).toBe('Switch to Night');
    expect(otherSchemeLabel('dark')).toBe('Switch to Scoresheet');
  });
});
