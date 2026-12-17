/**
 * Groups the ~70 puzzle theme tags into a few families, so the theme picker
 * shows one short row of families and only that family's chips.
 */
export type ThemeFamilyId =
  | 'mates'
  | 'tactics'
  | 'attack'
  | 'defence'
  | 'endgames'
  | 'pawns'
  | 'length'
  | 'goal';

export interface ThemeFamily {
  id: ThemeFamilyId;
  label: string;
}

export const THEME_FAMILIES: readonly ThemeFamily[] = [
  { id: 'mates', label: 'Checkmates' },
  { id: 'tactics', label: 'Tactics' },
  { id: 'attack', label: 'Attack' },
  { id: 'defence', label: 'Defence' },
  { id: 'endgames', label: 'Endgames' },
  { id: 'pawns', label: 'Pawns & specials' },
  { id: 'length', label: 'Phase & length' },
  { id: 'goal', label: 'Goal & source' },
];

const EXPLICIT: Record<string, ThemeFamilyId> = {
  mate: 'mates',
  fork: 'tactics',
  pin: 'tactics',
  skewer: 'tactics',
  discoveredAttack: 'tactics',
  discoveredCheck: 'tactics',
  doubleCheck: 'tactics',
  xRayAttack: 'tactics',
  hangingPiece: 'tactics',
  trappedPiece: 'tactics',
  capturingDefender: 'tactics',
  deflection: 'tactics',
  attraction: 'tactics',
  interference: 'tactics',
  clearance: 'tactics',
  intermezzo: 'tactics',
  kingsideAttack: 'attack',
  queensideAttack: 'attack',
  exposedKing: 'attack',
  attackingF2F7: 'attack',
  sacrifice: 'attack',
  defensiveMove: 'defence',
  quietMove: 'defence',
  zugzwang: 'defence',
  collinearMove: 'defence',
  endgame: 'endgames',
  pawnEndgame: 'endgames',
  rookEndgame: 'endgames',
  bishopEndgame: 'endgames',
  knightEndgame: 'endgames',
  queenEndgame: 'endgames',
  queenRookEndgame: 'endgames',
  advancedPawn: 'pawns',
  promotion: 'pawns',
  underPromotion: 'pawns',
  enPassant: 'pawns',
  castling: 'pawns',
  opening: 'length',
  middlegame: 'length',
  oneMove: 'length',
  short: 'length',
  long: 'length',
  veryLong: 'length',
  advantage: 'goal',
  crushing: 'goal',
  equality: 'goal',
  master: 'goal',
  masterVsMaster: 'goal',
  superGM: 'goal',
};

export function themeFamilyOf(tag: string): ThemeFamilyId {
  const explicit = EXPLICIT[tag];
  if (explicit) return explicit;
  // mateIn1..5, mateIn4+, backRankMate, smotheredMate, arabianMate, ...
  if (/^mateIn/.test(tag) || /Mate$/.test(tag)) return 'mates';
  if (/Endgame$/.test(tag)) return 'endgames';
  return 'tactics';
}

export interface FamilyGroup {
  family: ThemeFamily;
  /** Theme ids in this family that have puzzles, most puzzles first. */
  themes: { id: string; count: number }[];
  total: number;
}

export function groupThemesByFamily(counts: Record<string, number>): FamilyGroup[] {
  const groups = new Map<ThemeFamilyId, FamilyGroup>(
    THEME_FAMILIES.map((family) => [family.id, { family, themes: [], total: 0 }]),
  );
  for (const [id, count] of Object.entries(counts)) {
    if (!(count > 0)) continue;
    const group = groups.get(themeFamilyOf(id));
    if (!group) continue;
    group.themes.push({ id, count });
    group.total += count;
  }
  for (const group of groups.values()) {
    group.themes.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  }
  return THEME_FAMILIES.map((f) => groups.get(f.id)!).filter((g) => g.themes.length > 0);
}
