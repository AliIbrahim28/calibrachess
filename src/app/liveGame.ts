import { useEffect, useRef } from 'react';
import { replayLiveGame, type StoredLiveGame } from '../game/liveGameStorage';

/**
 * What Home needs to offer "Continue game" (Batch 3 P11). Play keeps its game
 * alive while the person visits Home, and reports this summary while a game
 * is still being played.
 */
export interface LiveGameSummary {
  /** Plies played so far. */
  plies: number;
  /** Full-move number of the position on the board now. */
  moveNumber: number;
  playerColor: 'w' | 'b';
  turn: 'w' | 'b';
  botRating: number;
  lastSan: string | null;
}

export interface LiveGameInput {
  history: ReadonlyArray<{ san: string }>;
  isGameOver: boolean;
  /** A saved game opened for review is not a game in progress. */
  isReviewingSaved: boolean;
  /** Practice positions are not a game in progress either. */
  isPractice: boolean;
  /** Local play without an engine has no bot to continue against. */
  engineFailed: boolean;
  playerColor: 'w' | 'b';
  turn: 'w' | 'b';
  botRating: number;
  /** FEN the game started from; read for its side to move and move number. */
  startFen?: string;
}

/** Side to move and full-move number from a FEN, with safe defaults. */
export function fenStart(fen: string | undefined): { turn: 'w' | 'b'; moveNumber: number } {
  const parts = typeof fen === 'string' ? fen.trim().split(/\s+/) : [];
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const n = Number.parseInt(parts[5] ?? '', 10);
  return { turn, moveNumber: Number.isFinite(n) && n >= 1 ? n : 1 };
}

/** Returns the summary, or null when there is no game worth continuing. */
export function summarizeLiveGame(input: LiveGameInput): LiveGameSummary | null {
  if (input.isGameOver || input.isReviewingSaved || input.isPractice) return null;
  if (input.engineFailed) return null;
  const plies = input.history.length;
  if (plies === 0) return null;
  const start = fenStart(input.startFen);
  const startOffset = start.turn === 'b' ? 1 : 0;
  const moveNumber = start.moveNumber + Math.floor((plies + startOffset) / 2);
  return {
    plies,
    moveNumber,
    playerColor: input.playerColor,
    turn: input.turn,
    botRating: input.botRating,
    lastSan: input.history[plies - 1]?.san ?? null,
  };
}

/** The same summary for a game saved before a refresh. */
export function summarizeStoredGame(game: StoredLiveGame | null): LiveGameSummary | null {
  const chess = game && replayLiveGame(game);
  if (!game || !chess) return null;
  return summarizeLiveGame({
    history: chess.history().map((san) => ({ san })),
    isGameOver: false,
    isReviewingSaved: false,
    isPractice: false,
    engineFailed: false,
    playerColor: game.playerColor,
    turn: chess.turn(),
    botRating: game.botRating,
    startFen: game.startFen,
  });
}

export function sameLiveGame(
  a: LiveGameSummary | null,
  b: LiveGameSummary | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.plies === b.plies &&
    a.moveNumber === b.moveNumber &&
    a.playerColor === b.playerColor &&
    a.turn === b.turn &&
    a.botRating === b.botRating &&
    a.lastSan === b.lastSan
  );
}

/** Short words for the Continue card, e.g. "Move 12 · your move". */
export function describeLiveGame(summary: LiveGameSummary): string {
  const whose = summary.turn === summary.playerColor ? 'your move' : 'bot to move';
  return `Move ${summary.moveNumber} · ${whose}`;
}

/** The parts of Play's game state that the summary reads. */
export interface PlayGameLike {
  history: ReadonlyArray<{ san: string }>;
  gameStatus: { isGameOver: boolean };
  activeSavedGameId: string | null;
  practiceSession: unknown;
  engineStatus: string;
  playerColor: 'w' | 'b';
  turn: 'w' | 'b';
  botRating: number;
  startingFen: string;
}

export function liveGameInputFrom(game: PlayGameLike): LiveGameInput {
  return {
    history: game.history,
    isGameOver: game.gameStatus.isGameOver,
    isReviewingSaved: game.activeSavedGameId !== null,
    isPractice: game.practiceSession !== null && game.practiceSession !== undefined,
    engineFailed: game.engineStatus === 'error',
    playerColor: game.playerColor,
    turn: game.turn,
    botRating: game.botRating,
    startFen: game.startingFen,
  };
}

/** Calls `onChange` when the summary changes, and with null on unmount. */
export function useLiveGameReport(
  game: PlayGameLike,
  onChange: ((summary: LiveGameSummary | null) => void) | undefined,
): void {
  const summary = summarizeLiveGame(liveGameInputFrom(game));
  const lastRef = useRef<LiveGameSummary | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (sameLiveGame(lastRef.current, summary)) return;
    lastRef.current = summary;
    onChangeRef.current?.(summary);
  });

  useEffect(
    () => () => {
      onChangeRef.current?.(null);
    },
    [],
  );
}
