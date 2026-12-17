import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../hooks/appearanceModel';
import { designDefaults } from '../hooks/useAppearance';
import { BOARD_THEMES, PIECE_SETS } from '../hooks/appearanceModel';
import { DESIGNS, designFromSearch, designInfo, isDesignId } from './designs';

const css = import.meta.glob('../styles/design-*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('designs', () => {
  it('keeps Tournament clock selectable and lists every design once', () => {
    const ids = DESIGNS.map((d) => d.id);
    expect(ids).toContain('clock');
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of DESIGNS) {
      expect(isDesignId(d.id)).toBe(true);
      expect(d.concept.length).toBeGreaterThan(20);
      for (const { id } of BOARD_THEMES) expect(d.boards[id]).toBeTruthy();
      expect(PIECE_SETS.some((p) => p.id === d.pieceSet)).toBe(true);
      expect(d.swatch).toHaveLength(5);
    }
  });

  it('has at least one dark-first and one light-first design besides the clock', () => {
    const others = DESIGNS.filter((d) => d.id !== 'clock');
    expect(others.some((d) => d.firstMode === 'dark')).toBe(true);
    expect(others.some((d) => d.firstMode === 'light')).toBe(true);
  });

  it('reads ?design= from the address and ignores unknown ids', () => {
    expect(designFromSearch('?design=scoresheet')).toBe('scoresheet');
    expect(designFromSearch('?x=1&design=clock')).toBe('clock');
    expect(designFromSearch('?design=neon')).toBeNull();
    expect(designFromSearch('')).toBeNull();
    expect(designInfo('nope' as never).id).toBe('scoresheet');
  });

  it('switches to the mode, first board and pieces a design was drawn with', () => {
    const start = { ...DEFAULT_APPEARANCE, boardTheme: 'slate' as const };
    for (const d of DESIGNS) {
      expect(designDefaults(start, d.id)).toEqual({
        theme: d.firstMode,
        boardTheme: 'wood',
        pieceSet: d.pieceSet,
        design: d.id,
      });
    }
  });

  it('scopes every design stylesheet to its own data-design', () => {
    const files = Object.entries(css);
    expect(files.length).toBeGreaterThan(0);
    for (const [path, text] of files) {
      const id = /design-([\w-]+)\.css$/.exec(path)![1];
      expect(isDesignId(id)).toBe(true);
      // Every rule outside @font-face and @media wrappers names this design.
      const selectors = text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/@font-face\s*\{[^}]*\}/g, '')
        .match(/[^{}]+(?=\{)/g)!
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('@'));
      expect(selectors.length).toBeGreaterThan(20);
      for (const sel of selectors) {
        for (const part of sel.split(',')) {
          expect(part, `${path}: ${part}`).toContain(`[data-design='${id}']`);
        }
      }
    }
  });
});
