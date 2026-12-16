import { Chess } from 'chess.js';
import { BOT_RATING_MAX, BOT_RATING_MIN, clampBotRating } from '../engine/strength';
import {
  DEFAULT_BLACK_BOT_NAME,
  DEFAULT_WHITE_BOT_NAME,
  normalizeBotName,
} from './names';

export type OpeningMode = 'standard' | 'random-short' | 'custom-fen';

export interface WatchMatchConfig {
  whiteName: string;
  blackName: string;
  whiteRating: number;
  blackRating: number;
  sameStrength: boolean;
  thinkTimeSec: number;
  movePaceSec: number;
  openingMode: OpeningMode;
  customFen: string;
  autoStopDecided: boolean;
}

export interface ShortOpening {
  id: string;
  name: string;
  moves: string[];
}

export const WATCH_SETUP_STORAGE_KEY = 'chess-coach-watch-setup-v1';
export const WATCH_ANALYSIS_DEPTH_KEY = 'chess-coach-watch-depth-v1';
export const DEFAULT_WATCH_ANALYSIS_DEPTH = 12;
export const MIN_WATCH_ANALYSIS_DEPTH = 8;
export const MAX_WATCH_ANALYSIS_DEPTH = 18;

export const DEFAULT_WATCH_CONFIG: WatchMatchConfig = {
  whiteName: DEFAULT_WHITE_BOT_NAME,
  blackName: DEFAULT_BLACK_BOT_NAME,
  whiteRating: 1600,
  blackRating: 1600,
  sameStrength: false,
  thinkTimeSec: 0.8,
  movePaceSec: 1.5,
  openingMode: 'standard',
  customFen: '',
  autoStopDecided: false,
};

/**
 * Curated 2-to-4 ply openings so "Random short opening" produces varied,
 * playable positions without forcing deep theory.
 */
export const SHORT_OPENINGS: readonly ShortOpening[] = [
  { id: 'italian-prep', name: 'Open Game (2.Nf3 Nc6)', moves: ['e4', 'e5', 'Nf3', 'Nc6'] },
  { id: 'sicilian-open', name: 'Sicilian Defense', moves: ['e4', 'c5', 'Nf3', 'd6'] },
  { id: 'sicilian-nc6', name: 'Sicilian (2...Nc6)', moves: ['e4', 'c5', 'Nf3', 'Nc6'] },
  { id: 'sicilian-e6', name: 'Sicilian (2...e6)', moves: ['e4', 'c5', 'Nf3', 'e6'] },
  { id: 'french', name: 'French Defense', moves: ['e4', 'e6', 'd4', 'd5'] },
  { id: 'caro-kann', name: 'Caro-Kann Defense', moves: ['e4', 'c6', 'd4', 'd5'] },
  { id: 'scandinavian', name: 'Scandinavian Defense', moves: ['e4', 'd5', 'exd5', 'Qxd5'] },
  { id: 'pirc', name: 'Pirc Defense', moves: ['e4', 'd6', 'd4', 'Nf6'] },
  { id: 'alekhine', name: "Alekhine's Defense", moves: ['e4', 'Nf6', 'e5', 'Nd5'] },
  { id: 'petroff', name: "Petroff's Defense", moves: ['e4', 'e5', 'Nf3', 'Nf6'] },
  { id: 'philidor', name: 'Philidor Defense', moves: ['e4', 'e5', 'Nf3', 'd6'] },
  { id: 'vienna', name: 'Vienna Game', moves: ['e4', 'e5', 'Nc3', 'Nf6'] },
  { id: 'kings-gambit', name: "King's Gambit", moves: ['e4', 'e5', 'f4'] },
  { id: 'queens-gambit-declined', name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6'] },
  { id: 'slav', name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6'] },
  { id: 'queens-gambit-accepted', name: "Queen's Gambit Accepted", moves: ['d4', 'd5', 'c4', 'dxc4'] },
  { id: 'london', name: 'London System', moves: ['d4', 'd5', 'Bf4', 'Nf6'] },
  { id: 'kings-indian', name: "King's Indian Defense", moves: ['d4', 'Nf6', 'c4', 'g6'] },
  { id: 'indian-e6', name: 'Indian Game (2...e6)', moves: ['d4', 'Nf6', 'c4', 'e6'] },
  { id: 'benoni', name: 'Benoni Defense', moves: ['d4', 'Nf6', 'c4', 'c5'] },
  { id: 'dutch', name: 'Dutch Defense', moves: ['d4', 'f5', 'g3', 'Nf6'] },
  { id: 'english-reversed', name: 'English Opening (1...e5)', moves: ['c4', 'e5', 'Nc3', 'Nf6'] },
  { id: 'english-symmetrical', name: 'Symmetrical English', moves: ['c4', 'c5', 'Nc3', 'Nc6'] },
  { id: 'reti', name: 'Reti Opening', moves: ['Nf3', 'd5', 'c4', 'd4'] },
];

export function pickRandomShortOpening(
  excludeId?: string | null,
  rng: () => number = Math.random,
): ShortOpening {
  const pool =
    excludeId && SHORT_OPENINGS.length > 1
      ? SHORT_OPENINGS.filter((item) => item.id !== excludeId)
      : SHORT_OPENINGS;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  return pool[idx] ?? SHORT_OPENINGS[0];
}

export interface FenValidationResult {
  valid: boolean;
  error: string | null;
  normalizedFen: string | null;
}

export function validateCustomFen(rawFen: string): FenValidationResult {
  const trimmed = rawFen.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Enter a valid FEN string to start from a custom position.',
      normalizedFen: null,
    };
  }

  try {
    const chess = new Chess(trimmed);
    return {
      valid: true,
      error: null,
      normalizedFen: chess.fen(),
    };
  } catch {
    return {
      valid: false,
      error: 'Invalid FEN. Check piece placement, side to move, and counters.',
      normalizedFen: null,
    };
  }
}

export function clampThinkTimeSec(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_WATCH_CONFIG.thinkTimeSec;
  return Math.round(Math.max(0.2, Math.min(2.0, val)) * 10) / 10;
}

export function clampMovePaceSec(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_WATCH_CONFIG.movePaceSec;
  return Math.round(Math.max(0.5, Math.min(5.0, val)) * 10) / 10;
}

export function loadWatchConfig(): WatchMatchConfig {
  try {
    const raw = window.localStorage.getItem(WATCH_SETUP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WATCH_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WatchMatchConfig>;
    const whiteRating = clampBotRating(
      typeof parsed.whiteRating === 'number'
        ? parsed.whiteRating
        : DEFAULT_WATCH_CONFIG.whiteRating,
    );
    const sameStrength = Boolean(parsed.sameStrength);
    const blackRating = sameStrength
      ? whiteRating
      : clampBotRating(
          typeof parsed.blackRating === 'number'
            ? parsed.blackRating
            : DEFAULT_WATCH_CONFIG.blackRating,
        );
    const openingMode: OpeningMode =
      parsed.openingMode === 'random-short' || parsed.openingMode === 'custom-fen'
        ? parsed.openingMode
        : 'standard';

    return {
      whiteName: normalizeBotName(parsed.whiteName, 'w'),
      blackName: normalizeBotName(parsed.blackName, 'b'),
      whiteRating,
      blackRating,
      sameStrength,
      thinkTimeSec: clampThinkTimeSec(
        typeof parsed.thinkTimeSec === 'number'
          ? parsed.thinkTimeSec
          : DEFAULT_WATCH_CONFIG.thinkTimeSec,
      ),
      movePaceSec: clampMovePaceSec(
        typeof parsed.movePaceSec === 'number'
          ? parsed.movePaceSec
          : DEFAULT_WATCH_CONFIG.movePaceSec,
      ),
      openingMode,
      customFen: typeof parsed.customFen === 'string' ? parsed.customFen : '',
      autoStopDecided: Boolean(parsed.autoStopDecided),
    };
  } catch {
    return { ...DEFAULT_WATCH_CONFIG };
  }
}

export function saveWatchConfig(config: WatchMatchConfig): void {
  try {
    const sanitized: WatchMatchConfig = {
      whiteName: normalizeBotName(config.whiteName, 'w'),
      blackName: normalizeBotName(config.blackName, 'b'),
      whiteRating: Math.max(BOT_RATING_MIN, Math.min(BOT_RATING_MAX, Math.round(config.whiteRating))),
      blackRating: Math.max(BOT_RATING_MIN, Math.min(BOT_RATING_MAX, Math.round(config.blackRating))),
      sameStrength: Boolean(config.sameStrength),
      thinkTimeSec: clampThinkTimeSec(config.thinkTimeSec),
      movePaceSec: clampMovePaceSec(config.movePaceSec),
      openingMode: config.openingMode,
      customFen: config.customFen,
      autoStopDecided: Boolean(config.autoStopDecided),
    };
    window.localStorage.setItem(
      WATCH_SETUP_STORAGE_KEY,
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function loadWatchAnalysisDepth(): number {
  try {
    const raw = window.localStorage.getItem(WATCH_ANALYSIS_DEPTH_KEY);
    if (!raw) return DEFAULT_WATCH_ANALYSIS_DEPTH;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_WATCH_ANALYSIS_DEPTH;
    return Math.max(
      MIN_WATCH_ANALYSIS_DEPTH,
      Math.min(MAX_WATCH_ANALYSIS_DEPTH, parsed),
    );
  } catch {
    return DEFAULT_WATCH_ANALYSIS_DEPTH;
  }
}

export function saveWatchAnalysisDepth(depth: number): void {
  try {
    const clamped = Math.max(
      MIN_WATCH_ANALYSIS_DEPTH,
      Math.min(MAX_WATCH_ANALYSIS_DEPTH, Math.round(depth)),
    );
    window.localStorage.setItem(WATCH_ANALYSIS_DEPTH_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }
}
