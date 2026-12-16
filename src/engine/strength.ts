import type { Engine, UciStrengthCapabilities } from './Engine';

/**
 * Strength mapping for Watch Mode bots (approximate ratings).
 *
 * How engine strength is applied to Stockfish:
 * 1. Maximum (~3000+): always uses Skill Level 20 with UCI_LimitStrength=false and no depth cap.
 * 2. When Stockfish advertises `UCI_LimitStrength` and `UCI_Elo` (min..max, typically 1320..3190):
 *    - Ratings inside `[eloMin, eloMax]` use `UCI_LimitStrength=true` and `UCI_Elo=<rating>`
 *      with no artificial depth cap.
 *    - Ratings below `eloMin` (e.g. Beginner ~800, Casual ~1200) disable UCI_LimitStrength,
 *      set a low `Skill Level` (0..4), and apply a shallow `depthCap` (`go depth 2` for
 *      Beginner, `go depth 4` for Casual) so the bot plays genuinely beginner/casual chess.
 * 3. Fallback (if `UCI_LimitStrength`/`UCI_Elo` options are absent):
 *    - Maps 800..3000 linearly onto `Skill Level 0..20`, keeping the shallow depth caps
 *      for Beginner (depth 2) and Casual (depth 4) so weak bots stay genuinely weak.
 */

export const BOT_RATING_MIN = 800;
export const BOT_RATING_MAX = 3000;

export type BotStrengthId =
  | 'beginner'
  | 'casual'
  | 'club'
  | 'strong'
  | 'expert'
  | 'maximum';

export interface BotStrengthLevel {
  id: BotStrengthId;
  label: string;
  approxRating: number;
  ratingDisplay: string;
  fallbackSkillLevel: number;
  /** Applied when rating is below UCI_Elo min (or when UCI_Elo is unavailable). */
  lowRatingDepthCap: number | null;
  summary: string;
}

export const BOT_STRENGTH_LEVELS: readonly BotStrengthLevel[] = [
  {
    id: 'beginner',
    label: 'Beginner',
    approxRating: 800,
    ratingDisplay: '~800',
    fallbackSkillLevel: 0,
    lowRatingDepthCap: 2,
    summary: 'Makes frequent tactical errors; shallow search',
  },
  {
    id: 'casual',
    label: 'Casual',
    approxRating: 1200,
    ratingDisplay: '~1200',
    fallbackSkillLevel: 3,
    lowRatingDepthCap: 4,
    summary: 'Knows basic tactics; occasional oversights',
  },
  {
    id: 'club',
    label: 'Club',
    approxRating: 1600,
    ratingDisplay: '~1600',
    fallbackSkillLevel: 8,
    lowRatingDepthCap: null,
    summary: 'Solid club-level development and tactics',
  },
  {
    id: 'strong',
    label: 'Strong',
    approxRating: 2000,
    ratingDisplay: '~2000',
    fallbackSkillLevel: 13,
    lowRatingDepthCap: null,
    summary: 'Sharp tactical calculation and positional sense',
  },
  {
    id: 'expert',
    label: 'Expert',
    approxRating: 2400,
    ratingDisplay: '~2400',
    fallbackSkillLevel: 17,
    lowRatingDepthCap: null,
    summary: 'Master-strength play with deep planning',
  },
  {
    id: 'maximum',
    label: 'Maximum',
    approxRating: 3000,
    ratingDisplay: '~3000+',
    fallbackSkillLevel: 20,
    lowRatingDepthCap: null,
    summary: 'Full-strength Stockfish with no limits',
  },
];

export interface ResolvedBotEnginePlan {
  approxRating: number;
  level: BotStrengthLevel;
  mode: 'maximum' | 'uci-elo' | 'skill-depth-cap' | 'skill-fallback';
  useLimitStrength: boolean;
  uciElo: number | null;
  skillLevel: number | null;
  depthCap: number | null;
}

export function clampBotRating(rating: number): number {
  if (!Number.isFinite(rating)) return 1600;
  return Math.max(BOT_RATING_MIN, Math.min(BOT_RATING_MAX, Math.round(rating)));
}

export function getNearestStrengthLevel(rating: number): BotStrengthLevel {
  const clamped = clampBotRating(rating);
  let best = BOT_STRENGTH_LEVELS[0];
  let bestDist = Math.abs(clamped - best.approxRating);
  for (const level of BOT_STRENGTH_LEVELS) {
    const dist = Math.abs(clamped - level.approxRating);
    if (dist < bestDist) {
      best = level;
      bestDist = dist;
    }
  }
  return best;
}

export function formatApproxRating(rating: number): string {
  const clamped = clampBotRating(rating);
  if (clamped >= 2950) return '~3000+';
  return `~${clamped}`;
}

export function formatBotName(rating: number): string {
  return `Stockfish ${formatApproxRating(rating)}`;
}

/**
 * Parse `option name UCI_LimitStrength` and `option name UCI_Elo ... min X max Y`
 * lines returned by Stockfish after `uci`.
 */
export function parseUciStrengthCapabilities(
  uciLines: string[],
): UciStrengthCapabilities {
  let hasLimitStrength = false;
  let eloMin: number | null = null;
  let eloMax: number | null = null;

  for (const raw of uciLines) {
    const line = raw.trim();
    if (/^option\s+name\s+UCI_LimitStrength\b/i.test(line)) {
      hasLimitStrength = true;
    }
    const eloMatch =
      /^option\s+name\s+UCI_Elo\b.*\bmin\s+(\d+)\b.*\bmax\s+(\d+)\b/i.exec(line);
    if (eloMatch) {
      eloMin = Number.parseInt(eloMatch[1], 10);
      eloMax = Number.parseInt(eloMatch[2], 10);
    }
  }

  return { hasLimitStrength, eloMin, eloMax };
}

function interpolateLowSkill(rating: number, threshold: number): number {
  const span = Math.max(100, threshold - BOT_RATING_MIN);
  const ratio = Math.max(0, Math.min(1, (rating - BOT_RATING_MIN) / span));
  return Math.round(ratio * 4);
}

function depthCapForLowRating(rating: number): number {
  if (rating <= 950) return 2;
  if (rating <= 1100) return 3;
  if (rating <= 1250) return 4;
  return 5;
}

/**
 * Compute the exact UCI options and optional depth cap for a target approximate rating.
 */
export function resolveBotEnginePlan(
  rating: number,
  capabilities: UciStrengthCapabilities,
): ResolvedBotEnginePlan {
  const clamped = clampBotRating(rating);
  const level = getNearestStrengthLevel(clamped);

  // Maximum always uses Skill Level 20 with no limits
  if (clamped >= 2950) {
    return {
      approxRating: clamped,
      level: BOT_STRENGTH_LEVELS[BOT_STRENGTH_LEVELS.length - 1],
      mode: 'maximum',
      useLimitStrength: false,
      uciElo: null,
      skillLevel: 20,
      depthCap: null,
    };
  }

  const hasEloRange =
    capabilities.hasLimitStrength &&
    capabilities.eloMin !== null &&
    capabilities.eloMax !== null;

  if (hasEloRange) {
    const eloMin = capabilities.eloMin!;
    const eloMax = capabilities.eloMax!;

    if (clamped >= eloMin && clamped <= eloMax) {
      return {
        approxRating: clamped,
        level,
        mode: 'uci-elo',
        useLimitStrength: true,
        uciElo: clamped,
        skillLevel: null,
        depthCap: null,
      };
    }

    if (clamped < eloMin) {
      return {
        approxRating: clamped,
        level,
        mode: 'skill-depth-cap',
        useLimitStrength: false,
        uciElo: null,
        skillLevel: interpolateLowSkill(clamped, eloMin),
        depthCap: depthCapForLowRating(clamped),
      };
    }

    // Above engine's UCI_Elo max -> full strength
    return {
      approxRating: clamped,
      level: BOT_STRENGTH_LEVELS[BOT_STRENGTH_LEVELS.length - 1],
      mode: 'maximum',
      useLimitStrength: false,
      uciElo: null,
      skillLevel: 20,
      depthCap: null,
    };
  }

  // Fallback when UCI_LimitStrength / UCI_Elo options are absent
  const ratio = (clamped - BOT_RATING_MIN) / (BOT_RATING_MAX - BOT_RATING_MIN);
  const mappedSkill = Math.max(0, Math.min(20, Math.round(ratio * 20)));
  const depthCap = clamped <= 1250 ? depthCapForLowRating(clamped) : null;

  return {
    approxRating: clamped,
    level,
    mode: 'skill-fallback',
    useLimitStrength: false,
    uciElo: null,
    skillLevel: mappedSkill,
    depthCap,
  };
}

/**
 * Apply a resolved strength plan onto an initialized Stockfish Engine instance.
 */
export function applyStrengthPlanToEngine(
  engine: Engine,
  rating: number,
): ResolvedBotEnginePlan {
  const capabilities = engine.getUciCapabilities();
  const plan = resolveBotEnginePlan(rating, capabilities);

  if (capabilities.hasLimitStrength) {
    engine.setOption('UCI_LimitStrength', plan.useLimitStrength);
    if (plan.useLimitStrength && plan.uciElo !== null) {
      engine.setOption('UCI_Elo', plan.uciElo);
    }
  }

  if (plan.skillLevel !== null) {
    engine.setSkillLevel(plan.skillLevel);
  }

  return plan;
}
