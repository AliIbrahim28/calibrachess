import { describe, expect, it } from 'vitest';
import { groupThemesByFamily, THEME_FAMILIES, themeFamilyOf } from './themeFamilies';

describe('themeFamilyOf', () => {
  it('puts every mate pattern in Checkmates', () => {
    for (const t of ['mate', 'mateIn1', 'mateIn4+', 'backRankMate', 'smotheredMate', 'killBoxMate']) {
      expect(themeFamilyOf(t)).toBe('mates');
    }
  });
  it('sorts the other families', () => {
    expect(themeFamilyOf('fork')).toBe('tactics');
    expect(themeFamilyOf('sacrifice')).toBe('attack');
    expect(themeFamilyOf('zugzwang')).toBe('defence');
    expect(themeFamilyOf('rookEndgame')).toBe('endgames');
    expect(themeFamilyOf('enPassant')).toBe('pawns');
    expect(themeFamilyOf('opening')).toBe('length');
    expect(themeFamilyOf('crushing')).toBe('goal');
  });
  it('falls back to Tactics for an unknown tag', () => {
    expect(themeFamilyOf('somethingNew')).toBe('tactics');
  });
});

describe('groupThemesByFamily', () => {
  it('groups, sorts by count, drops empty themes and families', () => {
    const groups = groupThemesByFamily({ fork: 5, pin: 9, mateIn2: 3, castling: 0, bogus: -1 });
    expect(groups.map((g) => g.family.id)).toEqual(['mates', 'tactics']);
    expect(groups[1].themes.map((t) => t.id)).toEqual(['pin', 'fork', 'bogus'].filter((id) => id !== 'bogus'));
    expect(groups[1].total).toBe(14);
  });
  it('has about eight families', () => {
    expect(THEME_FAMILIES).toHaveLength(8);
  });
});
