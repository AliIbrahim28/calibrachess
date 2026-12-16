import { useCallback, useEffect, useState } from 'react';
import type { MoveRecord } from '../analysis/types';
import {
  clearAllSavedGames,
  deleteSavedGame,
  estimateLocalStorageUsage,
  loadSavedGames,
  renameSavedGame,
  updateSavedGameAnalysis,
  upsertSavedGame,
  type SavedGame,
  type StorageUsageInfo,
} from '../history/storage';
import {
  loadSolvedPracticeMap,
  markPracticePositionSolved,
  type SolvedPracticeMap,
} from '../stats/practiceQueue';

export interface UseGameHistoryResult {
  games: SavedGame[];
  solvedPractice: SolvedPracticeMap;
  storageUsage: StorageUsageInfo;
  trimmedNotice: string | null;
  quotaError: string | null;
  offlineReady: boolean;
  saveGame: (game: SavedGame) => void;
  updateGameAnalysis: (
    id: string,
    records: MoveRecord[],
    accuracy: number | null,
  ) => void;
  renameGame: (id: string, title: string) => void;
  deleteGame: (id: string) => void;
  deleteAllGames: () => void;
  markPracticeSolved: (fen: string, foundMoveSan: string) => void;
  refreshFromStorage: () => void;
  dismissNotices: () => void;
}

export function useGameHistory(): UseGameHistoryResult {
  const [games, setGames] = useState<SavedGame[]>(() => loadSavedGames());
  const [solvedPractice, setSolvedPractice] = useState<SolvedPracticeMap>(() =>
    loadSolvedPracticeMap(),
  );
  const [storageUsage, setStorageUsage] = useState<StorageUsageInfo>(() =>
    estimateLocalStorageUsage(),
  );
  const [trimmedNotice, setTrimmedNotice] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    let active = true;
    void navigator.serviceWorker.ready
      .then((reg) => {
        if (active && reg.active) {
          setOfflineReady(true);
        }
      })
      .catch(() => {
        // Ignore service worker check failures
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshUsage = useCallback(() => {
    setStorageUsage(estimateLocalStorageUsage());
  }, []);

  const saveGame = useCallback(
    (game: SavedGame) => {
      const { games: next, result } = upsertSavedGame(game);
      setGames(next);
      if (result.quotaExceeded && result.errorMessage) {
        setQuotaError(result.errorMessage);
      } else {
        setQuotaError(null);
      }
      if (result.trimmedCount > 0) {
        setTrimmedNotice(
          `History limit reached (200 games) — removed ${result.trimmedCount} oldest ${result.trimmedCount === 1 ? 'game' : 'games'}.`,
        );
      }
      refreshUsage();
    },
    [refreshUsage],
  );

  const updateAnalysis = useCallback(
    (id: string, records: MoveRecord[], accuracy: number | null) => {
      const { games: next, result } = updateSavedGameAnalysis(
        id,
        records,
        accuracy,
      );
      setGames(next);
      if (result.quotaExceeded && result.errorMessage) {
        setQuotaError(result.errorMessage);
      }
      refreshUsage();
    },
    [refreshUsage],
  );

  const renameGame = useCallback(
    (id: string, title: string) => {
      const { games: next, result } = renameSavedGame(id, title);
      setGames(next);
      if (result.quotaExceeded && result.errorMessage) {
        setQuotaError(result.errorMessage);
      }
      refreshUsage();
    },
    [refreshUsage],
  );

  const deleteGame = useCallback(
    (id: string) => {
      const { games: next } = deleteSavedGame(id);
      setGames(next);
      setQuotaError(null);
      refreshUsage();
    },
    [refreshUsage],
  );

  const deleteAllGames = useCallback(() => {
    clearAllSavedGames();
    setGames([]);
    setQuotaError(null);
    setTrimmedNotice(null);
    refreshUsage();
  }, [refreshUsage]);

  const markPracticeSolved = useCallback(
    (fen: string, foundMoveSan: string) => {
      const next = markPracticePositionSolved(fen, foundMoveSan);
      setSolvedPractice(next);
      refreshUsage();
    },
    [refreshUsage],
  );

  const refreshFromStorage = useCallback(() => {
    setGames(loadSavedGames());
    setSolvedPractice(loadSolvedPracticeMap());
    refreshUsage();
  }, [refreshUsage]);

  const dismissNotices = useCallback(() => {
    setTrimmedNotice(null);
    setQuotaError(null);
  }, []);

  return {
    games,
    solvedPractice,
    storageUsage,
    trimmedNotice,
    quotaError,
    offlineReady,
    saveGame,
    updateGameAnalysis: updateAnalysis,
    renameGame,
    deleteGame,
    deleteAllGames,
    markPracticeSolved,
    refreshFromStorage,
    dismissNotices,
  };
}
