import { computeMoveAccuracy } from '../coach/explain';
import { savedBotRating } from '../game/opponentRating';
import { detectPrimaryPattern } from '../coach/patterns';
import { detectGamePhase } from '../coach/strategy';
import type { GamePhase } from '../coach/types';
import type { SavedGame, SavedGameResult } from '../history/storage';

export const MIN_GAMES_FOR_STATS = 3;

export type MistakeCategoryId =
  | 'hung-piece'
  | 'missed-tactic'
  | 'missed-mate'
  | 'allowed-mate'
  | 'opening-mistake'
  | 'endgame-mistake'
  | 'loose-piece'
  | 'fork'
  | 'pin'
  | 'back-rank';

export const MISTAKE_CATEGORY_LABELS: Record<MistakeCategoryId, string> = {
  'hung-piece': 'Hung piece',
  'missed-tactic': 'Missed tactic',
  'missed-mate': 'Missed mate',
  'allowed-mate': 'Allowed mate',
  'opening-mistake': 'Opening mistake',
  'endgame-mistake': 'Endgame mistake',
  'loose-piece': 'Loose piece',
  fork: 'Fork',
  pin: 'Pin',
  'back-rank': 'Back-rank weakness',
};

export interface AccuracyTrendPoint {
  gameId: string;
  dateIso: string;
  accuracy: number;
  result: SavedGameResult;
  opening: string;
}

export interface MistakesPerGamePoint {
  gameId: string;
  dateIso: string;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
}

export interface PhaseStat {
  phase: GamePhase;
  label: string;
  moveCount: number;
  averageAccuracy: number | null;
  blunders: number;
  blundersPer100: number;
}

export interface MistakeTypeStat {
  id: MistakeCategoryId;
  label: string;
  count: number;
  percent: number;
}

export interface ColorSplitStat {
  games: number;
  averageAccuracy: number | null;
}

export type StatsSourceFilter = 'all' | 'played' | 'imported';

export interface StatsFilterOptions {
  includeImported?: boolean;
  includeCustom?: boolean;
  sourceFilter?: StatsSourceFilter;
}

export interface AggregatedStats {
  gamesWithRecords: number;
  hasEnoughData: boolean;
  gamesNeeded: number;
  wins: number;
  draws: number;
  losses: number;
  averageAccuracy: number | null;
  accuracyTrend: AccuracyTrendPoint[];
  mistakesPerGame: MistakesPerGamePoint[];
  phases: PhaseStat[];
  weakestPhase: PhaseStat | null;
  mistakeTypes: MistakeTypeStat[];
  totalMistakeTags: number;
  avgFirstMistakeMove: number | null;
  avgBiggestSwingMove: number | null;
  colorSplit: {
    white: ColorSplitStat;
    black: ColorSplitStat;
  };
  /** Average Stockfish level for local games only (never mixed with real ratings). */
  avgLocalBotRating: number | null;
  /** Average real opponent rating for imported games only (never mixed with engine levels). */
  avgImportedOpponentRating: number | null;
  importedGamesCount: number;
  localGamesCount: number;
  statsSignature: string;
}

const PHASE_LABELS: Record<GamePhase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

const ALL_MISTAKE_IDS: MistakeCategoryId[] = [
  'hung-piece',
  'missed-tactic',
  'missed-mate',
  'allowed-mate',
  'opening-mistake',
  'endgame-mistake',
  'loose-piece',
  'fork',
  'pin',
  'back-rank',
];

export function isGameEligibleForPlayerStats(
  game: SavedGame,
  options?: StatsFilterOptions,
): boolean {
  if (game.mode === 'watch') return false;
  if (game.mode === 'custom-both') return false;
  if (game.mode === 'imported' && game.importMeta?.sideChoice === 'neither') {
    return false;
  }

  const includeCustom = options?.includeCustom ?? false;
  if (game.mode === 'custom-bot' && !includeCustom) {
    return false;
  }

  const includeImported = options?.includeImported ?? true;
  const sourceFilter: StatsSourceFilter = options?.sourceFilter ?? 'all';

  if (game.mode === 'imported') {
    if (!includeImported) return false;
    if (sourceFilter === 'played') return false;
  } else {
    if (sourceFilter === 'imported') return false;
  }

  return true;
}

export function computePlayerStats(
  savedGames: SavedGame[],
  options?: StatsFilterOptions,
): AggregatedStats {
  // Strictly exclude Watch matches and Imported "Neither" study games from player stats;
  // only games played by the user with stored MoveRecords are counted.
  const analyzedGames = savedGames
    .filter(
      (g) =>
        isGameEligibleForPlayerStats(g, options) &&
        g.moveRecords.some((r) => r.color === g.playerColor),
    )
    .sort((a, b) => Date.parse(a.dateIso) - Date.parse(b.dateIso)); // oldest -> newest for trends

  const gamesWithRecords = analyzedGames.length;
  const hasEnoughData = gamesWithRecords >= MIN_GAMES_FOR_STATS;
  const gamesNeeded = Math.max(0, MIN_GAMES_FOR_STATS - gamesWithRecords);

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let totalGameAccuracySum = 0;
  let totalGameAccuracyCount = 0;

  const phaseAcc: Record<
    GamePhase,
    { moveCount: number; accSum: number; blunders: number }
  > = {
    opening: { moveCount: 0, accSum: 0, blunders: 0 },
    middlegame: { moveCount: 0, accSum: 0, blunders: 0 },
    endgame: { moveCount: 0, accSum: 0, blunders: 0 },
  };

  const mistakeCounts: Record<MistakeCategoryId, number> = {
    'hung-piece': 0,
    'missed-tactic': 0,
    'missed-mate': 0,
    'allowed-mate': 0,
    'opening-mistake': 0,
    'endgame-mistake': 0,
    'loose-piece': 0,
    fork: 0,
    pin: 0,
    'back-rank': 0,
  };

  const firstMistakeMoves: number[] = [];
  const biggestSwingMoves: number[] = [];

  let whiteGames = 0;
  let whiteAccSum = 0;
  let whiteAccCount = 0;
  let blackGames = 0;
  let blackAccSum = 0;
  let blackAccCount = 0;

  const recentGames = analyzedGames.slice(-20);
  const accuracyTrend: AccuracyTrendPoint[] = [];
  const mistakesPerGame: MistakesPerGamePoint[] = [];

  for (const game of analyzedGames) {
    if (game.result === 'win') wins += 1;
    else if (game.result === 'loss') losses += 1;
    else draws += 1;

    const myMoves = game.moveRecords
      .filter((r) => r.color === game.playerColor)
      .sort((a, b) => a.ply - b.ply);

    const computedGameAcc =
      game.accuracy !== null
        ? game.accuracy
        : myMoves.length > 0
          ? myMoves.reduce((s, r) => s + computeMoveAccuracy(r.winPctLoss), 0) /
            myMoves.length
          : null;

    if (computedGameAcc !== null) {
      totalGameAccuracySum += computedGameAcc;
      totalGameAccuracyCount += 1;
    }

    if (game.playerColor === 'w') {
      whiteGames += 1;
      if (computedGameAcc !== null) {
        whiteAccSum += computedGameAcc;
        whiteAccCount += 1;
      }
    } else {
      blackGames += 1;
      if (computedGameAcc !== null) {
        blackAccSum += computedGameAcc;
        blackAccCount += 1;
      }
    }

    let firstMistakeMove: number | null = null;
    let biggestSwingMove: number | null = null;
    let biggestSwingLoss = -1;

    for (const rec of myMoves) {
      const moveNum = Math.ceil(rec.ply / 2);
      const phase = detectGamePhase(rec.fenBefore);
      const moveAcc = computeMoveAccuracy(rec.winPctLoss);

      phaseAcc[phase].moveCount += 1;
      phaseAcc[phase].accSum += moveAcc;
      if (rec.class === 'blunder') {
        phaseAcc[phase].blunders += 1;
      }

      const isError =
        rec.class === 'blunder' ||
        rec.class === 'mistake' ||
        rec.class === 'inaccuracy';

      if (
        firstMistakeMove === null &&
        (rec.class === 'mistake' || rec.class === 'blunder')
      ) {
        firstMistakeMove = moveNum;
      }

      if (rec.winPctLoss > biggestSwingLoss) {
        biggestSwingLoss = rec.winPctLoss;
        biggestSwingMove = moveNum;
      }

      if (isError || rec.flags.missedOpportunity) {
        if (rec.flags.hungPiece) mistakeCounts['hung-piece'] += 1;
        if (rec.flags.missedOpportunity) mistakeCounts['missed-tactic'] += 1;
        if (rec.flags.missedMate) mistakeCounts['missed-mate'] += 1;
        if (rec.flags.allowedMate) mistakeCounts['allowed-mate'] += 1;
        if (phase === 'opening' && isError) mistakeCounts['opening-mistake'] += 1;
        if (phase === 'endgame' && isError) mistakeCounts['endgame-mistake'] += 1;

        const pattern = detectPrimaryPattern({
          fenAfter: rec.fenAfter,
          playerColor: game.playerColor,
          opponentReplyUci: rec.opponentReplyUci,
          isMateFlag: rec.flags.allowedMate || rec.flags.missedMate,
          isHungPiece: rec.flags.hungPiece,
        });

        if (pattern === 'loose-piece') mistakeCounts['loose-piece'] += 1;
        else if (pattern === 'fork') mistakeCounts.fork += 1;
        else if (pattern === 'pin' || pattern === 'skewer') mistakeCounts.pin += 1;
        else if (pattern === 'back-rank') mistakeCounts['back-rank'] += 1;
      }
    }

    if (firstMistakeMove !== null) {
      firstMistakeMoves.push(firstMistakeMove);
    }
    if (biggestSwingMove !== null && biggestSwingLoss > 0) {
      biggestSwingMoves.push(biggestSwingMove);
    }
  }

  for (const game of recentGames) {
    const myMoves = game.moveRecords.filter((r) => r.color === game.playerColor);
    const acc =
      game.accuracy !== null
        ? game.accuracy
        : myMoves.length > 0
          ? myMoves.reduce((s, r) => s + computeMoveAccuracy(r.winPctLoss), 0) /
            myMoves.length
          : 0;

    accuracyTrend.push({
      gameId: game.id,
      dateIso: game.dateIso,
      accuracy: Math.round(acc * 10) / 10,
      result: game.result,
      opening: game.opening,
    });

    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    for (const r of myMoves) {
      if (r.class === 'blunder') blunders += 1;
      else if (r.class === 'mistake') mistakes += 1;
      else if (r.class === 'inaccuracy') inaccuracies += 1;
    }
    mistakesPerGame.push({
      gameId: game.id,
      dateIso: game.dateIso,
      blunders,
      mistakes,
      inaccuracies,
    });
  }

  const phases: PhaseStat[] = (
    ['opening', 'middlegame', 'endgame'] as GamePhase[]
  ).map((phase) => {
    const bucket = phaseAcc[phase];
    const avgAcc =
      bucket.moveCount > 0 ? bucket.accSum / bucket.moveCount : null;
    const blundersPer100 =
      bucket.moveCount > 0 ? (bucket.blunders / bucket.moveCount) * 100 : 0;
    return {
      phase,
      label: PHASE_LABELS[phase],
      moveCount: bucket.moveCount,
      averageAccuracy: avgAcc,
      blunders: bucket.blunders,
      blundersPer100,
    };
  });

  const populatedPhases = phases.filter((p) => p.moveCount > 0);
  const weakestPhase =
    populatedPhases.length > 0
      ? populatedPhases.reduce((worst, candidate) => {
          const worstAcc = worst.averageAccuracy ?? 100;
          const candAcc = candidate.averageAccuracy ?? 100;
          if (candAcc < worstAcc - 0.1) return candidate;
          if (
            Math.abs(candAcc - worstAcc) <= 0.1 &&
            candidate.blundersPer100 > worst.blundersPer100
          ) {
            return candidate;
          }
          return worst;
        })
      : null;

  const totalMistakeTags = ALL_MISTAKE_IDS.reduce(
    (sum, id) => sum + mistakeCounts[id],
    0,
  );

  const mistakeTypes: MistakeTypeStat[] = ALL_MISTAKE_IDS.map((id) => ({
    id,
    label: MISTAKE_CATEGORY_LABELS[id],
    count: mistakeCounts[id],
    percent:
      totalMistakeTags > 0 ? (mistakeCounts[id] / totalMistakeTags) * 100 : 0,
  })).sort((a, b) => b.count - a.count);

  const averageAccuracy =
    totalGameAccuracyCount > 0
      ? totalGameAccuracySum / totalGameAccuracyCount
      : null;

  const avgFirstMistakeMove =
    firstMistakeMoves.length > 0
      ? firstMistakeMoves.reduce((s, n) => s + n, 0) / firstMistakeMoves.length
      : null;

  const avgBiggestSwingMove =
    biggestSwingMoves.length > 0
      ? biggestSwingMoves.reduce((s, n) => s + n, 0) / biggestSwingMoves.length
      : null;

  const statsSignature = [
    gamesWithRecords,
    wins,
    draws,
    losses,
    averageAccuracy !== null ? Math.round(averageAccuracy) : 'na',
    weakestPhase?.phase ?? 'none',
    mistakeTypes
      .slice(0, 5)
      .map((m) => `${m.id}:${m.count}`)
      .join(','),
  ].join('|');

  let localRatingSum = 0;
  let localGamesCount = 0;
  let importedOppRatingSum = 0;
  let importedOppRatingCount = 0;
  let importedGamesCount = 0;

  for (const g of analyzedGames) {
    if (g.mode === 'imported') {
      importedGamesCount += 1;
      if (
        typeof g.importMeta?.opponentRating === 'number' &&
        g.importMeta.opponentRating > 0
      ) {
        importedOppRatingSum += g.importMeta.opponentRating;
        importedOppRatingCount += 1;
      }
    } else {
      localGamesCount += 1;
      localRatingSum += savedBotRating(g);
    }
  }

  const avgLocalBotRating =
    localGamesCount > 0 ? Math.round(localRatingSum / localGamesCount) : null;
  const avgImportedOpponentRating =
    importedOppRatingCount > 0
      ? Math.round(importedOppRatingSum / importedOppRatingCount)
      : null;

  return {
    gamesWithRecords,
    hasEnoughData,
    gamesNeeded,
    wins,
    draws,
    losses,
    averageAccuracy,
    accuracyTrend,
    mistakesPerGame,
    phases,
    weakestPhase,
    mistakeTypes,
    totalMistakeTags,
    avgFirstMistakeMove,
    avgBiggestSwingMove,
    colorSplit: {
      white: {
        games: whiteGames,
        averageAccuracy: whiteAccCount > 0 ? whiteAccSum / whiteAccCount : null,
      },
      black: {
        games: blackGames,
        averageAccuracy: blackAccCount > 0 ? blackAccSum / blackAccCount : null,
      },
    },
    avgLocalBotRating,
    avgImportedOpponentRating,
    importedGamesCount,
    localGamesCount,
    statsSignature,
  };
}
