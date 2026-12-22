import { Chess, type Color } from 'chess.js';
import { readStoredRecords, type MoveClass, type MoveRecord } from '../analysis/types';
import { formatApproxRating } from '../engine/strength';
import { savedBotRating } from '../game/opponentRating';
import type { GameOutcome } from '../game/types';
import type {
  ImportSideChoice,
  ImportSource,
  ImportTimeClass,
} from '../import/pgnParser';
import type { WatchDrawReason } from '../watch/drawRules';
import type { WatchMatchConfig } from '../watch/openings';
import type { WatchMatchReport } from '../watch/report';
import { detectOpeningName } from './openings';
import { clearSaveFailure, reportSaveFailure } from './saveFailure';

export const HISTORY_STORAGE_KEY = 'chess-coach-history-v1';
export const HISTORY_SCHEMA_VERSION = 5;
export const MAX_SAVED_GAMES = 200;
export const APPROX_LOCALSTORAGE_QUOTA_BYTES = 5 * 1024 * 1024; // ~5 MB standard browser quota
export const STORAGE_WARNING_RATIO = 0.8;

export type SavedGameResult = 'win' | 'loss' | 'draw';
export type SavedGameMode =
  | 'coach'
  | 'review'
  | 'watch'
  | 'imported'
  | 'custom-bot'
  | 'custom-both';

export interface SavedImportMetadata {
  source: ImportSource;
  url: string | null;
  sideChoice: ImportSideChoice;
  whiteName: string;
  blackName: string;
  whiteRating: number | null;
  blackRating: number | null;
  myName: string | null;
  myRating: number | null;
  opponentName: string | null;
  opponentRating: number | null;
  timeClass: ImportTimeClass;
  timeControl: string | null;
  resultReason: string;
  initialFen: string;
  clockSecondsByPly?: Record<number, number>;
  fingerprint?: string;
  analyzedDepth?: number;
}

export interface SavedWatchMetadata {
  whiteName?: string;
  blackName?: string;
  whiteRating: number;
  blackRating: number;
  whiteBotName: string;
  blackBotName: string;
  winner: Color | null;
  initialFen: string;
  config?: WatchMatchConfig;
  report?: WatchMatchReport;
}

export interface SavedGame {
  id: string;
  dateIso: string;
  title: string;
  pgn: string;
  finalFen: string;
  /** Custom starting FEN when the game began from the Board Editor / Sandbox. */
  startFen?: string | null;
  /** Approximate bot rating when launched from Editor "Play against a bot". */
  customBotRating?: number | null;
  playerColor: Color;
  skillLevel: number;
  mode: SavedGameMode;
  result: SavedGameResult;
  outcome: GameOutcome;
  resultMessage: string;
  moveCount: number;
  opening: string;
  accuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  takeBacks: number;
  moveRecords: MoveRecord[];
  drawReason?: WatchDrawReason | null;
  drawReasonLabel?: string | null;
  watchMeta?: SavedWatchMetadata;
  importMeta?: SavedImportMetadata;
}

export interface HistoryStorageSchema {
  version: number;
  games: SavedGame[];
}

export interface SaveHistoryResult {
  saved: boolean;
  trimmedCount: number;
  quotaExceeded: boolean;
  errorMessage: string | null;
}

export interface StorageUsageInfo {
  usedBytes: number;
  quotaBytes: number;
  ratio: number;
  nearQuota: boolean;
}

function normalizeColor(val: unknown): Color {
  return val === 'b' ? 'b' : 'w';
}

function normalizeResult(val: unknown): SavedGameResult {
  if (val === 'win' || val === 'loss' || val === 'draw') return val;
  if (val === '1-0') return 'win';
  if (val === '0-1') return 'loss';
  return 'draw';
}

function normalizeMode(val: unknown): SavedGameMode {
  if (val === 'watch') return 'watch';
  if (val === 'imported') return 'imported';
  if (val === 'custom-bot') return 'custom-bot';
  if (val === 'custom-both') return 'custom-both';
  return val === 'review' ? 'review' : 'coach';
}

function sanitizeImportMeta(raw: unknown): SavedImportMetadata | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const validSources: ImportSource[] = ['chess.com', 'lichess', 'file', 'pasted'];
  const source: ImportSource =
    typeof obj.source === 'string' && validSources.includes(obj.source as ImportSource)
      ? (obj.source as ImportSource)
      : 'pasted';
  const sideChoice: ImportSideChoice =
    obj.sideChoice === 'w' || obj.sideChoice === 'b' || obj.sideChoice === 'neither'
      ? obj.sideChoice
      : 'w';
  const validTc: ImportTimeClass[] = ['bullet', 'blitz', 'rapid', 'daily', 'unknown'];
  const timeClass: ImportTimeClass =
    typeof obj.timeClass === 'string' && validTc.includes(obj.timeClass as ImportTimeClass)
      ? (obj.timeClass as ImportTimeClass)
      : 'unknown';

  const optNum = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  const optStr = (v: unknown, max = 80): string | null =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

  let clockSecondsByPly: Record<number, number> | undefined;
  if (
    obj.clockSecondsByPly &&
    typeof obj.clockSecondsByPly === 'object' &&
    !Array.isArray(obj.clockSecondsByPly)
  ) {
    const cleanClocks: Record<number, number> = {};
    for (const [k, v] of Object.entries(
      obj.clockSecondsByPly as Record<string, unknown>,
    )) {
      const ply = Number.parseInt(k, 10);
      if (!Number.isNaN(ply) && ply > 0 && typeof v === 'number' && v >= 0) {
        cleanClocks[ply] = v;
      }
    }
    if (Object.keys(cleanClocks).length > 0) {
      clockSecondsByPly = cleanClocks;
    }
  }

  return {
    source,
    url: optStr(obj.url, 300),
    sideChoice,
    whiteName: optStr(obj.whiteName, 40) ?? 'White',
    blackName: optStr(obj.blackName, 40) ?? 'Black',
    whiteRating: optNum(obj.whiteRating),
    blackRating: optNum(obj.blackRating),
    myName: optStr(obj.myName, 40),
    myRating: optNum(obj.myRating),
    opponentName: optStr(obj.opponentName, 40),
    opponentRating: optNum(obj.opponentRating),
    timeClass,
    timeControl: optStr(obj.timeControl, 32),
    resultReason: optStr(obj.resultReason, 60) ?? 'Finished',
    initialFen:
      optStr(obj.initialFen, 120) ??
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    ...(clockSecondsByPly ? { clockSecondsByPly } : {}),
    ...(optStr(obj.fingerprint, 500)
      ? { fingerprint: optStr(obj.fingerprint, 500)! }
      : {}),
    ...(typeof obj.analyzedDepth === 'number' && Number.isFinite(obj.analyzedDepth)
      ? { analyzedDepth: Math.round(obj.analyzedDepth) }
      : {}),
  };
}

function normalizeDrawReason(val: unknown): WatchDrawReason | null {
  const valid: WatchDrawReason[] = [
    'stalemate',
    'threefold',
    'fifty-move',
    'insufficient-material',
    'agreement',
    'move-limit',
  ];
  return typeof val === 'string' && valid.includes(val as WatchDrawReason)
    ? (val as WatchDrawReason)
    : null;
}

function sanitizeWatchMeta(raw: unknown): SavedWatchMetadata | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.whiteRating !== 'number' ||
    typeof obj.blackRating !== 'number'
  ) {
    return undefined;
  }
  return {
    ...(typeof obj.whiteName === 'string' && obj.whiteName.trim()
      ? { whiteName: obj.whiteName.trim() }
      : {}),
    ...(typeof obj.blackName === 'string' && obj.blackName.trim()
      ? { blackName: obj.blackName.trim() }
      : {}),
    whiteRating: Math.round(obj.whiteRating),
    blackRating: Math.round(obj.blackRating),
    whiteBotName:
      typeof obj.whiteBotName === 'string' && obj.whiteBotName.trim()
        ? obj.whiteBotName.trim()
        : `Stockfish ~${Math.round(obj.whiteRating)}`,
    blackBotName:
      typeof obj.blackBotName === 'string' && obj.blackBotName.trim()
        ? obj.blackBotName.trim()
        : `Stockfish ~${Math.round(obj.blackRating)}`,
    winner: obj.winner === 'w' || obj.winner === 'b' ? obj.winner : null,
    initialFen:
      typeof obj.initialFen === 'string' && obj.initialFen.trim()
        ? obj.initialFen.trim()
        : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    config:
      obj.config && typeof obj.config === 'object'
        ? (obj.config as WatchMatchConfig)
        : undefined,
    report:
      obj.report && typeof obj.report === 'object'
        ? (obj.report as WatchMatchReport)
        : undefined,
  };
}

function normalizeOutcome(val: unknown): GameOutcome {
  const valid: GameOutcome[] = [
    'playing',
    'checkmate',
    'stalemate',
    'draw_insufficient',
    'draw_threefold',
    'draw_fifty_move',
    'draw',
    'resigned',
  ];
  return typeof val === 'string' && valid.includes(val as GameOutcome)
    ? (val as GameOutcome)
    : 'checkmate';
}

function extractSansFromPgn(pgn: string): string[] {
  if (!pgn.trim()) return [];
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    return chess.history();
  } catch {
    return [];
  }
}

/** Inaccuracies, mistakes and blunders of whoever the saved game is about. */
function countSlips(
  game: Pick<SavedGame, 'mode' | 'playerColor' | 'importMeta'>,
  records: MoveRecord[],
): Pick<SavedGame, 'blunders' | 'mistakes' | 'inaccuracies'> {
  const bothSides =
    game.mode === 'watch' ||
    (game.mode === 'imported' && game.importMeta?.sideChoice === 'neither');
  const count = (moveClass: MoveClass) =>
    records.filter(
      (record) => record.class === moveClass && (bothSides || record.color === game.playerColor),
    ).length;
  return {
    blunders: count('blunder'),
    mistakes: count('mistake'),
    inaccuracies: count('inaccuracy'),
  };
}

/**
 * Safely migrate legacy v1 saved games (or older raw arrays) to schema version 2.
 */
export function migrateHistoryPayload(raw: unknown): HistoryStorageSchema {
  if (!raw || typeof raw !== 'object') {
    return { version: HISTORY_SCHEMA_VERSION, games: [] };
  }

  let rawGames: unknown[] = [];
  if (Array.isArray(raw)) {
    rawGames = raw;
  } else {
    const obj = raw as { version?: unknown; games?: unknown };
    if (Array.isArray(obj.games)) {
      rawGames = obj.games;
    }
  }

  const migrated: SavedGame[] = [];
  const seenIds = new Set<string>();

  for (let idx = 0; idx < rawGames.length; idx += 1) {
    const item = rawGames[idx];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `migrated-${idx}-${Date.now()}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const pgn = typeof rec.pgn === 'string' ? rec.pgn : '';
    // Replaying a PGN is slow, and saves made by this app already have what
    // it is read for, so it only happens for old or hand-edited entries.
    let sans: string[] | null = null;
    const readSans = () => (sans ??= extractSansFromPgn(pgn));
    const moveRecords = readStoredRecords(rec.moveRecords ?? rec.records);

    const moveCount =
      typeof rec.moveCount === 'number' && rec.moveCount >= 0
        ? Math.round(rec.moveCount)
        : Math.ceil(readSans().length / 2);

    const opening =
      typeof rec.opening === 'string' && rec.opening.trim()
        ? rec.opening.trim()
        : detectOpeningName(readSans());

    const playerColor = normalizeColor(rec.playerColor ?? rec.color);
    const result = normalizeResult(rec.result);

    const accuracy =
      typeof rec.accuracy === 'number' && Number.isFinite(rec.accuracy)
        ? Math.max(0, Math.min(100, rec.accuracy))
        : null;

    const dateIso =
      typeof rec.dateIso === 'string' && !Number.isNaN(Date.parse(rec.dateIso))
        ? rec.dateIso
        : typeof rec.date === 'string' && !Number.isNaN(Date.parse(rec.date))
          ? rec.date
          : new Date().toISOString();

    const finalFen =
      typeof rec.finalFen === 'string' && rec.finalFen.trim()
        ? rec.finalFen.trim()
        : '';

    const skillLevel =
      typeof rec.skillLevel === 'number' && Number.isFinite(rec.skillLevel)
        ? Math.max(0, Math.min(20, Math.round(rec.skillLevel)))
        : 10;

    const resultMessage =
      typeof rec.resultMessage === 'string' && rec.resultMessage.trim()
        ? rec.resultMessage.trim()
        : result === 'win'
          ? 'You won'
          : result === 'loss'
            ? 'Stockfish won'
            : 'Draw';

    const drawReason = normalizeDrawReason(rec.drawReason);
    const drawReasonLabel =
      typeof rec.drawReasonLabel === 'string' && rec.drawReasonLabel.trim()
        ? rec.drawReasonLabel.trim()
        : null;
    const watchMeta = sanitizeWatchMeta(rec.watchMeta);
    const importMeta = sanitizeImportMeta(rec.importMeta);
    const startFen =
      typeof rec.startFen === 'string' && rec.startFen.trim()
        ? rec.startFen.trim()
        : null;
    const customBotRating =
      typeof rec.customBotRating === 'number' &&
      Number.isFinite(rec.customBotRating)
        ? Math.round(rec.customBotRating)
        : null;

    const mode = normalizeMode(rec.mode);
    const storedCount = (value: unknown) =>
      typeof value === 'number' && value >= 0 ? Math.round(value) : 0;
    // The ratings may just have been brought up to date, so count them again.
    const slips =
      moveRecords.length > 0
        ? countSlips({ mode, playerColor, importMeta }, moveRecords)
        : {
            blunders: storedCount(rec.blunders),
            mistakes: storedCount(rec.mistakes),
            inaccuracies: storedCount(rec.inaccuracies),
          };

    migrated.push({
      id,
      dateIso,
      title: typeof rec.title === 'string' ? rec.title.trim() : '',
      pgn,
      finalFen,
      ...(startFen ? { startFen } : {}),
      ...(customBotRating !== null ? { customBotRating } : {}),
      playerColor,
      skillLevel,
      mode,
      result,
      outcome: normalizeOutcome(rec.outcome),
      resultMessage,
      moveCount,
      opening,
      accuracy,
      ...slips,
      takeBacks:
        typeof rec.takeBacks === 'number' && rec.takeBacks >= 0
          ? Math.round(rec.takeBacks)
          : 0,
      moveRecords,
      ...(drawReason ? { drawReason } : {}),
      ...(drawReasonLabel ? { drawReasonLabel } : {}),
      ...(watchMeta ? { watchMeta } : {}),
      ...(importMeta ? { importMeta } : {}),
    });
  }

  // Sort newest first and cap at MAX_SAVED_GAMES
  migrated.sort((a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso));

  return {
    version: HISTORY_SCHEMA_VERSION,
    games: migrated.slice(0, MAX_SAVED_GAMES),
  };
}

/**
 * The last history read or written, kept so that the many places that ask for
 * it don't each parse several megabytes. Matching on the stored text itself
 * means another tab's change is always noticed.
 */
let lastHistory: { storageKey: string; raw: string; games: SavedGame[] } | null = null;

/** The stored history, or undefined when it is damaged beyond reading. */
function parseHistory(raw: string): unknown {
  try {
    const parsed = JSON.parse(raw) as { games?: unknown } | unknown[] | null;
    const games = Array.isArray(parsed) ? parsed : parsed?.games;
    return Array.isArray(games) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps a history that can't be read under its own key. The next save would
 * otherwise write a fresh one over it and the games would be gone for good.
 */
function setAsideDamaged(storageKey: string, raw: string): void {
  try {
    window.localStorage.removeItem(storageKey);
    window.localStorage.setItem(`${storageKey}-damaged`, raw);
  } catch {
    // No room for it under the longer name: put it back.
    window.localStorage.setItem(storageKey, raw);
    return;
  }
  reportSaveFailure(
    'Your saved games could not be read, so History starts empty. The damaged file was kept, and new games are saved as usual.',
  );
}

export function loadSavedGames(
  storageKey: string = HISTORY_STORAGE_KEY,
): SavedGame[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    if (lastHistory?.storageKey === storageKey && lastHistory.raw === raw) {
      return lastHistory.games;
    }
    const parsed = parseHistory(raw);
    if (parsed === undefined) {
      setAsideDamaged(storageKey, raw);
      return [];
    }
    const rawVersion =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as { version?: unknown }).version
        : null;
    const migrated = migrateHistoryPayload(parsed);

    let storedRaw = raw;
    // Persist upgraded schema silently if it was migrated from v1
    if (rawVersion !== HISTORY_SCHEMA_VERSION && migrated.games.length > 0) {
      try {
        const upgraded = JSON.stringify(migrated);
        window.localStorage.setItem(storageKey, upgraded);
        storedRaw = upgraded;
      } catch {
        // Ignore quota error on passive migration write
      }
    }
    lastHistory = { storageKey, raw: storedRaw, games: migrated.games };

    return migrated.games;
  } catch {
    return [];
  }
}

export function persistSavedGames(
  games: SavedGame[],
  storageKey: string = HISTORY_STORAGE_KEY,
): SaveHistoryResult {
  const sorted = [...games].sort(
    (a, b) => Date.parse(b.dateIso) - Date.parse(a.dateIso),
  );
  const trimmedCount = Math.max(0, sorted.length - MAX_SAVED_GAMES);
  const capped = sorted.slice(0, MAX_SAVED_GAMES);

  if (typeof window === 'undefined') {
    return { saved: true, trimmedCount, quotaExceeded: false, errorMessage: null };
  }

  const payload: HistoryStorageSchema = {
    version: HISTORY_SCHEMA_VERSION,
    games: capped,
  };

  try {
    const raw = JSON.stringify(payload);
    window.localStorage.setItem(storageKey, raw);
    lastHistory = { storageKey, raw, games: capped };
    clearSaveFailure();
    return { saved: true, trimmedCount, quotaExceeded: false, errorMessage: null };
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22);
    const errorMessage = isQuota
      ? 'Not saved: browser storage is full. Export your data in Settings, then delete older games in History.'
      : 'Not saved: your browser is blocking storage for this site, so games are lost when you leave.';
    reportSaveFailure(errorMessage);
    return { saved: false, trimmedCount, quotaExceeded: isQuota, errorMessage };
  }
}

export function upsertSavedGame(
  game: SavedGame,
  storageKey: string = HISTORY_STORAGE_KEY,
): { games: SavedGame[]; result: SaveHistoryResult } {
  const existing = loadSavedGames(storageKey);
  const filtered = existing.filter((g) => g.id !== game.id);
  const next = [game, ...filtered];
  const result = persistSavedGames(next, storageKey);
  const finalGames = result.saved ? next.slice(0, MAX_SAVED_GAMES) : existing;
  return { games: finalGames, result };
}

export function renameSavedGame(
  id: string,
  title: string,
  storageKey: string = HISTORY_STORAGE_KEY,
): { games: SavedGame[]; result: SaveHistoryResult } {
  const existing = loadSavedGames(storageKey);
  const next = existing.map((g) =>
    g.id === id ? { ...g, title: title.trim() } : g,
  );
  const result = persistSavedGames(next, storageKey);
  return { games: next, result };
}

export function updateSavedGameAnalysis(
  id: string,
  moveRecords: MoveRecord[],
  accuracy: number | null,
  storageKey: string = HISTORY_STORAGE_KEY,
  analyzedDepth?: number,
): { games: SavedGame[]; result: SaveHistoryResult } {
  const existing = loadSavedGames(storageKey);
  const next = existing.map((g) => {
    if (g.id !== id) return g;
    return {
      ...g,
      moveRecords,
      accuracy,
      ...countSlips(g, moveRecords),
      ...(g.importMeta && typeof analyzedDepth === 'number'
        ? { importMeta: { ...g.importMeta, analyzedDepth } }
        : {}),
    };
  });
  const result = persistSavedGames(next, storageKey);
  return { games: next, result };
}

export function deleteSavedGame(
  id: string,
  storageKey: string = HISTORY_STORAGE_KEY,
): { games: SavedGame[]; result: SaveHistoryResult } {
  const existing = loadSavedGames(storageKey);
  const next = existing.filter((g) => g.id !== id);
  const result = persistSavedGames(next, storageKey);
  return { games: next, result };
}

export function clearAllSavedGames(
  storageKey: string = HISTORY_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    const empty: HistoryStorageSchema = {
      version: HISTORY_SCHEMA_VERSION,
      games: [],
    };
    window.localStorage.setItem(storageKey, JSON.stringify(empty));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Estimate total localStorage byte usage across all keys (UTF-16 = 2 bytes/char).
 */
export function estimateLocalStorageUsage(): StorageUsageInfo {
  if (typeof window === 'undefined') {
    return {
      usedBytes: 0,
      quotaBytes: APPROX_LOCALSTORAGE_QUOTA_BYTES,
      ratio: 0,
      nearQuota: false,
    };
  }

  let usedBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const val = window.localStorage.getItem(key) ?? '';
      usedBytes += (key.length + val.length) * 2;
    }
  } catch {
    usedBytes = 0;
  }

  const ratio = Math.min(1, usedBytes / APPROX_LOCALSTORAGE_QUOTA_BYTES);
  return {
    usedBytes,
    quotaBytes: APPROX_LOCALSTORAGE_QUOTA_BYTES,
    ratio,
    nearQuota: ratio >= STORAGE_WARNING_RATIO,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatGamePgn(game: SavedGame): string {
  const datePart = game.dateIso.slice(0, 10).replace(/-/g, '.');
  const isWatch = game.mode === 'watch';
  const isCustomBoth = game.mode === 'custom-both';
  const whiteName = isWatch
    ? (game.watchMeta?.whiteBotName ?? 'Stockfish')
    : isCustomBoth
      ? 'White (Self)'
      : game.playerColor === 'w'
        ? 'You'
        : `Stockfish ${formatApproxRating(savedBotRating(game))}`;
  const blackName = isWatch
    ? (game.watchMeta?.blackBotName ?? 'Stockfish')
    : isCustomBoth
      ? 'Black (Self)'
      : game.playerColor === 'b'
        ? 'You'
        : `Stockfish ${formatApproxRating(savedBotRating(game))}`;

  let pgnResult = '1/2-1/2';
  if (isWatch) {
    if (game.watchMeta?.winner === 'w') pgnResult = '1-0';
    else if (game.watchMeta?.winner === 'b') pgnResult = '0-1';
    else pgnResult = '1/2-1/2';
  } else if (game.result === 'win') {
    pgnResult = game.playerColor === 'w' ? '1-0' : '0-1';
  } else if (game.result === 'loss') {
    pgnResult = game.playerColor === 'w' ? '0-1' : '1-0';
  }

  // Strip any existing PGN header block from stored pgn so headers stay clean
  const movetext = game.pgn
    .replace(/^(?:\[[^\]]*\]\s*\r?\n)+/m, '')
    .trim();

  const headers = [
    `[Event "${game.title || (isWatch ? 'calibrachess Watch Match' : isCustomBoth ? 'Custom Position (Both Sides)' : game.mode === 'custom-bot' ? 'Custom Position vs Bot' : 'calibrachess Game')}"]`,
    `[Site "calibrachess"]`,
    `[Date "${datePart}"]`,
    `[White "${whiteName}"]`,
    `[Black "${blackName}"]`,
    `[Result "${pgnResult}"]`,
    `[Opening "${game.opening}"]`,
    ...(game.startFen
      ? ['[SetUp "1"]', `[FEN "${game.startFen}"]`]
      : []),
  ];

  const drawComment =
    pgnResult === '1/2-1/2' &&
    game.drawReasonLabel &&
    !movetext.includes('{Draw')
      ? ` {Draw: ${game.drawReasonLabel}}`
      : '';

  const hasTrailingResult = /(?:1-0|0-1|1\/2-1\/2|\*)\s*$/.test(movetext);
  let body: string;
  if (movetext) {
    if (hasTrailingResult) {
      body = drawComment
        ? movetext.replace(/(1\/2-1\/2)\s*$/, `${drawComment.trim()} $1`)
        : movetext;
    } else {
      body = `${movetext}${drawComment} ${pgnResult}`;
    }
  } else {
    body = drawComment ? `${drawComment.trim()} ${pgnResult}` : pgnResult;
  }

  return `${headers.join('\n')}\n\n${body}\n`;
}

export function createSavedGameId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `game-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
