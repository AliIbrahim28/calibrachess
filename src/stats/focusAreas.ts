import { sharedGeminiClient, type GeminiClient } from '../ai/gemini';
import { extractMoveTokens, parseGeminiJson } from '../ai/validate';
import type { AggregatedStats, MistakeCategoryId } from './computeStats';

export const TRAINING_PLAN_STORAGE_KEY = 'chess-coach-training-plan-v1';

export interface FocusArea {
  id: string;
  title: string;
  tip: string;
}

const MISTAKE_TIPS: Record<MistakeCategoryId, { title: string; tip: string }> = {
  'hung-piece': {
    title: 'Hung pieces',
    tip: 'Most of your blunders are hung pieces: before every move, check which of your pieces are undefended and whether your destination square is safe.',
  },
  'missed-tactic': {
    title: 'Missed tactics',
    tip: 'You often pass up tactical wins: scan all checks, captures, and threats before settling on a quiet move.',
  },
  'missed-mate': {
    title: 'Missed checkmates',
    tip: 'Several games had forcing checkmates available: when the enemy king is exposed, calculate checks first.',
  },
  'allowed-mate': {
    title: 'King safety and mate threats',
    tip: 'Opponents are finding forcing checkmates against you: check enemy checks and mating nets before pushing pawns near your king.',
  },
  'opening-mistake': {
    title: 'Opening precision',
    tip: 'Many errors happen early: prioritize central pawns, smooth knight and bishop development, and early castling.',
  },
  'endgame-mistake': {
    title: 'Endgame technique',
    tip: 'Points slip away in the endgame: activate your king early and calculate pawn races carefully before trading pieces.',
  },
  'loose-piece': {
    title: 'Loose pieces',
    tip: 'Undefended pieces invite sudden tactics: keep your pieces protected by pawns or teammates whenever possible.',
  },
  fork: {
    title: 'Vulnerability to forks',
    tip: 'Watch for enemy knights and queens that can attack two of your valuable pieces on the same turn.',
  },
  pin: {
    title: 'Pins and skewers',
    tip: 'Check files and diagonals where your king, queen, or rook line up with another piece before committing.',
  },
  'back-rank': {
    title: 'Back-rank safety',
    tip: 'Give your castled king a breathing square (luft) or keep a rook guarding your back rank.',
  },
};

/**
 * Deterministic top-3 focus areas derived strictly from aggregated stats.
 */
export function computeFocusAreas(stats: AggregatedStats): FocusArea[] {
  const areas: FocusArea[] = [];
  const usedIds = new Set<string>();

  // 1. Pick top non-zero mistake categories first
  for (const cat of stats.mistakeTypes) {
    if (areas.length >= 3) break;
    if (cat.count <= 0) break;
    const rule = MISTAKE_TIPS[cat.id];
    areas.push({
      id: cat.id,
      title: `${rule.title} (${cat.count})`,
      tip: rule.tip,
    });
    usedIds.add(cat.id);
  }

  // 2. Weakest phase if still under 3 focus areas
  if (areas.length < 3 && stats.weakestPhase) {
    const phaseId = `phase-${stats.weakestPhase.phase}`;
    if (
      !usedIds.has(`${stats.weakestPhase.phase}-mistake`) &&
      !usedIds.has(phaseId)
    ) {
      const phaseTips: Record<string, string> = {
        opening:
          'Your opening accuracy lags behind later phases: aim for fast development, center control, and early castling.',
        middlegame:
          'Most of your point losses happen in the middlegame: pause on tactical turns to check your opponent’s sharpest reply.',
        endgame:
          'Your endgame is your biggest opportunity to gain rating: bring your king toward the center and calculate pawn endings step by step.',
      };
      areas.push({
        id: phaseId,
        title: `Weakest phase: ${stats.weakestPhase.label}`,
        tip: phaseTips[stats.weakestPhase.phase],
      });
      usedIds.add(phaseId);
    }
  }

  // 3. Color split gap (>= 6% difference) if still under 3
  if (
    areas.length < 3 &&
    stats.colorSplit.white.averageAccuracy !== null &&
    stats.colorSplit.black.averageAccuracy !== null
  ) {
    const diff =
      stats.colorSplit.white.averageAccuracy -
      stats.colorSplit.black.averageAccuracy;
    if (Math.abs(diff) >= 6) {
      const weaker = diff > 0 ? 'Black' : 'White';
      areas.push({
        id: `color-${weaker.toLowerCase()}`,
        title: `Playing as ${weaker}`,
        tip: `Your accuracy as ${weaker} trails your other side by ${Math.round(Math.abs(diff))}%: focus on solid piece development and safe king shelter before counterattacking.`,
      });
    }
  }

  // 4. Fallback general habit so there are always helpful tips once stats unlock
  const fallbacks: FocusArea[] = [
    {
      id: 'blunder-check',
      title: 'Pre-move blunder check',
      tip: 'Before releasing each move, ask what your opponent’s most forcing check or capture will be on the next turn.',
    },
    {
      id: 'piece-activity',
      title: 'Piece coordination',
      tip: 'In quiet positions, locate your least active piece and improve its square rather than making random pawn pushes.',
    },
    {
      id: 'review-habit',
      title: 'Review your worst moment',
      tip: 'After each game, replay the single move with the largest swing to build pattern recognition for next time.',
    },
  ];

  for (const fb of fallbacks) {
    if (areas.length >= 3) break;
    areas.push(fb);
  }

  return areas.slice(0, 3);
}

interface CachedTrainingPlan {
  signature: string;
  model: string;
  plan: string;
}

export function getCachedTrainingPlan(
  statsSignature: string,
  model: string,
): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TRAINING_PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedTrainingPlan>;
    if (
      parsed.signature === statsSignature &&
      parsed.model === model &&
      typeof parsed.plan === 'string' &&
      parsed.plan.trim().length > 0
    ) {
      return parsed.plan.trim();
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedTrainingPlan(entry: CachedTrainingPlan): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      TRAINING_PLAN_STORAGE_KEY,
      JSON.stringify(entry),
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Validate Gemini's 3-sentence training plan: must be valid JSON `{ "plan": string }`,
 * concise (<= 650 chars), and MUST NOT invent or mention any chess moves.
 */
export function validateTrainingPlanResponse(rawText: string): string | null {
  const parsed = parseGeminiJson(rawText);
  if (!parsed) return null;
  const plan = (parsed as Record<string, unknown>).plan;
  if (typeof plan !== 'string') return null;
  const trimmed = plan.trim();
  if (!trimmed || trimmed.length > 650) return null;

  // Reject any chess moves invented in the training plan
  const moves = extractMoveTokens(trimmed);
  if (moves.length > 0) {
    console.debug(
      '[ChessCoach Gemini] Rejected training plan containing move tokens:',
      moves.map((m) => m.raw).join(', '),
    );
    return null;
  }

  return trimmed;
}

/**
 * Optional Gemini training plan: sends ONLY aggregated counts (no FENs, no personal data).
 * Cached in localStorage until stats change.
 */
export async function generateTrainingPlanWithGemini(
  stats: AggregatedStats,
  client: GeminiClient = sharedGeminiClient,
): Promise<{ ok: boolean; plan: string | null; message?: string }> {
  const status = client.getStatus();
  const cached = getCachedTrainingPlan(stats.statsSignature, status.config.model);
  if (cached) {
    return { ok: true, plan: cached };
  }

  if (!status.isActive) {
    return {
      ok: false,
      plan: null,
      message: 'Enable Gemini with a valid key in Settings to generate a custom plan.',
    };
  }

  const topMistakes = stats.mistakeTypes
    .filter((m) => m.count > 0)
    .slice(0, 5)
    .map((m) => `${m.label}: ${m.count} (${Math.round(m.percent)}%)`)
    .join(', ');

  const phaseSummary = stats.phases
    .map(
      (p) =>
        `${p.label}: ${p.averageAccuracy !== null ? `${Math.round(p.averageAccuracy)}% acc` : 'no moves'}, ${p.blundersPer100.toFixed(1)} blunders/100`,
    )
    .join('; ');

  const prompt = [
    'You are a calm, encouraging chess coach writing a short personal training plan from aggregated game statistics ONLY.',
    'Do NOT mention any specific chess moves, squares, or board coordinates. Write exactly 3 concise plain-language sentences tailored to these numbers.',
    'Reply with JSON only, exact shape: { "plan": string }',
    '',
    'AGGREGATED COUNTS:',
    `- Games analyzed: ${stats.gamesWithRecords} (${stats.wins}W / ${stats.draws}D / ${stats.losses}L)`,
    `- Average accuracy: ${stats.averageAccuracy !== null ? `${Math.round(stats.averageAccuracy)}%` : 'unknown'}`,
    `- Phase breakdown: ${phaseSummary}`,
    `- Weakest phase: ${stats.weakestPhase ? stats.weakestPhase.label : 'none'}`,
    `- Top mistake types: ${topMistakes || 'none'}`,
    `- Average move of first mistake: ${stats.avgFirstMistakeMove !== null ? stats.avgFirstMistakeMove.toFixed(1) : 'n/a'}`,
    `- White accuracy: ${stats.colorSplit.white.averageAccuracy !== null ? `${Math.round(stats.colorSplit.white.averageAccuracy)}%` : 'n/a'}, Black accuracy: ${stats.colorSplit.black.averageAccuracy !== null ? `${Math.round(stats.colorSplit.black.averageAccuracy)}%` : 'n/a'}`,
  ].join('\n');

  const response = await client.request({
    prompt,
    channel: 'training-plan',
    dedupeKey: `training-plan|${stats.statsSignature}|${status.config.model}`,
    maxOutputTokens: 300,
  });

  if (!response.ok) {
    return { ok: false, plan: null, message: response.message };
  }

  const validated = validateTrainingPlanResponse(response.text);
  if (!validated) {
    return {
      ok: false,
      plan: null,
      message: 'Could not validate the generated plan — use the focus tips above.',
    };
  }

  saveCachedTrainingPlan({
    signature: stats.statsSignature,
    model: status.config.model,
    plan: validated,
  });

  return { ok: true, plan: validated };
}
