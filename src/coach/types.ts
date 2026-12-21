import type { PieceSymbol, Square } from 'chess.js';
import type { MoveRecord } from '../analysis/types';

export type ExplanationStyle = 'simple' | 'detailed';
export type WarnThreshold = 'blunders' | 'mistakes' | 'everything';
export type RevealMode = 'ask' | 'always';
export type EvalBarStyle = 'green-red' | 'white-black';
export type AutoSpeakMode = 'warnings' | 'warnings-best' | 'everything' | 'manual';
export type GamePhase = 'opening' | 'middlegame' | 'endgame';
export type LessonLength = 'short' | 'normal' | 'full';
export type ReviewCommentOn = 'mistakes' | 'mistakes-and-key' | 'every-move';
export type ReviewOpponentComments = 'off' | 'key-moments' | 'every-move';
export type ReviewPacing = 'auto' | 'wait';

export const COACH_SETTINGS_STORAGE_KEY = 'chess-coach-settings-v1';
export const MOVES_AHEAD_MIN = 1;
export const MOVES_AHEAD_MAX = 20;
export const MOVES_AHEAD_DEFAULT = 6;
export const MOVES_AHEAD_RELIABILITY_THRESHOLD = 10;
export const ANALYSIS_DEPTH_MIN = 10;
export const ANALYSIS_DEPTH_MAX = 18;
export const ANALYSIS_DEPTH_DEFAULT = 14;

export function clampAnalysisDepth(value: number): number {
  if (!Number.isFinite(value)) return ANALYSIS_DEPTH_DEFAULT;
  return Math.max(
    ANALYSIS_DEPTH_MIN,
    Math.min(ANALYSIS_DEPTH_MAX, Math.round(value)),
  );
}

export function clampMovesAhead(value: number): number {
  if (!Number.isFinite(value)) return MOVES_AHEAD_DEFAULT;
  return Math.max(
    MOVES_AHEAD_MIN,
    Math.min(MOVES_AHEAD_MAX, Math.round(value)),
  );
}

export type TacticalPattern =
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'loose-piece'
  | 'back-rank'
  | 'overloaded-piece'
  | 'mate';

/**
 * Saved with the settings. Version 2 made the white/black eval bar the default
 * (red now only ever means the coach), so an older save moves to it once.
 */
const COACH_SETTINGS_VERSION = 2;

export interface CoachSettings {
  enabled: boolean;
  style: ExplanationStyle;
  warnFor: WarnThreshold;
  revealMode: RevealMode;
  evalBarStyle: EvalBarStyle;
  voiceName: string | null;
  voiceRate: number;
  /** Tracks whether the user explicitly chose a custom speed (used to migrate legacy 1.0 default to 1.15). */
  voiceRateCustomized?: boolean;
  voiceVolume: number;
  autoSpeak: AutoSpeakMode;
  autoAdvanceSilent: boolean;
  /** Number of plies (half-moves) ahead to explain and preview (1..20, default 6). */
  movesAhead: number;
  /** How detailed each mistake lesson sequence is: short, normal, or full. */
  lessonLength: LessonLength;
  /** Which of the player's moves the Review walkthrough comments on. */
  reviewCommentOn: ReviewCommentOn;
  /** Whether the Review walkthrough explains opponent moves. */
  reviewExplainOpponent: ReviewOpponentComments;
  /** Auto-advance after speech ends or wait for Next press. */
  reviewPacing: ReviewPacing;
  /** Full-game analysis depth for imported games and re-analysis (10..18, default 14). */
  analysisDepth: number;
  /** Automatically display the best-move arrow for every position visited in Review. */
  alwaysShowBestMoveInReview: boolean;
  /** Show the played-move solid dark arrow in Review (default ON). */
  showPlayedMoveInReview: boolean;
}

export const DEFAULT_COACH_SETTINGS: CoachSettings = {
  enabled: true,
  style: 'simple',
  warnFor: 'mistakes',
  revealMode: 'ask',
  evalBarStyle: 'white-black',
  voiceName: null,
  voiceRate: 1.15,
  voiceRateCustomized: false,
  voiceVolume: 1.0,
  autoSpeak: 'warnings',
  autoAdvanceSilent: true,
  movesAhead: MOVES_AHEAD_DEFAULT,
  lessonLength: 'normal',
  reviewCommentOn: 'mistakes-and-key',
  reviewExplainOpponent: 'key-moments',
  reviewPacing: 'auto',
  analysisDepth: ANALYSIS_DEPTH_DEFAULT,
  alwaysShowBestMoveInReview: false,
  showPlayedMoveInReview: true,
};

/**
 * Safely loads and migrates CoachSettings from localStorage (fills new Stage/Review
 * fields with defaults and strips legacy fields without ever throwing).
 * Legacy fields that are dropped here: `showBoardBubble` (the on-board speech
 * bubble was removed; coach text now lives in the coach panel feed).
 */
export function loadCoachSettings(
  storageKey: string = COACH_SETTINGS_STORAGE_KEY,
): CoachSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_COACH_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_COACH_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<CoachSettings> & { version?: unknown };
    const beforeWhiteBlackBar =
      typeof parsed.version !== 'number' || parsed.version < COACH_SETTINGS_VERSION;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_COACH_SETTINGS.enabled,
      style:
        parsed.style === 'simple' || parsed.style === 'detailed'
          ? parsed.style
          : DEFAULT_COACH_SETTINGS.style,
      warnFor:
        parsed.warnFor === 'blunders' ||
        parsed.warnFor === 'mistakes' ||
        parsed.warnFor === 'everything'
          ? parsed.warnFor
          : DEFAULT_COACH_SETTINGS.warnFor,
      revealMode:
        parsed.revealMode === 'ask' || parsed.revealMode === 'always'
          ? parsed.revealMode
          : DEFAULT_COACH_SETTINGS.revealMode,
      evalBarStyle:
        !beforeWhiteBlackBar &&
        (parsed.evalBarStyle === 'green-red' || parsed.evalBarStyle === 'white-black')
          ? parsed.evalBarStyle
          : DEFAULT_COACH_SETTINGS.evalBarStyle,
      voiceName:
        typeof parsed.voiceName === 'string' || parsed.voiceName === null
          ? parsed.voiceName
          : DEFAULT_COACH_SETTINGS.voiceName,
      voiceRate:
        typeof parsed.voiceRate === 'number' &&
        parsed.voiceRate >= 0.8 &&
        parsed.voiceRate <= 1.8
          ? parsed.voiceRate === 1.0 && parsed.voiceRateCustomized !== true
            ? DEFAULT_COACH_SETTINGS.voiceRate
            : parsed.voiceRate
          : DEFAULT_COACH_SETTINGS.voiceRate,
      voiceRateCustomized:
        typeof parsed.voiceRateCustomized === 'boolean'
          ? parsed.voiceRateCustomized
          : typeof parsed.voiceRate === 'number' && parsed.voiceRate !== 1.0,
      voiceVolume:
        typeof parsed.voiceVolume === 'number' &&
        parsed.voiceVolume >= 0 &&
        parsed.voiceVolume <= 1
          ? parsed.voiceVolume
          : DEFAULT_COACH_SETTINGS.voiceVolume,
      autoSpeak:
        parsed.autoSpeak === 'warnings' ||
        parsed.autoSpeak === 'warnings-best' ||
        parsed.autoSpeak === 'everything' ||
        parsed.autoSpeak === 'manual'
          ? parsed.autoSpeak
          : DEFAULT_COACH_SETTINGS.autoSpeak,
      autoAdvanceSilent:
        typeof parsed.autoAdvanceSilent === 'boolean'
          ? parsed.autoAdvanceSilent
          : DEFAULT_COACH_SETTINGS.autoAdvanceSilent,
      movesAhead:
        typeof parsed.movesAhead === 'number'
          ? clampMovesAhead(parsed.movesAhead)
          : DEFAULT_COACH_SETTINGS.movesAhead,
      lessonLength:
        parsed.lessonLength === 'short' ||
        parsed.lessonLength === 'normal' ||
        parsed.lessonLength === 'full'
          ? parsed.lessonLength
          : DEFAULT_COACH_SETTINGS.lessonLength,
      reviewCommentOn:
        parsed.reviewCommentOn === 'mistakes' ||
        parsed.reviewCommentOn === 'mistakes-and-key' ||
        parsed.reviewCommentOn === 'every-move'
          ? parsed.reviewCommentOn
          : DEFAULT_COACH_SETTINGS.reviewCommentOn,
      reviewExplainOpponent:
        parsed.reviewExplainOpponent === 'off' ||
        parsed.reviewExplainOpponent === 'key-moments' ||
        parsed.reviewExplainOpponent === 'every-move'
          ? parsed.reviewExplainOpponent
          : DEFAULT_COACH_SETTINGS.reviewExplainOpponent,
      reviewPacing:
        parsed.reviewPacing === 'auto' || parsed.reviewPacing === 'wait'
          ? parsed.reviewPacing
          : DEFAULT_COACH_SETTINGS.reviewPacing,
      analysisDepth:
        typeof parsed.analysisDepth === 'number'
          ? clampAnalysisDepth(parsed.analysisDepth)
          : DEFAULT_COACH_SETTINGS.analysisDepth,
      alwaysShowBestMoveInReview:
        typeof parsed.alwaysShowBestMoveInReview === 'boolean'
          ? parsed.alwaysShowBestMoveInReview
          : DEFAULT_COACH_SETTINGS.alwaysShowBestMoveInReview,
      showPlayedMoveInReview:
        typeof parsed.showPlayedMoveInReview === 'boolean'
          ? parsed.showPlayedMoveInReview
          : DEFAULT_COACH_SETTINGS.showPlayedMoveInReview,
    };
  } catch {
    return { ...DEFAULT_COACH_SETTINGS };
  }
}

export function saveCoachSettings(
  settings: CoachSettings,
  storageKey: string = COACH_SETTINGS_STORAGE_KEY,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({ ...settings, version: COACH_SETTINGS_VERSION }),
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export interface DetectedThreat {
  hasThreat: boolean;
  moveUci: string | null;
  moveSan: string | null;
  from: Square | null;
  to: Square | null;
  targetPiece: PieceSymbol | null;
  targetSquare: Square | null;
  kind: 'mate' | 'capture' | 'fork' | 'check-win' | 'tactical' | null;
  cpGain: number;
  mateIn: number | null;
  summary: string;
}

export interface StrategyTip {
  icon: string;
  text: string;
}

export interface StrategyPlan {
  phase: GamePhase;
  tips: StrategyTip[];
  evalTip: StrategyTip;
}

export interface AlternativeOption {
  moveSan: string;
  moveUci: string;
  evalCp: number;
  mate: number | null;
}

export interface BestMoveAdvice {
  moveUci: string;
  moveSan: string;
  from: Square;
  to: Square;
  evalCp: number;
  mate: number | null;
  isOnlyMove: boolean;
  hasOpportunity: boolean;
  reasons: string[];
  explanation: string;
  lineSan: string[];
  lineUci: string[];
  lineSummary: string;
  alternatives: AlternativeOption[];
}

export interface CoachWarning {
  ply: number;
  moveRecord: MoveRecord;
  hintLevel: 0 | 1 | 2 | 3;
  bestMoveFrom: Square | null;
  bestMoveTo: Square | null;
  opponentReplySan: string | null;
  opponentReplyTargetPiece: PieceSymbol | null;
  opponentReplyTargetSquare: Square | null;
  pattern: TacticalPattern | null;
}

export interface CoachStats {
  accuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  cleanStreak: number;
  longestCleanStreak: number;
  takeBacks: number;
}
