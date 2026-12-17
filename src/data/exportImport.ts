import { GEMINI_CONFIG_STORAGE_KEY } from '../ai/gemini';
import {
  formatGamePgn,
  HISTORY_SCHEMA_VERSION,
  HISTORY_STORAGE_KEY,
  loadSavedGames,
  MAX_SAVED_GAMES,
  migrateHistoryPayload,
  persistSavedGames,
  type SavedGame,
} from '../history/storage';
import { TRAINING_PLAN_STORAGE_KEY } from '../stats/focusAreas';
import {
  loadSolvedPracticeMap,
  PRACTICE_SOLVED_STORAGE_KEY,
  saveSolvedPracticeMap,
  type SolvedPracticeMap,
} from '../stats/practiceQueue';

import {
  loadSavedPositions,
  mergeSavedPositions,
  migrateMyPositions,
  MY_POSITIONS_STORAGE_KEY,
  saveSavedPositions,
  type SavedPosition,
} from '../editor/positions';
import {
  loadPuzzleProgress,
  migratePuzzleProgress,
  PUZZLE_PROGRESS_STORAGE_KEY,
  PUZZLE_SETTINGS_STORAGE_KEY,
  savePuzzleProgress,
  type PuzzleProgress,
} from '../puzzles/progress';
import {
  PLAY_VOICE_STORAGE_KEY,
  PUZZLE_VOICE_STORAGE_KEY,
  REVIEW_VOICE_STORAGE_KEY,
  WATCH_VOICE_STORAGE_KEY,
} from '../voice/voiceStore';
import { WATCH_COMMENTARY_SETTINGS_KEY } from '../watch/commentary';
import { WATCH_DRAW_RULES_STORAGE_KEY } from '../watch/drawRules';

export const BACKUP_SCHEMA_VERSION = 5;
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024; // 20 MB

const COACH_SETTINGS_KEY = 'chess-coach-settings-v1';
const APPEARANCE_STORAGE_KEY = 'chess-coach-appearance-v1';
const SOUND_SETTINGS_KEY = 'chess-coach-sound-settings-v1';

export interface ExportedSettings {
  coach?: Record<string, unknown>;
  appearance?: Record<string, unknown>;
  sound?: Record<string, unknown>;
  watchDrawRules?: Record<string, unknown>;
  watchCommentary?: Record<string, unknown>;
  puzzles?: Record<string, unknown>;
  /** Strictly excludes apiKey — never export API keys. */
  gemini?: {
    enabled?: boolean;
    model?: string;
  };
}

export interface ChessCoachBackup {
  schemaVersion: number;
  exportedAt: string;
  games: SavedGame[];
  settings: ExportedSettings;
  solvedPractice: SolvedPracticeMap;
  /** Included in schema v4+; never includes bundled puzzle data files. */
  puzzleProgress?: PuzzleProgress;
  /** Included in schema v5+; saved custom board-editor positions (max 100). */
  savedPositions?: SavedPosition[];
}

export type BackupValidationResult =
  | { ok: true; data: ChessCoachBackup }
  | { ok: false; error: string };

export interface ImportSummary {
  importedGames: number;
  skippedDuplicates: number;
  totalGames: number;
  trimmedOldest: number;
  quotaError: string | null;
}

function readJsonObject(key: string): Record<string, unknown> | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function writeJsonSafe(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

/**
 * Build a complete backup payload for download.
 * Never exports the Gemini API key or the stats/explanation caches.
 */
export function buildBackupPayload(
  now: Date = new Date(),
  historyStorageKey: string = HISTORY_STORAGE_KEY,
  practiceStorageKey: string = PRACTICE_SOLVED_STORAGE_KEY,
): ChessCoachBackup {
  const games = loadSavedGames(historyStorageKey);
  const solvedPractice = loadSolvedPracticeMap(practiceStorageKey);

  const coach = readJsonObject(COACH_SETTINGS_KEY);
  const appearance = readJsonObject(APPEARANCE_STORAGE_KEY);
  const sound = readJsonObject(SOUND_SETTINGS_KEY);
  const watchDrawRules = readJsonObject(WATCH_DRAW_RULES_STORAGE_KEY);
  const watchCommentary = readJsonObject(WATCH_COMMENTARY_SETTINGS_KEY);
  const puzzles = readJsonObject(PUZZLE_SETTINGS_STORAGE_KEY);
  const puzzleProgress = loadPuzzleProgress();
  const savedPositions = loadSavedPositions();

  // Strip apiKey explicitly from Gemini config — never export secrets
  const rawGemini = readJsonObject(GEMINI_CONFIG_STORAGE_KEY);
  let gemini: ExportedSettings['gemini'];
  if (rawGemini) {
    const safeGemini: NonNullable<ExportedSettings['gemini']> = {};
    if (typeof rawGemini.enabled === 'boolean') {
      safeGemini.enabled = rawGemini.enabled;
    }
    if (typeof rawGemini.model === 'string' && rawGemini.model.trim()) {
      safeGemini.model = rawGemini.model.trim();
    }
    if (Object.keys(safeGemini).length > 0) {
      gemini = safeGemini;
    }
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    games,
    settings: {
      ...(coach ? { coach } : {}),
      ...(appearance ? { appearance } : {}),
      ...(sound ? { sound } : {}),
      ...(watchDrawRules ? { watchDrawRules } : {}),
      ...(watchCommentary ? { watchCommentary } : {}),
      ...(puzzles ? { puzzles } : {}),
      ...(gemini ? { gemini } : {}),
    },
    solvedPractice,
    puzzleProgress,
    savedPositions,
  };
}

export function buildBackupFilename(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `chess-coach-backup-${yyyy}-${mm}-${dd}.json`;
}

export function buildHistoryPgnFilename(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `chess-coach-history-${yyyy}-${mm}-${dd}.pgn`;
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAllDataToFile(): ChessCoachBackup {
  const now = new Date();
  const payload = buildBackupPayload(now);
  const json = JSON.stringify(payload, null, 2);
  triggerFileDownload(json, buildBackupFilename(now), 'application/json');
  return payload;
}

export function exportGamesAsPgnFile(games: SavedGame[]): void {
  const combined = games.map((g) => formatGamePgn(g)).join('\n');
  triggerFileDownload(
    combined,
    buildHistoryPgnFilename(),
    'application/x-chess-pgn',
  );
}

export function downloadSingleGamePgn(game: SavedGame): void {
  const pgnText = formatGamePgn(game);
  const slug = (game.title || game.opening || 'game')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  const datePart = game.dateIso.slice(0, 10);
  triggerFileDownload(
    pgnText,
    `chess-coach-${datePart}-${slug || 'game'}.pgn`,
    'application/x-chess-pgn',
  );
}

/**
 * Strictly validate an imported backup file before merging or replacing.
 */
export function validateBackupText(
  rawText: string,
  byteSize: number = rawText.length,
): BackupValidationResult {
  if (byteSize > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: 'File is too large. Maximum backup size is 20 MB.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'Invalid JSON file. Choose a calibrachess backup file.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Backup file has an invalid format (expected a JSON object).',
    };
  }

  const obj = parsed as Record<string, unknown>;
  const version = obj.schemaVersion ?? obj.version;
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return {
      ok: false,
      error: 'Missing or invalid schemaVersion in backup file.',
    };
  }

  if (version < 1 || version > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported backup schema version (${version}). This app supports versions 1 to ${BACKUP_SCHEMA_VERSION}.`,
    };
  }

  if (!Array.isArray(obj.games)) {
    return {
      ok: false,
      error: 'Backup file is missing a valid "games" list.',
    };
  }

  // Validate individual game items have basic required fields
  for (let i = 0; i < obj.games.length; i += 1) {
    const item = obj.games[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        ok: false,
        error: `Game entry #${i + 1} is malformed.`,
      };
    }
    const g = item as Record<string, unknown>;
    if (typeof g.id !== 'string' || !g.id.trim()) {
      return {
        ok: false,
        error: `Game entry #${i + 1} is missing a valid id.`,
      };
    }
    if (typeof g.pgn !== 'string') {
      return {
        ok: false,
        error: `Game entry #${i + 1} is missing valid PGN data.`,
      };
    }
  }

  const migrated = migrateHistoryPayload({
    version: HISTORY_SCHEMA_VERSION,
    games: obj.games,
  });

  // Sanitize settings (never import any apiKey field even if hand-edited)
  const rawSettings =
    obj.settings &&
    typeof obj.settings === 'object' &&
    !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : {};

  const safeSettings: ExportedSettings = {};
  if (
    rawSettings.coach &&
    typeof rawSettings.coach === 'object' &&
    !Array.isArray(rawSettings.coach)
  ) {
    safeSettings.coach = rawSettings.coach as Record<string, unknown>;
  }
  if (
    rawSettings.appearance &&
    typeof rawSettings.appearance === 'object' &&
    !Array.isArray(rawSettings.appearance)
  ) {
    safeSettings.appearance = rawSettings.appearance as Record<string, unknown>;
  }
  if (
    rawSettings.sound &&
    typeof rawSettings.sound === 'object' &&
    !Array.isArray(rawSettings.sound)
  ) {
    safeSettings.sound = rawSettings.sound as Record<string, unknown>;
  }
  if (
    rawSettings.watchDrawRules &&
    typeof rawSettings.watchDrawRules === 'object' &&
    !Array.isArray(rawSettings.watchDrawRules)
  ) {
    safeSettings.watchDrawRules = rawSettings.watchDrawRules as Record<
      string,
      unknown
    >;
  }
  if (
    rawSettings.watchCommentary &&
    typeof rawSettings.watchCommentary === 'object' &&
    !Array.isArray(rawSettings.watchCommentary)
  ) {
    safeSettings.watchCommentary = rawSettings.watchCommentary as Record<
      string,
      unknown
    >;
  }
  if (
    rawSettings.puzzles &&
    typeof rawSettings.puzzles === 'object' &&
    !Array.isArray(rawSettings.puzzles)
  ) {
    safeSettings.puzzles = rawSettings.puzzles as Record<string, unknown>;
  }
  if (
    rawSettings.gemini &&
    typeof rawSettings.gemini === 'object' &&
    !Array.isArray(rawSettings.gemini)
  ) {
    const rg = rawSettings.gemini as Record<string, unknown>;
    safeSettings.gemini = {
      ...(typeof rg.enabled === 'boolean' ? { enabled: rg.enabled } : {}),
      ...(typeof rg.model === 'string' && rg.model.trim()
        ? { model: rg.model.trim() }
        : {}),
    };
  }

  // Validate solved practice positions
  const solvedPractice: SolvedPracticeMap = {};
  if (
    obj.solvedPractice &&
    typeof obj.solvedPractice === 'object' &&
    !Array.isArray(obj.solvedPractice)
  ) {
    for (const [k, v] of Object.entries(
      obj.solvedPractice as Record<string, unknown>,
    )) {
      if (
        v &&
        typeof v === 'object' &&
        typeof (v as { solvedAt?: unknown }).solvedAt === 'string' &&
        typeof (v as { foundMoveSan?: unknown }).foundMoveSan === 'string'
      ) {
        solvedPractice[k] = {
          solvedAt: (v as { solvedAt: string }).solvedAt,
          foundMoveSan: (v as { foundMoveSan: string }).foundMoveSan,
        };
      }
    }
  }

  const puzzleProgress =
    obj.puzzleProgress &&
    typeof obj.puzzleProgress === 'object' &&
    !Array.isArray(obj.puzzleProgress)
      ? migratePuzzleProgress(obj.puzzleProgress)
      : undefined;

  const savedPositions = Array.isArray(obj.savedPositions)
    ? migrateMyPositions(obj.savedPositions)
    : undefined;

  return {
    ok: true,
    data: {
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt:
        typeof obj.exportedAt === 'string'
          ? obj.exportedAt
          : new Date().toISOString(),
      games: migrated.games,
      settings: safeSettings,
      solvedPractice,
      ...(puzzleProgress ? { puzzleProgress } : {}),
      ...(savedPositions ? { savedPositions } : {}),
    },
  };
}

export function applyBackupImport(
  backup: ChessCoachBackup,
  mode: 'merge' | 'replace',
  historyStorageKey: string = HISTORY_STORAGE_KEY,
  practiceStorageKey: string = PRACTICE_SOLVED_STORAGE_KEY,
): ImportSummary {
  const existingGames = loadSavedGames(historyStorageKey);
  let nextGames: SavedGame[];
  let importedGames = 0;
  let skippedDuplicates = 0;

  if (mode === 'replace') {
    nextGames = [...backup.games];
    importedGames = backup.games.length;
  } else {
    const existingIds = new Set(existingGames.map((g) => g.id));
    const additions: SavedGame[] = [];
    for (const g of backup.games) {
      if (existingIds.has(g.id)) {
        skippedDuplicates += 1;
      } else {
        existingIds.add(g.id);
        additions.push(g);
        importedGames += 1;
      }
    }
    nextGames = [...additions, ...existingGames];
  }

  const saveResult = persistSavedGames(nextGames, historyStorageKey);

  // Merge or replace solved practice positions
  if (mode === 'replace') {
    saveSolvedPracticeMap(backup.solvedPractice, practiceStorageKey);
  } else {
    const existingSolved = loadSolvedPracticeMap(practiceStorageKey);
    saveSolvedPracticeMap(
      { ...existingSolved, ...backup.solvedPractice },
      practiceStorageKey,
    );
  }

  // Apply puzzle progress (merge or replace) without touching game history
  if (backup.puzzleProgress) {
    if (mode === 'replace') {
      savePuzzleProgress(backup.puzzleProgress, PUZZLE_PROGRESS_STORAGE_KEY);
    } else {
      const existingPuzzle = loadPuzzleProgress(PUZZLE_PROGRESS_STORAGE_KEY);
      const mergedSolved = {
        ...existingPuzzle.solved,
        ...backup.puzzleProgress.solved,
      };
      const existingHistoryKeys = new Set(
        existingPuzzle.history.map((h) => `${h.puzzleId}|${h.dateIso}`),
      );
      const addedHistory = backup.puzzleProgress.history.filter(
        (h) => !existingHistoryKeys.has(`${h.puzzleId}|${h.dateIso}`),
      );
      savePuzzleProgress(
        {
          ...existingPuzzle,
          rating:
            existingPuzzle.ratedCount >= backup.puzzleProgress.ratedCount
              ? existingPuzzle.rating
              : backup.puzzleProgress.rating,
          ratedCount: Math.max(
            existingPuzzle.ratedCount,
            backup.puzzleProgress.ratedCount,
          ),
          totalPuzzlesSeen: Math.max(
            existingPuzzle.totalPuzzlesSeen,
            backup.puzzleProgress.totalPuzzlesSeen,
          ),
          bestStreak: Math.max(
            existingPuzzle.bestStreak,
            backup.puzzleProgress.bestStreak,
          ),
          bestRush: {
            3: Math.max(
              existingPuzzle.bestRush[3],
              backup.puzzleProgress.bestRush[3],
            ),
            5: Math.max(
              existingPuzzle.bestRush[5],
              backup.puzzleProgress.bestRush[5],
            ),
          },
          solved: mergedSolved,
          dailyDone: {
            ...existingPuzzle.dailyDone,
            ...backup.puzzleProgress.dailyDone,
          },
          history: [...existingPuzzle.history, ...addedHistory].slice(-2000),
        },
        PUZZLE_PROGRESS_STORAGE_KEY,
      );
    }
  }

  // Apply saved board-editor positions ("My positions")
  if (backup.savedPositions) {
    if (mode === 'replace') {
      saveSavedPositions(backup.savedPositions, MY_POSITIONS_STORAGE_KEY);
    } else {
      const existingPos = loadSavedPositions(MY_POSITIONS_STORAGE_KEY);
      const { merged } = mergeSavedPositions(
        existingPos,
        backup.savedPositions,
      );
      saveSavedPositions(merged, MY_POSITIONS_STORAGE_KEY);
    }
  }

  // Apply settings on replace (preserving local Gemini API key)
  if (mode === 'replace') {
    if (backup.settings.puzzles) {
      writeJsonSafe(PUZZLE_SETTINGS_STORAGE_KEY, backup.settings.puzzles);
    }
    if (backup.settings.coach) {
      writeJsonSafe(COACH_SETTINGS_KEY, backup.settings.coach);
    }
    if (backup.settings.appearance) {
      writeJsonSafe(APPEARANCE_STORAGE_KEY, backup.settings.appearance);
    }
    if (backup.settings.sound) {
      writeJsonSafe(SOUND_SETTINGS_KEY, backup.settings.sound);
    }
    if (backup.settings.watchDrawRules) {
      writeJsonSafe(
        WATCH_DRAW_RULES_STORAGE_KEY,
        backup.settings.watchDrawRules,
      );
    }
    if (backup.settings.watchCommentary) {
      writeJsonSafe(
        WATCH_COMMENTARY_SETTINGS_KEY,
        backup.settings.watchCommentary,
      );
    }
    if (backup.settings.gemini) {
      const currentGemini = readJsonObject(GEMINI_CONFIG_STORAGE_KEY) ?? {};
      writeJsonSafe(GEMINI_CONFIG_STORAGE_KEY, {
        ...currentGemini,
        ...(backup.settings.gemini.enabled !== undefined
          ? { enabled: backup.settings.gemini.enabled }
          : {}),
        ...(backup.settings.gemini.model
          ? { model: backup.settings.gemini.model }
          : {}),
      });
    }
  }

  // Clear cached training plan so stats recompute cleanly
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(TRAINING_PLAN_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }

  return {
    importedGames,
    skippedDuplicates,
    totalGames: Math.min(nextGames.length, MAX_SAVED_GAMES),
    trimmedOldest: saveResult.trimmedCount,
    quotaError: saveResult.errorMessage,
  };
}

export function resetAllUserSettings(): void {
  if (typeof window === 'undefined') return;
  const keys = [
    COACH_SETTINGS_KEY,
    APPEARANCE_STORAGE_KEY,
    SOUND_SETTINGS_KEY,
    GEMINI_CONFIG_STORAGE_KEY,
    TRAINING_PLAN_STORAGE_KEY,
    PLAY_VOICE_STORAGE_KEY,
    WATCH_VOICE_STORAGE_KEY,
    REVIEW_VOICE_STORAGE_KEY,
    PUZZLE_VOICE_STORAGE_KEY,
    PUZZLE_SETTINGS_STORAGE_KEY,
  ];
  for (const key of keys) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}
