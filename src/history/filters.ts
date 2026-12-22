import { BOT_RATING_MAX, BOT_RATING_MIN } from '../engine/strength';
import { savedBotRating } from '../game/opponentRating';
import type { Color } from 'chess.js';
import type { SavedGame, SavedGameMode, SavedGameResult } from './storage';

export type HistorySortOption =
  | 'date-desc'
  | 'date-asc'
  | 'accuracy-desc'
  | 'accuracy-asc'
  | 'blunders-desc'
  | 'blunders-asc';

export interface HistoryFilterState {
  query: string;
  result: 'all' | SavedGameResult;
  color: 'all' | Color;
  mode: 'all' | SavedGameMode | 'custom';
  minStrength: number;
  maxStrength: number;
  sortBy: HistorySortOption;
}

export const DEFAULT_HISTORY_FILTERS: HistoryFilterState = {
  query: '',
  result: 'all',
  color: 'all',
  mode: 'all',
  minStrength: BOT_RATING_MIN,
  maxStrength: BOT_RATING_MAX,
  sortBy: 'date-desc',
};

export function filterAndSortGames(
  games: SavedGame[],
  filters: HistoryFilterState,
): SavedGame[] {
  const q = filters.query.trim().toLowerCase();
  const minStr = Math.min(filters.minStrength, filters.maxStrength);
  const maxStr = Math.max(filters.minStrength, filters.maxStrength);

  const filtered = games.filter((game) => {
    if (filters.result !== 'all' && game.result !== filters.result) {
      return false;
    }
    if (filters.color !== 'all' && game.playerColor !== filters.color) {
      return false;
    }
    if (filters.mode === 'custom') {
      if (game.mode !== 'custom-bot' && game.mode !== 'custom-both') {
        return false;
      }
    } else if (filters.mode !== 'all' && game.mode !== filters.mode) {
      return false;
    }
    if (
      game.mode !== 'watch' &&
      game.mode !== 'imported' &&
      game.mode !== 'custom-both' &&
      game.mode !== 'custom-bot' &&
      (savedBotRating(game) < minStr || savedBotRating(game) > maxStr)
    ) {
      return false;
    }
    if (q) {
      const openingMatch = game.opening.toLowerCase().includes(q);
      const titleMatch = game.title.toLowerCase().includes(q);
      const drawMatch = (game.drawReasonLabel ?? '').toLowerCase().includes(q);
      const watchMatch =
        game.mode === 'watch' &&
        (`${game.watchMeta?.whiteBotName ?? ''} ${game.watchMeta?.blackBotName ?? ''}`)
          .toLowerCase()
          .includes(q);
      const importMatch =
        game.mode === 'imported' &&
        (`${game.importMeta?.whiteName ?? ''} ${game.importMeta?.blackName ?? ''} ${game.importMeta?.source ?? ''} ${game.importMeta?.timeClass ?? ''}`)
          .toLowerCase()
          .includes(q);
      if (
        !openingMatch &&
        !titleMatch &&
        !drawMatch &&
        !watchMatch &&
        !importMatch
      ) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case 'date-asc':
        return Date.parse(a.dateIso) - Date.parse(b.dateIso);
      case 'date-desc':
        return Date.parse(b.dateIso) - Date.parse(a.dateIso);
      case 'accuracy-desc': {
        const accA = a.accuracy ?? -1;
        const accB = b.accuracy ?? -1;
        if (accB !== accA) return accB - accA;
        return Date.parse(b.dateIso) - Date.parse(a.dateIso);
      }
      case 'accuracy-asc': {
        const accA = a.accuracy ?? 101;
        const accB = b.accuracy ?? 101;
        if (accA !== accB) return accA - accB;
        return Date.parse(b.dateIso) - Date.parse(a.dateIso);
      }
      case 'blunders-desc':
        if (b.blunders !== a.blunders) return b.blunders - a.blunders;
        return Date.parse(b.dateIso) - Date.parse(a.dateIso);
      case 'blunders-asc':
        if (a.blunders !== b.blunders) return a.blunders - b.blunders;
        return Date.parse(b.dateIso) - Date.parse(a.dateIso);
    }
  });

  return sorted;
}
