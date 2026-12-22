import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Chess,
  DEFAULT_POSITION,
  type Color,
  type Move,
  type PieceSymbol,
  type Square,
} from 'chess.js';
import {
  isGoodOrBetter,
  type MoveClass,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import { useMoveAnalysis } from '../analysis/useMoveAnalysis';
import { computeAverageAccuracy } from '../coach/explain';
import { useCoach } from '../coach/useCoach';
import { isPlayable } from '../editor/validate';
import { useEngine } from '../engine/useEngine';
import { detectOpeningName } from '../history/openings';
import {
  createSavedGameId,
  type SavedGame,
  type SavedGameResult,
} from '../history/storage';
import { useGameHistory } from '../hooks/useGameHistory';
import { useSoundSettings } from '../hooks/useSoundSettings';
import type { PracticePosition } from '../stats/practiceQueue';
import { replayLiveGame, saveLiveGame, type StoredLiveGame } from './liveGameStorage';
import { legacyLevelForRating, opponentRatingStore } from './opponentRating';
import {
  playSound,
  RANK_SOUND_DELAY_MS,
  type AnySoundEvent,
} from '../utils/sounds';
import type {
  BoardOrientation,
  CapturedPiecesState,
  GameStatus,
  LastMove,
  LegalTarget,
  MovePair,
  MoveRecord,
  PendingPromotion,
  PromotionPiece,
} from './types';

const PIECE_VALUES: Record<PieceSymbol, number> = {
  q: 9,
  r: 5,
  b: 3,
  n: 3,
  p: 1,
  k: 0,
};

const PIECE_SORT_ORDER: Record<PieceSymbol, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  k: 5,
};

interface ChessSnapshot {
  history: MoveRecord[];
  liveFen: string;
  pgn: string;
  turn: Color;
  boardStatus: GameStatus;
}

function sortCaptured(pieces: PieceSymbol[]): PieceSymbol[] {
  return [...pieces].sort(
    (a, b) => PIECE_SORT_ORDER[a] - PIECE_SORT_ORDER[b],
  );
}

function getBoardGameStatus(chess: Chess): GameStatus {
  const turn = chess.turn();
  const isCheck = chess.isCheck();

  if (chess.isCheckmate()) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    return {
      isGameOver: true,
      isCheck: true,
      outcome: 'checkmate',
      winner,
      message: `Checkmate. ${winner === 'w' ? 'White' : 'Black'} wins!`,
    };
  }

  if (chess.isStalemate()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'stalemate',
      winner: null,
      message: 'Draw by stalemate',
    };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_insufficient',
      winner: null,
      message: 'Draw by insufficient material',
    };
  }

  if (chess.isThreefoldRepetition()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_threefold',
      winner: null,
      message: 'Draw by threefold repetition',
    };
  }

  if (chess.isDrawByFiftyMoves()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw_fifty_move',
      winner: null,
      message: 'Draw by the 50-move rule',
    };
  }

  if (chess.isDraw()) {
    return {
      isGameOver: true,
      isCheck: false,
      outcome: 'draw',
      winner: null,
      message: 'Draw',
    };
  }

  const sideLabel = turn === 'w' ? 'White' : 'Black';
  return {
    isGameOver: false,
    isCheck,
    outcome: 'playing',
    winner: null,
    message: isCheck ? `${sideLabel} to move · Check` : `${sideLabel} to move`,
  };
}

function parseFenStartMeta(fen: string): {
  startMoveNumber: number;
  startsWithBlack: boolean;
} {
  const parts = fen.trim().split(/\s+/);
  const full = Number.parseInt(parts[5] ?? '1', 10);
  return {
    startMoveNumber: Number.isFinite(full) && full >= 1 ? full : 1,
    startsWithBlack: parts[1] === 'b',
  };
}

function createSnapshot(chess: Chess): ChessSnapshot {
  const verboseMoves = chess.history({ verbose: true });
  const headerFen = chess.getHeaders()?.FEN ?? verboseMoves[0]?.before ?? '';
  const { startMoveNumber, startsWithBlack } = headerFen
    ? parseFenStartMeta(headerFen)
    : { startMoveNumber: 1, startsWithBlack: false };

  const history: MoveRecord[] = verboseMoves.map((move, index) => {
    const offset = startsWithBlack ? index + 1 : index;
    return {
      ply: index + 1,
      moveNumber: startMoveNumber + Math.floor(offset / 2),
      color: move.color,
      from: move.from,
      to: move.to,
      san: move.san,
      fenBefore: move.before,
      fenAfter: move.after,
      piece: move.piece,
      captured: move.captured,
      promotion: move.promotion,
    };
  });

  return {
    history,
    liveFen: chess.fen(),
    pgn: chess.pgn(),
    turn: chess.turn(),
    boardStatus: getBoardGameStatus(chess),
  };
}

function getBoardMaterialAdvantage(chess: Chess): number {
  let score = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      const val = PIECE_VALUES[cell.type];
      score += cell.color === 'w' ? val : -val;
    }
  }
  return score;
}

function findCheckedKingSquare(chess: Chess): Square | null {
  if (!chess.isCheck()) {
    return null;
  }
  const kingSquares = chess.findPiece({ type: 'k', color: chess.turn() });
  return kingSquares[0] ?? null;
}

export interface PracticeSessionState {
  positions: PracticePosition[];
  index: number;
  status: 'prompt' | 'analyzing' | 'solved' | 'retry';
  lastAttemptSan: string | null;
  lastAttemptClass: MoveClass | null;
  showAnswer: boolean;
}

export interface UseChessGameOptions {
  initialNewGameDialogOpen?: boolean;
  /** A game saved before a refresh, to carry on with. */
  initialLiveGame?: StoredLiveGame | null;
  /** True while the screen is kept mounted behind another: no sounds. */
  silent?: boolean;
}

export function useChessGame(options: UseChessGameOptions = {}) {
  const [restored] = useState(() => {
    const saved = options.initialLiveGame;
    const chess = saved ? replayLiveGame(saved) : null;
    return saved && chess ? { saved, chess } : null;
  });
  const [initialBotRating] = useState(
    () => restored?.saved.botRating ?? opponentRatingStore.get(),
  );
  const engine = useEngine(initialBotRating);
  const { botRating, setBotRating } = engine;
  // A game from the Editor can use its own rating; choosing a bot anywhere
  // else (New game, the game menu, Settings) changes this game's bot too.
  useEffect(
    () => opponentRatingStore.subscribe(() => setBotRating(opponentRatingStore.get())),
    [setBotRating],
  );
  const chooseBotRating = useCallback(
    (rating: number) => {
      setBotRating(rating);
      opponentRatingStore.set(rating);
    },
    [setBotRating],
  );
  const {
    status: engineStatus,
    requestBestMove,
    analyzeFen,
    evaluatePosition,
    syncDisplayedEvalFen,
    setFixedEvaluation,
    setAnalysisBusy,
    cancelMoveSearch,
    cancelAnalysisSearch,
    cancelAll,
    restartWorkers,
  } = engine;

  const analysis = useMoveAnalysis({
    engineStatus,
    analyzeFen,
    setAnalysisBusy,
    cancelAnalysisSearch,
  });

  const { enqueueMove, pruneAbovePly, resetAnalysis, loadStoredRecords } =
    analysis;

  const gameHistory = useGameHistory();
  const { saveGame, updateGameAnalysis, markPracticeSolved } = gameHistory;

  const chessRef = useRef<Chess | null>(restored?.chess ?? null);
  const getChess = useCallback(() => {
    if (!chessRef.current) {
      chessRef.current = new Chess();
    }
    return chessRef.current;
  }, []);

  const [snapshot, setSnapshot] = useState<ChessSnapshot>(() =>
    createSnapshot(restored?.chess ?? new Chess()),
  );
  const [playerColor, setPlayerColor] = useState<Color>(restored?.saved.playerColor ?? 'w');
  const [resignedBy, setResignedBy] = useState<Color | null>(null);
  const [isNewGameDialogOpen, setIsNewGameDialogOpen] = useState(
    restored ? false : (options.initialNewGameDialogOpen ?? true),
  );
  const [hasChosenInitialSide, setHasChosenInitialSide] = useState(
    restored !== null || options.initialNewGameDialogOpen === false,
  );
  const [activeSavedGameId, setActiveSavedGameId] = useState<string | null>(
    null,
  );
  const [practiceSession, setPracticeSession] =
    useState<PracticeSessionState | null>(null);

  const liveGameIdRef = useRef<string>(restored?.saved.id ?? '');
  const liveGameStartedAtRef = useRef<string>(restored?.saved.startedAt ?? '');
  const practicePositionPlyRef = useRef<number>(0);
  const holdEngineMovesRef = useRef(false);
  const heldEngineMoveRef = useRef<{ fen: string; uci: string } | null>(null);
  const [startingFen, setStartingFen] = useState<string>(
    restored?.saved.startFen ?? DEFAULT_POSITION,
  );
  const [allowTakeBacks, setAllowTakeBacks] = useState<boolean>(
    restored?.saved.allowTakeBacks ?? true,
  );
  const startingFenRef = useRef<string>(startingFen);
  useEffect(() => {
    startingFenRef.current = startingFen;
  }, [startingFen]);

  const [viewIndex, setViewIndex] = useState(restored?.saved.moves.length ?? 0);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);
  const [boardOrientation, setBoardOrientation] =
    useState<BoardOrientation>(
      restored?.saved.playerColor === 'b' ? 'black' : 'white',
    );
  const [showEvalBar, setShowEvalBar] = useState(true);
  const [isGameOverDismissed, setIsGameOverDismissed] = useState(false);

  const { soundSettings, updateSoundSettings, toggleRankSound } =
    useSoundSettings();
  // The master mute is saved with the sound settings (Batch 3 P5).
  const isMuted = soundSettings.muted;
  const isSilent = isMuted || Boolean(options.silent);

  const isMutedRef = useRef(isSilent);
  const soundSettingsRef = useRef(soundSettings);
  const playerColorRef = useRef(playerColor);
  const lastPlayerMoveTimeRef = useRef(0);
  const lastSoundedRankPlyRef = useRef(restored?.saved.moves.length ?? 0);
  const rankSoundTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isMutedRef.current = isSilent;
  }, [isSilent]);

  useEffect(() => {
    soundSettingsRef.current = soundSettings;
  }, [soundSettings]);

  useEffect(() => {
    playerColorRef.current = playerColor;
  }, [playerColor]);

  useEffect(() => {
    return () => {
      if (rankSoundTimerRef.current !== null) {
        window.clearTimeout(rankSoundTimerRef.current);
      }
    };
  }, []);

  const { history, liveFen, pgn, turn, boardStatus } = snapshot;

  const gameStatus = useMemo<GameStatus>(() => {
    if (resignedBy) {
      const winner: Color = resignedBy === 'w' ? 'b' : 'w';
      const loserLabel = resignedBy === 'w' ? 'White' : 'Black';
      const winnerLabel = winner === 'w' ? 'White' : 'Black';
      return {
        isGameOver: true,
        isCheck: false,
        outcome: 'resigned',
        winner,
        message: `${loserLabel} resigned. ${winnerLabel} wins!`,
      };
    }
    return boardStatus;
  }, [boardStatus, resignedBy]);

  const movePairs = useMemo<MovePair[]>(() => {
    const pairs: MovePair[] = [];
    for (const move of history) {
      if (move.color === 'w') {
        pairs.push({
          moveNumber: move.moveNumber,
          white: move,
        });
      } else {
        const last = pairs[pairs.length - 1];
        if (last && last.moveNumber === move.moveNumber && !last.black) {
          last.black = move;
        } else {
          pairs.push({
            moveNumber: move.moveNumber,
            black: move,
          });
        }
      }
    }
    return pairs;
  }, [history]);

  const clampedViewIndex = Math.min(Math.max(viewIndex, 0), history.length);
  const isLive = clampedViewIndex === history.length;

  const coach = useCoach({
    engineStatus,
    liveFen,
    turn,
    playerColor,
    historyLength: history.length,
    viewIndex: clampedViewIndex,
    pgn,
    isLive,
    isGameOver: gameStatus.isGameOver || practiceSession !== null,
    gameOverMessage: gameStatus.message,
    isNewGameDialogOpen,
    evaluationWhite: engine.evaluation,
    recordsByPly: analysis.recordsByPly,
    analyzingPlies: analysis.analyzingPlies,
    unclassifiedPlies: analysis.unclassifiedPlies,
    analyzeFen,
    initialTakeBacks: restored?.saved.takeBacks,
  });

  const {
    resetCoachForNewGame,
    clearTransientOnUndo,
    recordTakeBack,
    exitLinePreview,
    stopLesson,
    shouldPauseOpponentEngine,
  } = coach;

  const lessonPreviewFen = coach.lesson.currentStep?.previewFen ?? null;

  const displayedFen = useMemo(() => {
    if (lessonPreviewFen) {
      return lessonPreviewFen;
    }
    if (coach.linePreview) {
      return (
        coach.linePreview.fens[coach.linePreview.step] ??
        coach.linePreview.baseFen
      );
    }
    if (clampedViewIndex === 0) {
      return startingFen;
    }
    return history[clampedViewIndex - 1]?.fenAfter ?? liveFen;
  }, [clampedViewIndex, coach.linePreview, history, lessonPreviewFen, liveFen, startingFen]);

  const lastMove = useMemo<LastMove | null>(() => {
    if (lessonPreviewFen || coach.linePreview) {
      return null;
    }
    if (clampedViewIndex === 0) {
      return null;
    }
    const move = history[clampedViewIndex - 1];
    return move ? { from: move.from, to: move.to } : null;
  }, [clampedViewIndex, coach.linePreview, history, lessonPreviewFen]);

  const {
    checkedKingSquare,
    capturedPieces,
    displayedCheckmateWinner,
    isDisplayedDraw,
  } = useMemo<{
    checkedKingSquare: Square | null;
    capturedPieces: CapturedPiecesState;
    displayedCheckmateWinner: Color | null;
    isDisplayedDraw: boolean;
  }>(() => {
    const viewedChess = new Chess(displayedFen);

    const byWhite: PieceSymbol[] = [];
    const byBlack: PieceSymbol[] = [];

    for (let i = 0; i < clampedViewIndex; i += 1) {
      const move = history[i];
      if (!move?.captured) continue;
      if (move.color === 'w') {
        byWhite.push(move.captured);
      } else {
        byBlack.push(move.captured);
      }
    }

    const checkmateWinner: Color | null = viewedChess.isCheckmate()
      ? viewedChess.turn() === 'w'
        ? 'b'
        : 'w'
      : null;

    return {
      checkedKingSquare: findCheckedKingSquare(viewedChess),
      capturedPieces: {
        byWhite: sortCaptured(byWhite),
        byBlack: sortCaptured(byBlack),
        materialAdvantage: getBoardMaterialAdvantage(viewedChess),
      },
      displayedCheckmateWinner: checkmateWinner,
      isDisplayedDraw: viewedChess.isDraw(),
    };
  }, [clampedViewIndex, displayedFen, history]);

  const isEngineAvailable = engineStatus !== 'error';
  const isPlayerTurn = !isEngineAvailable || turn === playerColor;
  const canPlayerMove = practiceSession
    ? practiceSession.status === 'prompt' &&
      !pendingPromotion &&
      turn === playerColor &&
      (engineStatus === 'ready' || engineStatus === 'error')
    : activeSavedGameId === null &&
      isLive &&
      !lessonPreviewFen &&
      !coach.linePreview &&
      !coach.activeWarning &&
      !gameStatus.isGameOver &&
      !pendingPromotion &&
      !isNewGameDialogOpen &&
      !engine.isThinking &&
      isPlayerTurn &&
      (engineStatus === 'ready' || engineStatus === 'error');

  const legalTargets = useMemo<LegalTarget[]>(() => {
    if (!canPlayerMove || !selectedSquare) {
      return [];
    }

    const liveChess = new Chess(liveFen);
    const moves = liveChess.moves({
      square: selectedSquare,
      verbose: true,
    });

    const seen = new Map<Square, LegalTarget>();
    for (const move of moves) {
      if (!seen.has(move.to)) {
        seen.set(move.to, {
          square: move.to,
          isCapture: move.isCapture(),
        });
      }
    }

    return Array.from(seen.values());
  }, [canPlayerMove, liveFen, selectedSquare]);

  // Determine which player move's classification badge to show on the board.
  const { boardBadgeSquare, boardBadgeRecord } = useMemo<{
    boardBadgeSquare: Square | null;
    boardBadgeRecord: ClassifiedMoveRecord | null;
  }>(() => {
    if (clampedViewIndex === 0 || coach.linePreview || lessonPreviewFen) {
      return {
        boardBadgeSquare: null,
        boardBadgeRecord: null,
      };
    }

    let latestPlayerMoveUpToView: MoveRecord | null = null;
    for (let i = clampedViewIndex - 1; i >= 0; i -= 1) {
      if (history[i]?.color === playerColor) {
        latestPlayerMoveUpToView = history[i];
        break;
      }
    }

    const viewedMove = history[clampedViewIndex - 1] ?? null;
    const badgeTargetMove = isLive
      ? latestPlayerMoveUpToView
      : viewedMove?.color === playerColor
        ? viewedMove
        : null;

    const badgeRecord = badgeTargetMove
      ? (analysis.recordsByPly[badgeTargetMove.ply] ?? null)
      : null;

    return {
      boardBadgeSquare:
        badgeRecord && badgeTargetMove ? badgeTargetMove.to : null,
      boardBadgeRecord: badgeRecord,
    };
  }, [
    analysis.recordsByPly,
    clampedViewIndex,
    coach.linePreview,
    history,
    isLive,
    lessonPreviewFen,
    playerColor,
  ]);

  const makeMove = useCallback(
    (
      from: Square,
      to: Square,
      promotion?: PromotionPiece,
      options?: { isPlayerMove?: boolean },
    ): Move | null => {
      const chess = getChess();
      if (chess.isGameOver()) {
        return null;
      }

      try {
        const executed = chess.move({ from, to, promotion });

        // Sound priority: game-over sound replaces move/capture, check, and rank sounds.
        if (chess.isGameOver()) {
          if (rankSoundTimerRef.current !== null) {
            window.clearTimeout(rankSoundTimerRef.current);
            rankSoundTimerRef.current = null;
          }
          if (chess.isCheckmate()) {
            const winner = executed.color;
            playSound(
              winner === playerColorRef.current ? 'win' : 'loss',
              soundSettingsRef.current,
              isMutedRef.current,
            );
          } else {
            playSound('draw', soundSettingsRef.current, isMutedRef.current);
          }
          setIsGameOverDismissed(false);
        } else {
          playSound(
            executed.isCapture()
              ? 'capture'
              : executed.isKingsideCastle() || executed.isQueensideCastle()
                ? 'castle'
                : 'move',
            soundSettingsRef.current,
            isMutedRef.current,
          );
          // Urgent check alert when the player is put in check.
          if (chess.isCheck() && chess.turn() === playerColorRef.current) {
            playSound('check', soundSettingsRef.current, isMutedRef.current);
          }
        }

        const nextSnapshot = createSnapshot(chess);
        setSnapshot(nextSnapshot);
        setViewIndex(nextSnapshot.history.length);
        setSelectedSquare(null);
        setPendingPromotion(null);

        if (options?.isPlayerMove) {
          lastPlayerMoveTimeRef.current = performance.now();
          stopLesson();
          if (practiceSession) {
            practicePositionPlyRef.current = nextSnapshot.history.length;
            setPracticeSession((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'analyzing',
                    lastAttemptSan: executed.san,
                    lastAttemptClass: null,
                  }
                : null,
            );
          }
          enqueueMove({
            ply: nextSnapshot.history.length,
            san: executed.san,
            uci: `${executed.from}${executed.to}${executed.promotion ?? ''}`,
            color: executed.color,
            fenBefore: executed.before,
            fenAfter: executed.after,
            skipOpeningLeniency:
              practiceSession !== null || startingFenRef.current !== DEFAULT_POSITION,
            drewByRepetition: chess.isThreefoldRepetition(),
          });
        }

        return executed;
      } catch {
        return null;
      }
    },
    [enqueueMove, getChess, practiceSession, stopLesson],
  );

  // Trigger opponent engine move automatically when it is the engine's turn.
  // When Coach is ON, pauses while a live warning (or pending classification for
  // that warning) is active so the player can take back, view a hint, or continue.
  useEffect(() => {
    if (
      engineStatus !== 'ready' ||
      gameStatus.isGameOver ||
      isNewGameDialogOpen ||
      practiceSession !== null ||
      activeSavedGameId !== null ||
      turn === playerColor ||
      shouldPauseOpponentEngine
    ) {
      return;
    }

    let cancelled = false;

    void requestBestMove(liveFen).then((uci) => {
      if (cancelled || !uci || uci.length < 4) {
        return;
      }
      if (holdEngineMovesRef.current) {
        heldEngineMoveRef.current = { fen: liveFen, uci };
        return;
      }
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promotion =
        uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined;
      makeMove(from, to, promotion, { isPlayerMove: false });
    });

    return () => {
      cancelled = true;
      cancelMoveSearch();
    };
  }, [
    cancelMoveSearch,
    engineStatus,
    gameStatus.isGameOver,
    isNewGameDialogOpen,
    liveFen,
    makeMove,
    playerColor,
    practiceSession,
    activeSavedGameId,
    requestBestMove,
    shouldPauseOpponentEngine,
    turn,
  ]);

  // A restored game brings its move ratings back, and any that were still
  // being worked out when the page closed are worked out now.
  const restoredRatingsRef = useRef(false);
  useEffect(() => {
    if (!restored || restoredRatingsRef.current) return;
    restoredRatingsRef.current = true;
    const { records, playerColor: color, startFen } = restored.saved;
    loadStoredRecords(records);
    const rated = new Set(records.map((record) => record.ply));
    restored.chess.history({ verbose: true }).forEach((move, index) => {
      if (move.color !== color || rated.has(index + 1)) return;
      enqueueMove({
        ply: index + 1,
        san: move.san,
        uci: move.lan,
        color: move.color,
        fenBefore: move.before,
        fenAfter: move.after,
        skipOpeningLeniency: startFen !== DEFAULT_POSITION,
      });
    });
  }, [enqueueMove, loadStoredRecords, restored]);

  // Save the game in progress after every move, so a refresh can't lose it.
  const isGameInProgress =
    !gameStatus.isGameOver &&
    activeSavedGameId === null &&
    practiceSession === null &&
    history.length > 0;
  useEffect(() => {
    saveLiveGame(
      isGameInProgress
        ? {
            version: 1,
            id: (liveGameIdRef.current ||= createSavedGameId()),
            startedAt: (liveGameStartedAtRef.current ||= new Date().toISOString()),
            startFen: startingFen,
            moves: history.map((move) => `${move.from}${move.to}${move.promotion ?? ''}`),
            playerColor,
            botRating,
            allowTakeBacks,
            takeBacks: coach.stats.takeBacks,
            records: Object.values(analysis.recordsByPly),
          }
        : null,
    );
  }, [
    allowTakeBacks,
    analysis.recordsByPly,
    botRating,
    coach.stats.takeBacks,
    history,
    isGameInProgress,
    playerColor,
    startingFen,
  ]);

  // Auto-save finished live games to History (and update as final move classifications settle)
  useEffect(() => {
    if (
      !gameStatus.isGameOver ||
      activeSavedGameId !== null ||
      practiceSession !== null
    ) {
      return;
    }
    if (history.length === 0 && resignedBy === null) {
      return;
    }

    const playerRecords = Object.values(analysis.recordsByPly)
      .filter((r) => r.color === playerColor)
      .sort((a, b) => a.ply - b.ply);

    let result: SavedGameResult = 'draw';
    if (gameStatus.winner === playerColor) {
      result = 'win';
    } else if (gameStatus.winner !== null) {
      result = 'loss';
    }

    let blunders = 0;
    let mistakes = 0;
    let inaccuracies = 0;
    for (const rec of playerRecords) {
      if (rec.class === 'blunder') blunders += 1;
      else if (rec.class === 'mistake') mistakes += 1;
      else if (rec.class === 'inaccuracy') inaccuracies += 1;
    }

    if (!liveGameIdRef.current) {
      liveGameIdRef.current = createSavedGameId();
    }
    if (!liveGameStartedAtRef.current) {
      liveGameStartedAtRef.current = new Date().toISOString();
    }

    const isCustomStart = startingFen !== DEFAULT_POSITION;
    const saved: SavedGame = {
      id: liveGameIdRef.current,
      dateIso: liveGameStartedAtRef.current,
      title: '',
      pgn,
      finalFen: liveFen,
      ...(isCustomStart ? { startFen: startingFen } : {}),
      customBotRating: botRating,
      playerColor,
      skillLevel: legacyLevelForRating(botRating),
      mode: isCustomStart
        ? 'custom-bot'
        : coach.settings.enabled
          ? 'coach'
          : 'review',
      result,
      outcome: gameStatus.outcome,
      resultMessage: gameStatus.message,
      moveCount: Math.ceil(history.length / 2),
      opening: isCustomStart
        ? 'Custom position'
        : detectOpeningName(history.map((m) => m.san)),
      accuracy: computeAverageAccuracy(playerRecords),
      blunders,
      mistakes,
      inaccuracies,
      takeBacks: coach.stats.takeBacks,
      moveRecords: playerRecords,
    };

    saveGame(saved);
  }, [
    activeSavedGameId,
    analysis.recordsByPly,
    coach.settings.enabled,
    coach.stats.takeBacks,
    botRating,
    gameStatus.isGameOver,
    gameStatus.message,
    gameStatus.outcome,
    gameStatus.winner,
    history,
    liveFen,
    pgn,
    playerColor,
    practiceSession,
    resignedBy,
    saveGame,
    startingFen,
  ]);

  // Persist analysis updates when "Analyze now" runs on an older saved game
  useEffect(() => {
    if (!activeSavedGameId) return;
    const playerRecords = Object.values(analysis.recordsByPly)
      .filter((r) => r.color === playerColor)
      .sort((a, b) => a.ply - b.ply);
    if (playerRecords.length === 0) return;
    updateGameAnalysis(
      activeSavedGameId,
      playerRecords,
      computeAverageAccuracy(playerRecords),
    );
  }, [activeSavedGameId, analysis.recordsByPly, playerColor, updateGameAnalysis]);

  // Evaluate player's attempt in Practice mode ("Retry from here")
  useEffect(() => {
    if (!practiceSession || practiceSession.status !== 'analyzing') return;
    const targetPly = practicePositionPlyRef.current;
    if (history.length !== targetPly || targetPly <= 0) return;

    const record = analysis.recordsByPly[targetPly];
    if (!record) return;

    const currentPos = practiceSession.positions[practiceSession.index];
    if (!currentPos) return;

    // The engine can rate the same move a little differently the second time.
    // The move being practised away from never counts as the answer.
    const isSolved = isGoodOrBetter(record.class) && record.san !== currentPos.playedSan;

    if (isSolved) {
      markPracticeSolved(currentPos.fen, record.san);
    }

    const timer = window.setTimeout(() => {
      setPracticeSession((prev) => {
        if (!prev) return null;
        const nextPositions = prev.positions.map((pos, idx) =>
          idx === prev.index && isSolved
            ? { ...pos, solved: true, solvedAt: new Date().toISOString() }
            : pos,
        );
        return {
          ...prev,
          positions: nextPositions,
          status: isSolved ? 'solved' : 'retry',
          lastAttemptSan: record.san,
          lastAttemptClass: record.class,
        };
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [analysis.recordsByPly, history.length, markPracticeSolved, practiceSession]);

  // Cancel any running play search immediately when game ends.
  useEffect(() => {
    if (gameStatus.isGameOver) {
      cancelMoveSearch();
    }
  }, [cancelMoveSearch, gameStatus.isGameOver]);

  // Play distinct classification-rank sound ~120ms after the player's piece move sound.
  // Never overlaps with a game-over sound.
  useEffect(() => {
    if (history.length === 0) {
      return;
    }

    let latestPlayerPly = 0;
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i]?.color === playerColor) {
        latestPlayerPly = history[i].ply;
        break;
      }
    }

    if (
      latestPlayerPly <= 0 ||
      latestPlayerPly <= lastSoundedRankPlyRef.current
    ) {
      return;
    }

    const record = analysis.recordsByPly[latestPlayerPly];
    if (!record) {
      return;
    }

    lastSoundedRankPlyRef.current = latestPlayerPly;

    if (gameStatus.isGameOver) {
      return;
    }

    const elapsed = performance.now() - lastPlayerMoveTimeRef.current;
    const delayMs = Math.max(0, RANK_SOUND_DELAY_MS - elapsed);

    if (rankSoundTimerRef.current !== null) {
      window.clearTimeout(rankSoundTimerRef.current);
    }

    rankSoundTimerRef.current = window.setTimeout(() => {
      rankSoundTimerRef.current = null;
      playSound(record.class, soundSettingsRef.current, isMutedRef.current);
    }, delayMs);
  }, [analysis.recordsByPly, gameStatus.isGameOver, history, playerColor]);

  // Keep Eval Bar synchronized with the displayed position using the shared cache.
  useEffect(() => {
    if (engineStatus !== 'ready' || coach.linePreview || lessonPreviewFen) {
      return;
    }

    if (displayedCheckmateWinner) {
      setFixedEvaluation({ cp: null, mate: 0 });
      return;
    }

    if (isDisplayedDraw) {
      setFixedEvaluation({ cp: 0, mate: null });
      return;
    }

    const coachDrivesLiveTurn =
      coach.settings.enabled &&
      isLive &&
      !gameStatus.isGameOver &&
      !isNewGameDialogOpen &&
      turn === playerColor;

    if (coachDrivesLiveTurn) {
      syncDisplayedEvalFen(displayedFen);
      return;
    }

    if (displayedFen === DEFAULT_POSITION) {
      setFixedEvaluation({ cp: 0, mate: null });
      if (isLive && !isNewGameDialogOpen && turn === playerColor) {
        evaluatePosition(DEFAULT_POSITION, 3);
      }
      return;
    }

    const shouldPreCacheMultiPV =
      isLive && !gameStatus.isGameOver && turn === playerColor;
    evaluatePosition(displayedFen, shouldPreCacheMultiPV ? 3 : 1);
  }, [
    coach.linePreview,
    coach.settings.enabled,
    displayedCheckmateWinner,
    displayedFen,
    engineStatus,
    evaluatePosition,
    gameStatus.isGameOver,
    isDisplayedDraw,
    isLive,
    isNewGameDialogOpen,
    lessonPreviewFen,
    playerColor,
    setFixedEvaluation,
    syncDisplayedEvalFen,
    turn,
  ]);

  const attemptUserMove = useCallback(
    (from: Square, to: Square): boolean => {
      const chess = getChess();
      if (chess.isGameOver()) {
        return false;
      }

      const candidates = chess
        .moves({ square: from, verbose: true })
        .filter((move) => move.to === to);

      if (candidates.length === 0) {
        return false;
      }

      if (candidates.some((move) => move.isPromotion())) {
        setSelectedSquare(null);
        setPendingPromotion({
          from,
          to,
          color: chess.turn(),
        });
        return false;
      }

      return makeMove(from, to, undefined, { isPlayerMove: true }) !== null;
    },
    [getChess, makeMove],
  );

  const handlePieceDrop = useCallback(
    (sourceSquare: Square, targetSquare: Square | null): boolean => {
      if (!canPlayerMove || !targetSquare) {
        return false;
      }
      if (sourceSquare === targetSquare) {
        return false;
      }
      const moved = attemptUserMove(sourceSquare, targetSquare);
      if (!moved) {
        setSelectedSquare(null);
      }
      return moved;
    },
    [attemptUserMove, canPlayerMove],
  );

  const handlePieceDragStart = useCallback(
    (square: Square | null) => {
      if (!canPlayerMove || !square) {
        return;
      }
      const chess = getChess();
      const piece = chess.get(square);
      if (piece && piece.color === chess.turn()) {
        setSelectedSquare(square);
      }
    },
    [canPlayerMove, getChess],
  );

  const handleSquareClick = useCallback(
    (square: Square) => {
      if (!canPlayerMove) {
        return;
      }

      const chess = getChess();

      if (selectedSquare) {
        if (square === selectedSquare) {
          setSelectedSquare(null);
          return;
        }

        const isLegalTarget = legalTargets.some(
          (target) => target.square === square,
        );
        if (isLegalTarget) {
          attemptUserMove(selectedSquare, square);
          return;
        }

        const clickedPiece = chess.get(square);
        if (clickedPiece && clickedPiece.color === chess.turn()) {
          setSelectedSquare(square);
          return;
        }

        setSelectedSquare(null);
        return;
      }

      const clickedPiece = chess.get(square);
      if (clickedPiece && clickedPiece.color === chess.turn()) {
        setSelectedSquare(square);
      }
    },
    [attemptUserMove, canPlayerMove, getChess, legalTargets, selectedSquare],
  );

  const canDragPiece = useCallback(
    (square: Square | null): boolean => {
      if (!canPlayerMove || !square) {
        return false;
      }
      const chess = getChess();
      const piece = chess.get(square);
      return Boolean(piece && piece.color === chess.turn());
    },
    [canPlayerMove, getChess],
  );

  const confirmPromotion = useCallback(
    (piece: PromotionPiece) => {
      if (!pendingPromotion) {
        return;
      }
      makeMove(pendingPromotion.from, pendingPromotion.to, piece, {
        isPlayerMove: true,
      });
    },
    [makeMove, pendingPromotion],
  );

  const cancelPromotion = useCallback(() => {
    setPendingPromotion(null);
  }, []);

  const openNewGameDialog = useCallback(() => {
    cancelMoveSearch();
    stopLesson();
    exitLinePreview();
    setSelectedSquare(null);
    setPendingPromotion(null);
    setIsNewGameDialogOpen(true);
  }, [cancelMoveSearch, exitLinePreview, stopLesson]);

  const closeNewGameDialog = useCallback(() => {
    setHasChosenInitialSide(true);
    setIsNewGameDialogOpen(false);
  }, []);

  const startNewGame = useCallback(
    (
      color: Color,
      customFen?: string,
      customOpts?: {
        botRating?: number;
        coachMode?: boolean;
        allowTakeBacks?: boolean;
      },
    ) => {
      const hadPriorActivity =
        history.length > 0 ||
        activeSavedGameId !== null ||
        practiceSession !== null;
      cancelAll();
      resetAnalysis();
      resetCoachForNewGame();
      if (hadPriorActivity) {
        restartWorkers();
      }
      if (rankSoundTimerRef.current !== null) {
        window.clearTimeout(rankSoundTimerRef.current);
        rankSoundTimerRef.current = null;
      }
      lastSoundedRankPlyRef.current = 0;
      liveGameIdRef.current = createSavedGameId();
      liveGameStartedAtRef.current = new Date().toISOString();
      practicePositionPlyRef.current = 0;
      heldEngineMoveRef.current = null;
      const chess = getChess();
      if (customFen && customFen.trim()) {
        const checked = isPlayable(customFen.trim());
        const fenToLoad = checked.playable
          ? (checked.normalizedFen ?? customFen.trim())
          : null;
        if (fenToLoad) {
          try {
            chess.load(fenToLoad);
            chess.setHeader('SetUp', '1');
            chess.setHeader('FEN', fenToLoad);
            setStartingFen(fenToLoad);
          } catch {
            chess.reset();
            setStartingFen(DEFAULT_POSITION);
          }
        } else {
          chess.reset();
          setStartingFen(DEFAULT_POSITION);
        }
      } else {
        chess.reset();
        setStartingFen(DEFAULT_POSITION);
      }

      if (typeof customOpts?.botRating === 'number') {
        setBotRating(customOpts.botRating);
      }
      if (typeof customOpts?.coachMode === 'boolean') {
        coach.updateSettings({ enabled: customOpts.coachMode });
      }
      setAllowTakeBacks(customOpts?.allowTakeBacks ?? true);

      setSnapshot(createSnapshot(chess));
      setPlayerColor(color);
      setBoardOrientation(color === 'w' ? 'white' : 'black');
      setResignedBy(null);
      setActiveSavedGameId(null);
      setPracticeSession(null);
      setIsGameOverDismissed(false);
      setViewIndex(0);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHasChosenInitialSide(true);
      setIsNewGameDialogOpen(false);
      setFixedEvaluation({ cp: 0, mate: null });
    },
    [
      activeSavedGameId,
      cancelAll,
      coach,
      setBotRating,
      getChess,
      history.length,
      practiceSession,
      resetAnalysis,
      resetCoachForNewGame,
      restartWorkers,
      setFixedEvaluation,
    ],
  );

  const loadSavedGameForReview = useCallback(
    (savedGame: SavedGame) => {
      cancelAll();
      resetCoachForNewGame();
      setPracticeSession(null);
      practicePositionPlyRef.current = 0;

      heldEngineMoveRef.current = null;
      const chess = getChess();
      chess.reset();
      let loaded = false;
      if (savedGame.pgn.trim()) {
        try {
          chess.loadPgn(savedGame.pgn);
          loaded = true;
        } catch {
          loaded = false;
        }
      }
      if (!loaded && savedGame.finalFen) {
        try {
          chess.load(savedGame.finalFen);
        } catch {
          chess.reset();
        }
      }

      const nextSnap = createSnapshot(chess);
      loadStoredRecords(savedGame.moveRecords);
      setStartingFen(savedGame.startFen ?? DEFAULT_POSITION);
      setSnapshot(nextSnap);
      setPlayerColor(savedGame.playerColor);
      setBoardOrientation(savedGame.playerColor === 'w' ? 'white' : 'black');
      setResignedBy(
        savedGame.outcome === 'resigned' ? savedGame.playerColor : null,
      );
      setActiveSavedGameId(savedGame.id);
      setIsGameOverDismissed(true);
      setHasChosenInitialSide(true);
      setIsNewGameDialogOpen(false);
      setViewIndex(nextSnap.history.length);
      setSelectedSquare(null);
      setPendingPromotion(null);
      lastSoundedRankPlyRef.current = nextSnap.history.length;
    },
    [cancelAll, getChess, loadStoredRecords, resetCoachForNewGame],
  );

  const analyzeSavedGame = useCallback(
    (savedGame: SavedGame) => {
      loadSavedGameForReview(savedGame);
      const chess = getChess();
      const verbose = chess.history({ verbose: true });
      verbose.forEach((move, idx) => {
        if (move.color !== savedGame.playerColor) return;
        enqueueMove({
          ply: idx + 1,
          san: move.san,
          uci: `${move.from}${move.to}${move.promotion ?? ''}`,
          color: move.color,
          fenBefore: move.before,
          fenAfter: move.after,
          skipOpeningLeniency: verbose[0].before !== DEFAULT_POSITION,
          drewByRepetition: idx === verbose.length - 1 && chess.isThreefoldRepetition(),
        });
      });
    },
    [enqueueMove, getChess, loadSavedGameForReview],
  );

  const loadPracticeAt = useCallback(
    (positions: PracticePosition[], index: number) => {
      const pos = positions[index];
      if (!pos) return;
      cancelAll();
      resetAnalysis();
      resetCoachForNewGame();
      practicePositionPlyRef.current = 0;
      lastSoundedRankPlyRef.current = 0;

      const chess = getChess();
      try {
        chess.load(pos.fen);
      } catch {
        chess.reset();
      }
      const nextSnap = createSnapshot(chess);
      setStartingFen(chess.fen());
      setSnapshot(nextSnap);
      setPlayerColor(pos.playerColor);
      setBoardOrientation(pos.playerColor === 'w' ? 'white' : 'black');
      setResignedBy(null);
      setActiveSavedGameId(null);
      setIsGameOverDismissed(true);
      setHasChosenInitialSide(true);
      setIsNewGameDialogOpen(false);
      setViewIndex(0);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setPracticeSession({
        positions,
        index,
        status: 'prompt',
        lastAttemptSan: null,
        lastAttemptClass: null,
        showAnswer: false,
      });
    },
    [cancelAll, getChess, resetAnalysis, resetCoachForNewGame],
  );

  const startPracticeSession = useCallback(
    (positions: PracticePosition[]) => {
      if (positions.length === 0) return;
      loadPracticeAt(positions, 0);
    },
    [loadPracticeAt],
  );

  const retryPracticePosition = useCallback(() => {
    if (!practiceSession) return;
    loadPracticeAt(practiceSession.positions, practiceSession.index);
  }, [loadPracticeAt, practiceSession]);

  const nextPracticePosition = useCallback(() => {
    if (!practiceSession) return;
    const nextIdx = Math.min(
      practiceSession.positions.length - 1,
      practiceSession.index + 1,
    );
    loadPracticeAt(practiceSession.positions, nextIdx);
  }, [loadPracticeAt, practiceSession]);

  const prevPracticePosition = useCallback(() => {
    if (!practiceSession) return;
    const prevIdx = Math.max(0, practiceSession.index - 1);
    loadPracticeAt(practiceSession.positions, prevIdx);
  }, [loadPracticeAt, practiceSession]);

  const revealPracticeAnswer = useCallback(() => {
    setPracticeSession((prev) => (prev ? { ...prev, showAnswer: true } : null));
  }, []);

  const exitPracticeSession = useCallback(() => {
    startNewGame('w');
  }, [startNewGame]);

  const canUndo = useMemo(() => {
    if (!allowTakeBacks) {
      return false;
    }
    if (resignedBy !== null) {
      return false;
    }
    if (!isEngineAvailable) {
      return history.length > 0;
    }
    if (engine.isThinking || turn !== playerColor) {
      return history.length > 0 && turn !== playerColor;
    }
    return history.length >= 2;
  }, [
    allowTakeBacks,
    engine.isThinking,
    history.length,
    isEngineAvailable,
    playerColor,
    resignedBy,
    turn,
  ]);

  const undo = useCallback(() => {
    if (!canUndo) {
      return;
    }

    cancelMoveSearch();
    clearTransientOnUndo();
    const chess = getChess();
    const pliesToUndo =
      !isEngineAvailable || engine.isThinking || turn !== playerColor ? 1 : 2;

    let didUndo = false;
    for (let i = 0; i < pliesToUndo; i += 1) {
      if (chess.undo()) {
        didUndo = true;
      }
    }

    if (!didUndo) {
      return;
    }

    const nextSnapshot = createSnapshot(chess);
    if (rankSoundTimerRef.current !== null) {
      window.clearTimeout(rankSoundTimerRef.current);
      rankSoundTimerRef.current = null;
    }
    lastSoundedRankPlyRef.current = Math.min(
      lastSoundedRankPlyRef.current,
      nextSnapshot.history.length,
    );
    pruneAbovePly(nextSnapshot.history.length);
    setSnapshot(nextSnapshot);
    setIsGameOverDismissed(false);
    setViewIndex(nextSnapshot.history.length);
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [
    canUndo,
    cancelMoveSearch,
    clearTransientOnUndo,
    engine.isThinking,
    getChess,
    isEngineAvailable,
    playerColor,
    pruneAbovePly,
    turn,
  ]);

  const takeBackFromWarning = useCallback(() => {
    if (!coach.activeWarning) {
      return;
    }

    cancelMoveSearch();
    recordTakeBack();
    const chess = getChess();
    const undone = chess.undo();
    if (!undone) {
      return;
    }

    const nextSnapshot = createSnapshot(chess);
    if (rankSoundTimerRef.current !== null) {
      window.clearTimeout(rankSoundTimerRef.current);
      rankSoundTimerRef.current = null;
    }
    lastSoundedRankPlyRef.current = Math.min(
      lastSoundedRankPlyRef.current,
      nextSnapshot.history.length,
    );
    pruneAbovePly(nextSnapshot.history.length);
    setSnapshot(nextSnapshot);
    setIsGameOverDismissed(false);
    setViewIndex(nextSnapshot.history.length);
    setSelectedSquare(null);
    setPendingPromotion(null);
  }, [
    cancelMoveSearch,
    coach.activeWarning,
    getChess,
    pruneAbovePly,
    recordTakeBack,
  ]);

  const resign = useCallback(() => {
    if (gameStatus.isGameOver) {
      return;
    }
    heldEngineMoveRef.current = null;
    cancelAll();
    stopLesson();
    exitLinePreview();
    if (rankSoundTimerRef.current !== null) {
      window.clearTimeout(rankSoundTimerRef.current);
      rankSoundTimerRef.current = null;
    }
    playSound('loss', soundSettingsRef.current, isMutedRef.current);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setResignedBy(playerColor);
    setIsGameOverDismissed(false);
  }, [cancelAll, exitLinePreview, gameStatus.isGameOver, playerColor, stopLesson]);

  const setHoldEngineMoves = useCallback(
    (held: boolean) => {
      holdEngineMovesRef.current = held;
      if (!held && heldEngineMoveRef.current) {
        const pending = heldEngineMoveRef.current;
        heldEngineMoveRef.current = null;
        const chess = getChess();
        if (!chess.isGameOver() && chess.fen() === pending.fen) {
          const from = pending.uci.slice(0, 2) as Square;
          const to = pending.uci.slice(2, 4) as Square;
          const promotion =
            pending.uci.length >= 5
              ? (pending.uci[4] as PromotionPiece)
              : undefined;
          makeMove(from, to, promotion, { isPlayerMove: false });
        }
      }
    },
    [getChess, makeMove],
  );

  const dismissGameOverOverlay = useCallback(() => {
    setIsGameOverDismissed(true);
  }, []);

  const previewSound = useCallback((event: AnySoundEvent) => {
    playSound(event, soundSettingsRef.current, isMutedRef.current);
  }, []);

  const flipBoard = useCallback(() => {
    setBoardOrientation((prev) => (prev === 'white' ? 'black' : 'white'));
  }, []);

  const toggleEvalBar = useCallback(() => {
    setShowEvalBar((prev) => !prev);
  }, []);

  const goToMove = useCallback(
    (ply: number) => {
      stopLesson();
      exitLinePreview();
      const clamped = Math.min(Math.max(ply, 0), history.length);
      setViewIndex(clamped);
      setSelectedSquare(null);
    },
    [exitLinePreview, history.length, stopLesson],
  );

  const stepBack = useCallback(() => {
    stopLesson();
    exitLinePreview();
    setViewIndex((prev) => Math.max(0, prev - 1));
    setSelectedSquare(null);
  }, [exitLinePreview, stopLesson]);

  const stepForward = useCallback(() => {
    stopLesson();
    exitLinePreview();
    setViewIndex((prev) => Math.min(history.length, prev + 1));
    setSelectedSquare(null);
  }, [exitLinePreview, history.length, stopLesson]);

  const goToLive = useCallback(() => {
    stopLesson();
    exitLinePreview();
    setViewIndex(history.length);
    setSelectedSquare(null);
  }, [exitLinePreview, history.length, stopLesson]);

  const toggleMute = useCallback(() => {
    updateSoundSettings({ muted: !soundSettingsRef.current.muted });
  }, [updateSoundSettings]);

  return {
    // Core chess state
    startingFen,
    isCustomStart: startingFen !== DEFAULT_POSITION,
    fen: liveFen,
    displayedFen,
    pgn,
    turn,
    playerColor,
    engineColor: (playerColor === 'w' ? 'b' : 'w') as Color,
    history,
    movePairs,
    viewIndex: clampedViewIndex,
    isLive,
    lastMove,
    checkedKingSquare,
    selectedSquare,
    legalTargets,
    pendingPromotion,
    gameStatus,
    capturedPieces,
    boardOrientation,
    isMuted,
    soundSettings,
    updateSoundSettings,
    toggleRankSound,
    previewSound,
    showGameOverOverlay:
      gameStatus.isGameOver && !isGameOverDismissed && practiceSession === null,
    dismissGameOverOverlay,
    canPlayerMove,
    canUndo: practiceSession ? false : activeSavedGameId ? false : canUndo,
    canResign:
      !gameStatus.isGameOver && !practiceSession && !activeSavedGameId,

    // History, Review & Practice
    gameHistory,
    activeSavedGameId,
    loadSavedGameForReview,
    analyzeSavedGame,
    practiceSession,
    startPracticeSession,
    retryPracticePosition,
    nextPracticePosition,
    prevPracticePosition,
    revealPracticeAnswer,
    exitPracticeSession,

    // Engine state & controls
    engineStatus: engine.status,
    engineError: engine.error,
    isEngineThinking: engine.isThinking,
    botRating,
    setBotRating: chooseBotRating,
    evaluation: engine.evaluation,
    displayedCheckmateWinner,
    showEvalBar,
    toggleEvalBar,

    // Move classification state
    moveRecordsByPly: analysis.recordsByPly,
    unclassifiedPlies: analysis.unclassifiedPlies,
    boardBadgeSquare,
    boardBadgeRecord,

    // Coach state & actions
    coach,
    takeBackFromWarning,

    // New game dialog state
    isNewGameDialogOpen,
    canDismissNewGameDialog: hasChosenInitialSide,
    openNewGameDialog,
    closeNewGameDialog,
    startNewGame,

    // Game actions
    makeMove,
    handlePieceDrop,
    handlePieceDragStart,
    handleSquareClick,
    canDragPiece,
    confirmPromotion,
    cancelPromotion,
    undo,
    resign,
    setHoldEngineMoves,
    flipBoard,
    goToMove,
    stepBack,
    stepForward,
    goToLive,
    toggleMute,
  };
}
