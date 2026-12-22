import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Chess,
  DEFAULT_POSITION,
  type Color,
  type Move,
  type PieceSymbol,
  type Square,
} from 'chess.js';
import { classifyMove, scoreToCp } from '../analysis/classify';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import { endedByRepetition } from '../analysis/repetition';
import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { buildBestMoveAdvice } from '../coach/explain';
import type { LessonArrow, LessonStep } from '../coach/lessons';
import { PIECE_NAMES } from '../coach/patterns';
import { buildNullMoveFen } from '../coach/threats';
import { loadCoachSettings } from '../coach/types';
import type { LinePreviewState } from '../coach/useCoach';
import { Board } from '../components/Board';
import {
  BotSetupDialog,
  type CustomBotGameSetup,
} from '../components/BotSetupDialog';
import { EvalBar } from '../components/EvalBar';
import { Icon } from '../components/Icons';
import { LinePreview } from '../components/LinePreview';
import { PromotionDialog } from '../components/PromotionDialog';
import { ScreenHeader } from '../components/ScreenHeader';
import { addSavedPosition } from '../editor/positions';
import { isPlayable } from '../editor/validate';
import { Engine } from '../engine/Engine';
import {
  toWhitePerspective,
  type AnalysisLine,
  type EngineEvaluation,
} from '../engine/types';
import type {
  BoardOrientation,
  GameOutcome,
  LastMove,
  LegalTarget,
  PendingPromotion,
  PromotionPiece,
} from '../game/types';
import {
  createSavedGameId,
  upsertSavedGame,
  type SavedGame,
  type SavedGameResult,
} from '../history/storage';
import type { UiTheme } from '../hooks/useAppearance';
import { useSoundSettings } from '../hooks/useSoundSettings';
import { playSound } from '../utils/sounds';

interface SandboxScreenProps {
  startFen: string;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenPuzzles: () => void;
  onEditPosition: (fen: string) => void;
  onContinueVsBot: (setup: CustomBotGameSetup) => void;
  onReviewGame: (game: SavedGame) => void;
  onGamesChanged: () => void;
}

interface SandboxMoveEntry {
  ply: number;
  moveNumber: number;
  color: Color;
  from: Square;
  to: Square;
  uci: string;
  san: string;
  fenBefore: string;
  fenAfter: string;
  isCapture: boolean;
}

interface SandboxBestMoveInfo {
  fen: string;
  san: string;
  from: Square;
  to: Square;
  pieceType: PieceSymbol;
  pieceColor: Color;
  evalText: string;
  reason: string;
  lineSan: string[];
  lineFens: string[];
}

interface SandboxIdeaItem {
  uci: string;
  san: string;
  from: Square;
  to: Square;
  sentence: string;
}

interface SandboxIdeasPanel {
  fen: string;
  kind: 'opponent' | 'mine' | 'in-check-replies';
  title: string;
  items: SandboxIdeaItem[];
}

function formatEvalWords(ev: EngineEvaluation): string {
  if (ev.mate !== null) {
    if (ev.mate === 0) return 'Checkmate on the board';
    return ev.mate > 0
      ? `White has forced mate in ${ev.mate}`
      : `Black has forced mate in ${Math.abs(ev.mate)}`;
  }
  const cp = ev.cp ?? 0;
  const abs = Math.abs(cp);
  if (abs < 40) return 'Position is roughly equal';
  const side = cp > 0 ? 'White' : 'Black';
  if (abs < 120) return `${side} is slightly better`;
  if (abs < 280) return `${side} has a clear advantage`;
  if (abs < 600) return `${side} is winning`;
  return `${side} has a decisive advantage`;
}

function formatEvalShort(ev: EngineEvaluation): string {
  if (ev.mate !== null) {
    if (ev.mate === 0) return '#';
    return `${ev.mate > 0 ? '+' : '-'}M${Math.abs(ev.mate)}`;
  }
  const pawns = (ev.cp ?? 0) / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function describeIdeaLine(
  fenForMover: string,
  line: AnalysisLine,
  isOpponentThreat: boolean,
): SandboxIdeaItem | null {
  const uci = line.move;
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promo = uci.length >= 5 ? (uci[4] as PieceSymbol) : undefined;

  try {
    const chess = new Chess(fenForMover);
    const mv = chess.move({ from, to, promotion: promo });
    if (!mv) return null;
    const prefix = isOpponentThreat ? 'Threatens' : 'Idea';

    let sentence = `${prefix}: ${mv.san} improves piece activity.`;
    if (line.mate !== null && line.mate > 0) {
      sentence = `${prefix} forced checkmate in ${line.mate} with ${mv.san}.`;
    } else if (chess.isCheckmate()) {
      sentence = `${prefix} immediate checkmate with ${mv.san}.`;
    } else if (mv.captured) {
      const targetName = PIECE_NAMES[mv.captured];
      sentence = isOpponentThreat
        ? `Threatens to capture your ${targetName} on ${mv.to} (${mv.san}).`
        : `Can win the ${targetName} on ${mv.to} with ${mv.san}.`;
    } else if (chess.isCheck()) {
      sentence = isOpponentThreat
        ? `Threatens a check with ${mv.san}.`
        : `Gives check with ${mv.san} to seize the initiative.`;
    } else if (mv.promotion) {
      sentence = `${prefix} pawn promotion with ${mv.san}.`;
    } else if (mv.san === 'O-O' || mv.san === 'O-O-O') {
      sentence = `${prefix}: castles (${mv.san}) for king safety.`;
    } else if (mv.piece === 'p') {
      sentence = `${prefix}: advances the pawn to ${mv.to} (${mv.san}).`;
    } else {
      sentence = `${prefix}: brings the ${PIECE_NAMES[mv.piece]} to ${mv.to} (${mv.san}).`;
    }

    return { uci, san: mv.san, from, to, sentence };
  } catch {
    return null;
  }
}

function getCheckedKingSquare(chess: Chess): Square | null {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p.type === 'k' && p.color === turn) return p.square;
    }
  }
  return null;
}

function getLegalTargets(chess: Chess, square: Square): LegalTarget[] {
  try {
    const moves = chess.moves({ square, verbose: true });
    const seen = new Set<string>();
    const out: LegalTarget[] = [];
    for (const m of moves) {
      if (seen.has(m.to)) continue;
      seen.add(m.to);
      out.push({
        square: m.to,
        isCapture: Boolean(m.captured) || m.flags.includes('e'),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function isPromotion(chess: Chess, from: Square, to: Square): boolean {
  const p = chess.get(from);
  if (!p || p.type !== 'p') return false;
  return (p.color === 'w' && to[1] === '8') || (p.color === 'b' && to[1] === '1');
}

function getGameEndState(chess: Chess): {
  isOver: boolean;
  outcome: GameOutcome;
  result: SavedGameResult;
  winner: Color | null;
  message: string;
} {
  const turn = chess.turn();
  if (chess.isCheckmate()) {
    const winner: Color = turn === 'w' ? 'b' : 'w';
    return {
      isOver: true,
      outcome: 'checkmate',
      result: winner === 'w' ? 'win' : 'loss',
      winner,
      message: `Checkmate. ${winner === 'w' ? 'White' : 'Black'} wins`,
    };
  }
  if (chess.isStalemate()) {
    return {
      isOver: true,
      outcome: 'stalemate',
      result: 'draw',
      winner: null,
      message: 'Draw by stalemate',
    };
  }
  if (chess.isInsufficientMaterial()) {
    return {
      isOver: true,
      outcome: 'draw_insufficient',
      result: 'draw',
      winner: null,
      message: 'Draw by insufficient material',
    };
  }
  if (chess.isThreefoldRepetition()) {
    return {
      isOver: true,
      outcome: 'draw_threefold',
      result: 'draw',
      winner: null,
      message: 'Draw by threefold repetition',
    };
  }
  if (chess.isDrawByFiftyMoves()) {
    return {
      isOver: true,
      outcome: 'draw_fifty_move',
      result: 'draw',
      winner: null,
      message: 'Draw by the 50-move rule',
    };
  }
  return {
    isOver: false,
    outcome: 'playing',
    result: 'draw',
    winner: null,
    message: `${turn === 'w' ? 'White' : 'Black'} to move${chess.inCheck() ? ' · Check' : ''}`,
  };
}

export default function SandboxScreen({
  startFen,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onOpenPuzzles,
  onEditPosition,
  onContinueVsBot,
  onReviewGame,
  onGamesChanged,
}: SandboxScreenProps) {
  const playableCheck = useMemo(() => isPlayable(startFen), [startFen]);
  const safeStartFen = playableCheck.normalizedFen ?? startFen;
  const initialStartMoveNum = useMemo(() => {
    const parts = safeStartFen.trim().split(/\s+/);
    const n = Number.parseInt(parts[5] ?? '1', 10);
    return Number.isFinite(n) && n >= 1 ? n : 1;
  }, [safeStartFen]);

  const { soundSettings } = useSoundSettings();
  const coachSettings = useMemo(() => loadCoachSettings(), []);

  // Move timeline (supports Undo + Redo + Reset)
  const [moves, setMoves] = useState<SandboxMoveEntry[]>([]);
  const [cursor, setCursor] = useState<number>(0); // 0 = startFen, N = after moves[N-1]
  const [orientation, setOrientation] = useState<BoardOrientation>(() =>
    safeStartFen.split(' ')[1] === 'b' ? 'black' : 'white',
  );
  const [autoFlip, setAutoFlip] = useState(false);
  const [rateMoves, setRateMoves] = useState(false);
  const [moveRecordsByPly, setMoveRecordsByPly] = useState<
    Record<number, ClassifiedMoveRecord>
  >({});

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);
  const [evaluation, setEvaluation] = useState<EngineEvaluation>({
    cp: 0,
    mate: null,
  });

  // Coach insights state
  const [bestMoveLoading, setBestMoveLoading] = useState(false);
  const [bestMoveInfo, setBestMoveInfo] = useState<SandboxBestMoveInfo | null>(
    null,
  );
  const [linePreview, setLinePreview] = useState<LinePreviewState | null>(null);
  const [ideasLoading, setIdeasLoading] = useState(false);
  const [ideasPanel, setIdeasPanel] = useState<SandboxIdeasPanel | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [botDialogOpen, setBotDialogOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'board' | 'tools'>('board');

  // Engine ref (lazy, destroyed on unmount)
  const engineRef = useRef<Engine | null>(null);
  const engineInitRef = useRef<Promise<Engine | null> | null>(null);
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const movesContainerRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState(460);
  const savedGameIdRef = useRef<string | null>(null);

  const currentFen = useMemo(() => {
    if (cursor === 0) return safeStartFen;
    return moves[cursor - 1]?.fenAfter ?? safeStartFen;
  }, [cursor, moves, safeStartFen]);

  const displayedFen = useMemo(() => {
    if (linePreview) {
      return linePreview.fens[linePreview.step] ?? currentFen;
    }
    return currentFen;
  }, [currentFen, linePreview]);

  const chess = useMemo(() => {
    try {
      return new Chess(currentFen);
    } catch {
      return new Chess();
    }
  }, [currentFen]);

  const gameEnd = useMemo(() => getGameEndState(chess), [chess]);
  const lastMove = useMemo<LastMove | null>(() => {
    if (cursor === 0) return null;
    const m = moves[cursor - 1];
    return m ? { from: m.from, to: m.to } : null;
  }, [cursor, moves]);

  const currentMoveRecord = useMemo(() => {
    if (!rateMoves || cursor === 0) return null;
    return moveRecordsByPly[cursor] ?? null;
  }, [cursor, moveRecordsByPly, rateMoves]);

  // Measure board stage dynamically for locked 100dvh desktop layout
  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const compute = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const availW = Math.max(200, stage.clientWidth - 34);
      if (vw < 600) {
        setBoardSizePx(Math.floor(Math.min(availW, Math.max(220, vh * 0.42))));
      } else if (vw < 900) {
        setBoardSizePx(Math.floor(Math.min(availW, Math.max(240, vh * 0.46))));
      } else {
        setBoardSizePx(Math.floor(Math.min(availW, Math.max(240, stage.clientHeight))));
      }
    };

    compute();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', compute);
      return () => window.removeEventListener('resize', compute);
    }
    const ro = new ResizeObserver(compute);
    ro.observe(stage);
    window.addEventListener('resize', compute);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', compute);
    };
  }, []);

  // Scroll only inside the moves container when cursor changes
  useEffect(() => {
    const el = movesContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [cursor]);

  // Destroy engine on unmount
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.destroy();
        engineRef.current = null;
      }
      engineInitRef.current = null;
    };
  }, []);

  const getLazyEngine = useCallback(async (): Promise<Engine | null> => {
    if (engineRef.current) return engineRef.current;
    if (engineInitRef.current) return engineInitRef.current;
    const p = (async () => {
      try {
        const eng = new Engine();
        await eng.init();
        engineRef.current = eng;
        return eng;
      } catch {
        engineInitRef.current = null;
        return null;
      }
    })();
    engineInitRef.current = p;
    return p;
  }, []);

  const analyzeFenLazy = useCallback(
    async (
      targetFen: string,
      depth: number,
      multiPV: number,
    ): Promise<AnalysisLine[] | null> => {
      const cached = getCachedFenAnalysis(targetFen, depth, multiPV);
      if (cached) return cached;
      const eng = await getLazyEngine();
      if (!eng) return null;
      try {
        const lines = await eng.analyze(targetFen, { depth, multiPV });
        if (lines && lines.length > 0) {
          setCachedFenAnalysis(targetFen, depth, multiPV, lines);
        }
        return lines;
      } catch {
        return null;
      }
    },
    [getLazyEngine],
  );

  // Live Eval Bar update for currentFen
  useEffect(() => {
    if (!playableCheck.playable || gameEnd.isOver) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const lines = await analyzeFenLazy(currentFen, 12, 1);
      if (cancelled || !lines || lines.length === 0) return;
      const top = lines[0];
      setEvaluation(
        toWhitePerspective({ cp: top.cp, mate: top.mate }, currentFen),
      );
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [analyzeFenLazy, currentFen, gameEnd.isOver, playableCheck.playable]);

  // Build SavedGame record for History / Review (Both sides, no accuracy)
  const buildSandboxSavedGame = useCallback((): SavedGame => {
    const activeMoves = moves.slice(0, cursor);
    const replay = new Chess(safeStartFen);
    replay.setHeader('SetUp', '1');
    replay.setHeader('FEN', safeStartFen);
    replay.setHeader('Event', 'Custom Position (Both Sides)');
    replay.setHeader('White', 'White (Self)');
    replay.setHeader('Black', 'Black (Self)');
    for (const m of activeMoves) {
      try {
        replay.move({
          from: m.from,
          to: m.to,
          promotion:
            m.uci.length >= 5 ? (m.uci[4] as PieceSymbol) : undefined,
        });
      } catch {
        break;
      }
    }

    const records = activeMoves
      .map((m) => moveRecordsByPly[m.ply])
      .filter((r): r is ClassifiedMoveRecord => Boolean(r));

    const id = savedGameIdRef.current ?? createSavedGameId();
    savedGameIdRef.current = id;

    return {
      id,
      dateIso: new Date().toISOString(),
      title: 'Custom position (Both sides)',
      pgn: replay.pgn(),
      finalFen: currentFen,
      startFen: safeStartFen,
      playerColor: 'w',
      skillLevel: 0,
      mode: 'custom-both',
      result: gameEnd.isOver ? gameEnd.result : 'draw',
      outcome: gameEnd.outcome,
      resultMessage: gameEnd.isOver
        ? gameEnd.message
        : 'Custom position (Both sides)',
      moveCount: Math.ceil(activeMoves.length / 2),
      opening: 'Custom position',
      accuracy: null,
      blunders: 0,
      mistakes: 0,
      inaccuracies: 0,
      takeBacks: 0,
      moveRecords: records,
    };
  }, [currentFen, cursor, gameEnd, moveRecordsByPly, moves, safeStartFen]);

  // Auto-save finished sandbox game to History once when game ends
  useEffect(() => {
    if (!gameEnd.isOver || cursor === 0) return;
    const saved = buildSandboxSavedGame();
    upsertSavedGame(saved);
    onGamesChanged();
  }, [buildSandboxSavedGame, cursor, gameEnd.isOver, onGamesChanged]);

  // Execute a legal move for whichever side is to move
  const executeMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (gameEnd.isOver || linePreview) return;
      const beforeFen = currentFen;
      const c = new Chess(beforeFen);
      let mv: Move | null = null;
      try {
        mv = c.move({ from, to, promotion });
      } catch {
        return;
      }
      if (!mv) return;

      const afterFen = c.fen();
      const ply = cursor + 1;
      const startTurnIsBlack = safeStartFen.split(' ')[1] === 'b';
      const offsetPlies = startTurnIsBlack ? ply : ply - 1;
      const moveNumber = initialStartMoveNum + Math.floor(offsetPlies / 2);
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      const isCapture = Boolean(mv.captured) || mv.flags.includes('e');

      const entry: SandboxMoveEntry = {
        ply,
        moveNumber,
        color: mv.color,
        from: mv.from,
        to: mv.to,
        uci,
        san: mv.san,
        fenBefore: beforeFen,
        fenAfter: afterFen,
        isCapture,
      };

      // Clear stale overlays when board moves
      setSelectedSquare(null);
      setBestMoveInfo(null);
      setIdeasPanel(null);
      setLinePreview(null);

      setMoves((prev) => [...prev.slice(0, cursor), entry]);
      setCursor(ply);

      // Sounds
      if (c.isCheckmate()) {
        playSound('win', soundSettings, false);
      } else if (c.isDraw()) {
        playSound('draw', soundSettings, false);
      } else if (c.inCheck()) {
        playSound('check', soundSettings, false);
      } else {
        playSound(isCapture ? 'capture' : 'move', soundSettings, false);
      }

      if (autoFlip) {
        setOrientation(c.turn() === 'w' ? 'white' : 'black');
      }

      // Optional "Rate my moves" (no blocking, no warnings)
      if (rateMoves) {
        const depth = Math.min(14, coachSettings.analysisDepth);
        void (async () => {
          const linesBefore = await analyzeFenLazy(beforeFen, depth, 3);
          const drewByRepetition = endedByRepetition([...moves.slice(0, cursor), entry], ply);
          const linesAfter = drewByRepetition || c.isGameOver()
            ? []
            : ((await analyzeFenLazy(afterFen, depth, 1)) ?? []);
          if (!linesBefore || linesBefore.length === 0) return;
          const record = classifyMove({
            ply,
            san: mv!.san,
            uci,
            color: mv!.color,
            fenBefore: beforeFen,
            fenAfter: afterFen,
            linesBefore,
            linesAfter,
            skipOpeningLeniency: safeStartFen !== DEFAULT_POSITION,
            drewByRepetition,
          });
          if (record) {
            setMoveRecordsByPly((prev) => ({ ...prev, [ply]: record }));
          }
        })();
      }
    },
    [
      analyzeFenLazy,
      autoFlip,
      coachSettings.analysisDepth,
      currentFen,
      cursor,
      gameEnd.isOver,
      initialStartMoveNum,
      linePreview,
      moves,
      rateMoves,
      safeStartFen,
      soundSettings,
    ],
  );

  // "Best move here" button handler
  const handleBestMoveHere = useCallback(async () => {
    if (gameEnd.isOver) return;
    setBestMoveLoading(true);
    setIdeasPanel(null);
    setLinePreview(null);
    const targetFen = currentFen;
    const depth = Math.min(14, coachSettings.analysisDepth);
    try {
      const lines = await analyzeFenLazy(targetFen, depth, 3);
      const top = lines?.[0];
      if (!top || !top.move || top.move.length < 4) return;
      const from = top.move.slice(0, 2) as Square;
      const to = top.move.slice(2, 4) as Square;
      const promo =
        top.move.length >= 5 ? (top.move[4] as PieceSymbol) : undefined;
      const c = new Chess(targetFen);
      const piece = c.get(from);
      const advice = buildBestMoveAdvice({
        fen: targetFen,
        playerColor: c.turn(),
        lines: lines!,
        threat: null,
        style: coachSettings.style,
        movesAhead: coachSettings.movesAhead,
      });

      // Build line preview FENs
      const lineSan: string[] = [];
      const lineFens: string[] = [targetFen];
      const sim = new Chess(targetFen);
      for (const u of top.pv.slice(0, coachSettings.movesAhead)) {
        if (u.length < 4) break;
        try {
          const m = sim.move({
            from: u.slice(0, 2) as Square,
            to: u.slice(2, 4) as Square,
            promotion: u.length >= 5 ? (u[4] as PieceSymbol) : undefined,
          });
          if (!m) break;
          lineSan.push(m.san);
          lineFens.push(sim.fen());
        } catch {
          break;
        }
      }

      const whiteEval = toWhitePerspective(
        { cp: top.cp, mate: top.mate },
        targetFen,
      );
      setEvaluation(whiteEval);

      setBestMoveInfo({
        fen: targetFen,
        san: lineSan[0] ?? top.move,
        from,
        to,
        pieceType: promo ?? piece?.type ?? 'p',
        pieceColor: piece?.color ?? c.turn(),
        evalText: formatEvalShort(whiteEval),
        reason: advice?.explanation ?? 'Strongest continuation according to Stockfish.',
        lineSan,
        lineFens,
      });
    } finally {
      setBestMoveLoading(false);
    }
  }, [
    analyzeFenLazy,
    coachSettings.analysisDepth,
    coachSettings.movesAhead,
    coachSettings.style,
    currentFen,
    gameEnd.isOver,
  ]);

  // "What can my opponent do?" (null-move top 3 threats, OR legal check evasions when in check)
  const handleOpponentIdeas = useCallback(async () => {
    if (gameEnd.isOver) return;
    setIdeasLoading(true);
    setBestMoveInfo(null);
    setLinePreview(null);
    const targetFen = currentFen;
    try {
      const c = new Chess(targetFen);
      if (c.inCheck()) {
        // Side to move is in check: skip null move and list the best legal replies instead
        const lines = await analyzeFenLazy(targetFen, 12, 3);
        const items: SandboxIdeaItem[] = [];
        for (const line of (lines ?? []).slice(0, 3)) {
          const desc = describeIdeaLine(targetFen, line, false);
          if (desc) {
            items.push({
              ...desc,
              sentence: `Legal reply out of check: ${desc.san} (${formatEvalShort(
                toWhitePerspective({ cp: line.cp, mate: line.mate }, targetFen),
              )}).`,
            });
          }
        }
        setIdeasPanel({
          fen: targetFen,
          kind: 'in-check-replies',
          title: `${c.turn() === 'w' ? 'White' : 'Black'} is in check: legal replies`,
          items,
        });
        return;
      }

      const nullFen = buildNullMoveFen(targetFen);
      if (!nullFen) return;
      const lines = await analyzeFenLazy(nullFen, 12, 3);
      const items: SandboxIdeaItem[] = [];
      for (const line of (lines ?? []).slice(0, 3)) {
        const cp = scoreToCp(line, false);
        const desc = describeIdeaLine(nullFen, line, true);
        if (desc && (items.length === 0 || cp > -200)) {
          items.push(desc);
        }
      }
      setIdeasPanel({
        fen: targetFen,
        kind: 'opponent',
        title: `What ${c.turn() === 'w' ? 'Black' : 'White'} threatens`,
        items,
      });
    } finally {
      setIdeasLoading(false);
    }
  }, [analyzeFenLazy, currentFen, gameEnd.isOver]);

  // "What am I threatening?" (top 3 attacking ideas for the side to move)
  const handleMyThreats = useCallback(async () => {
    if (gameEnd.isOver) return;
    setIdeasLoading(true);
    setBestMoveInfo(null);
    setLinePreview(null);
    const targetFen = currentFen;
    try {
      const c = new Chess(targetFen);
      const lines = await analyzeFenLazy(targetFen, 12, 3);
      const items: SandboxIdeaItem[] = [];
      for (const line of (lines ?? []).slice(0, 3)) {
        const desc = describeIdeaLine(targetFen, line, false);
        if (desc) items.push(desc);
      }
      setIdeasPanel({
        fen: targetFen,
        kind: 'mine',
        title: `Top ideas for ${c.turn() === 'w' ? 'White' : 'Black'}`,
        items,
      });
    } finally {
      setIdeasLoading(false);
    }
  }, [analyzeFenLazy, currentFen, gameEnd.isOver]);

  // Board interaction callbacks
  const boardInteractive = !gameEnd.isOver && !linePreview && playableCheck.playable;

  const canDragPiece = useCallback(
    (sq: Square | null): boolean => {
      if (!boardInteractive || !sq) return false;
      const p = chess.get(sq);
      return Boolean(p && p.color === chess.turn());
    },
    [boardInteractive, chess],
  );

  const handlePieceDrop = useCallback(
    (source: Square, target: Square | null): boolean => {
      if (!boardInteractive || !target || source === target) return false;
      const targets = getLegalTargets(chess, source);
      if (!targets.some((t) => t.square === target)) return false;
      if (isPromotion(chess, source, target)) {
        setPendingPromotion({ from: source, to: target, color: chess.turn() });
        return true;
      }
      executeMove(source, target);
      return true;
    },
    [boardInteractive, chess, executeMove],
  );

  const handleSquareClick = useCallback(
    (sq: Square) => {
      if (!boardInteractive) return;
      if (selectedSquare && selectedSquare !== sq) {
        const targets = getLegalTargets(chess, selectedSquare);
        if (targets.some((t) => t.square === sq)) {
          if (isPromotion(chess, selectedSquare, sq)) {
            setPendingPromotion({
              from: selectedSquare,
              to: sq,
              color: chess.turn(),
            });
            return;
          }
          executeMove(selectedSquare, sq);
          return;
        }
      }
      if (canDragPiece(sq)) {
        setSelectedSquare((prev) => (prev === sq ? null : sq));
      } else {
        setSelectedSquare(null);
      }
    },
    [boardInteractive, canDragPiece, chess, executeMove, selectedSquare],
  );

  const legalTargets = useMemo<LegalTarget[]>(() => {
    if (!boardInteractive || !selectedSquare) return [];
    return getLegalTargets(chess, selectedSquare);
  }, [boardInteractive, chess, selectedSquare]);

  // Derived LessonOverlay (never stale!)
  const activeLessonStep = useMemo<LessonStep | null>(() => {
    if (bestMoveInfo && bestMoveInfo.fen === currentFen && !linePreview) {
      return {
        id: `sandbox-best-${bestMoveInfo.from}-${bestMoveInfo.to}`,
        text: '',
        arrows: [
          {
            from: bestMoveInfo.from,
            to: bestMoveInfo.to,
            color: 'blue',
            owner: 'bestMove',
            style: 'coach',
            label: `Coach suggests ${bestMoveInfo.san}`,
            ghostPiece: {
              type: bestMoveInfo.pieceType,
              color: bestMoveInfo.pieceColor,
              square: bestMoveInfo.to,
            },
            ariaLabel: `Coach suggestion ${bestMoveInfo.san}`,
          },
        ],
        highlights: [],
        bubbleSquare: bestMoveInfo.to,
        bubbleColor: 'blue',
      };
    }

    if (ideasPanel && ideasPanel.fen === currentFen && ideasPanel.items.length > 0) {
      const isThreat = ideasPanel.kind === 'opponent';
      const arrows: LessonArrow[] = ideasPanel.items.map((item) => ({
        from: item.from,
        to: item.to,
        color: isThreat ? 'red' : 'blue',
        owner: 'lesson',
        style: isThreat ? 'threat' : 'coach',
        label: isThreat ? `Threat: ${item.san}` : `Idea: ${item.san}`,
        ariaLabel: item.sentence,
      }));
      return {
        id: `sandbox-ideas-${ideasPanel.kind}-${ideasPanel.items[0].uci}`,
        text: '',
        arrows,
        highlights: [],
        bubbleSquare: ideasPanel.items[0].to,
        bubbleColor: isThreat ? 'red' : 'blue',
      };
    }

    return null;
  }, [bestMoveInfo, currentFen, ideasPanel, linePreview]);

  if (!playableCheck.playable) {
    return (
      <div className="app-shell">
        <ScreenHeader
          onGoHome={onGoHome}
          onOpenPuzzles={onOpenPuzzles}
          statusMessage="Sandbox"
          isGameOver
          theme={theme}
          onToggleTheme={onToggleTheme}
          onOpenShortcuts={onOpenShortcuts}
        />
        <main className="home-stage">
          <div className="puzzle-error-panel" role="alert">
            <Icon name="alert" size={18} />
            <div className="puzzle-error-panel__body">
              <strong>Position cannot be played</strong>
              <p>{playableCheck.reason ?? 'This position is not playable.'}</p>
            </div>
            <button
              type="button"
              className="btn btn--accent btn--sm"
              onClick={() => onEditPosition(startFen)}
            >
              Back to Editor
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell app-shell--sandbox">
      <ScreenHeader
        onGoHome={onGoHome}
        onOpenPuzzles={onOpenPuzzles}
        statusMessage={`Sandbox · ${gameEnd.message}`}
        statusTone={
          gameEnd.outcome === 'checkmate'
            ? 'checkmate'
            : gameEnd.isOver
              ? 'gameover'
              : chess.inCheck()
                ? 'check'
                : 'default'
        }
        turn={chess.turn()}
        isGameOver={gameEnd.isOver}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />

      <main className="workspace workspace--sandbox">
        {/* Left column: Eval bar + Board + Controls */}
        <section
          className={`board-column ${
            mobilePane === 'board' ? 'mobile-pane--active' : ''
          }`}
          aria-label="Sandbox chessboard"
        >
          <div ref={boardStageRef} className="board-stage">
            <div className="board-row board-row--with-eval">
              <EvalBar
                evaluation={evaluation}
                checkmateWinner={
                  gameEnd.outcome === 'checkmate' ? gameEnd.winner : null
                }
                boardOrientation={orientation}
                playerColor="w"
                evalBarStyle="white-black"
                heightPx={boardSizePx}
              />

              <Board
                fen={displayedFen}
                boardOrientation={orientation}
                boardSizePx={boardSizePx}
                isInteractive={boardInteractive}
                lastMove={linePreview ? null : lastMove}
                checkedKingSquare={
                  linePreview ? null : getCheckedKingSquare(chess)
                }
                selectedSquare={selectedSquare}
                legalTargets={legalTargets}
                badgeSquare={currentMoveRecord ? lastMove?.to ?? null : null}
                badgeClass={currentMoveRecord?.class ?? null}
                arrows={[]}
                hintFromSquare={null}
                lessonStep={activeLessonStep}
                showBadgeWithOverlay
                isCoachPreviewActive={Boolean(linePreview)}
                onExitCoachPreview={() => setLinePreview(null)}
                canDragPiece={canDragPiece}
                onPieceDrop={handlePieceDrop}
                onPieceDragStart={(sq) => {
                  if (canDragPiece(sq)) setSelectedSquare(sq);
                }}
                onSquareClick={handleSquareClick}
              />
            </div>
          </div>

          <div
            className="board-controls sandbox-board-controls"
            role="toolbar"
            aria-label="Sandbox controls"
          >
            <button
              id="sandbox-undo-btn"
              type="button"
              className="ctrl-btn"
              disabled={cursor === 0}
              onClick={() => {
                setBestMoveInfo(null);
                setIdeasPanel(null);
                setLinePreview(null);
                setCursor((c) => Math.max(0, c - 1));
              }}
            >
              <Icon name="undo" size={14} />
              <span>Undo</span>
            </button>

            <button
              id="sandbox-redo-btn"
              type="button"
              className="ctrl-btn"
              disabled={cursor >= moves.length}
              onClick={() => {
                setBestMoveInfo(null);
                setIdeasPanel(null);
                setLinePreview(null);
                setCursor((c) => Math.min(moves.length, c + 1));
              }}
            >
              <Icon name="chevronRight" size={14} />
              <span>Redo</span>
            </button>

            <button
              id="sandbox-reset-btn"
              type="button"
              className="ctrl-btn"
              disabled={cursor === 0 && moves.length === 0}
              onClick={() => {
                setMoves([]);
                setCursor(0);
                setMoveRecordsByPly({});
                setBestMoveInfo(null);
                setIdeasPanel(null);
                setLinePreview(null);
              }}
            >
              <Icon name="replay" size={14} />
              <span>Reset</span>
            </button>

            <button
              id="sandbox-flip-btn"
              type="button"
              className="ctrl-btn"
              onClick={() =>
                setOrientation((o) => (o === 'white' ? 'black' : 'white'))
              }
            >
              <Icon name="flip" size={14} />
              <span>Flip</span>
            </button>

            <button
              id="sandbox-edit-pos-btn"
              type="button"
              className="ctrl-btn"
              onClick={() => onEditPosition(currentFen)}
            >
              <Icon name="edit" size={14} />
              <span>Edit position</span>
            </button>

            <button
              id="sandbox-vs-bot-btn"
              type="button"
              className="ctrl-btn ctrl-btn--accent"
              disabled={gameEnd.isOver}
              onClick={() => setBotDialogOpen(true)}
            >
              <Icon name="coach" size={14} />
              <span>Continue vs bot</span>
            </button>
          </div>
        </section>

        {/* Right column: Coach tools, Evaluation in words, Options, Moves */}
        <aside
          className={`side-column sandbox-side-column ${
            mobilePane === 'tools' ? 'mobile-pane--active' : ''
          }`}
          aria-label="Sandbox analysis and moves"
        >
          <div className="sandbox-top-panel">
            {/* Eval in words */}
            <div className="sandbox-eval-card">
              <div className="sandbox-eval-card__head">
                <strong id="sandbox-eval-words">
                  {formatEvalWords(evaluation)}
                </strong>
                <span className="sandbox-eval-card__num">
                  {formatEvalShort(evaluation)}
                </span>
              </div>
              <span className="sandbox-eval-card__sub">
                Both sides controlled by you · {gameEnd.message}
              </span>
            </div>

            {/* Coach insight buttons */}
            <div className="sandbox-insight-btns">
              <button
                id="sandbox-best-move-btn"
                type="button"
                className="btn btn--accent btn--xs"
                disabled={gameEnd.isOver || bestMoveLoading}
                onClick={() => void handleBestMoveHere()}
              >
                <Icon name="lightbulb" size={12} />
                <span>
                  {bestMoveLoading ? 'Finding…' : 'Best move here'}
                </span>
              </button>

              <button
                id="sandbox-opp-threats-btn"
                type="button"
                className="btn btn--xs"
                disabled={gameEnd.isOver || ideasLoading}
                onClick={() => void handleOpponentIdeas()}
              >
                <Icon name="alert" size={12} />
                <span>What can my opponent do?</span>
              </button>

              <button
                id="sandbox-my-threats-btn"
                type="button"
                className="btn btn--xs"
                disabled={gameEnd.isOver || ideasLoading}
                onClick={() => void handleMyThreats()}
              >
                <Icon name="target" size={12} />
                <span>What am I threatening?</span>
              </button>
            </div>

            {/* Best move result */}
            {bestMoveInfo && bestMoveInfo.fen === currentFen && (
              <div
                id="sandbox-best-move-card"
                className="sandbox-result-box"
                role="region"
                aria-label="Best move suggestion"
              >
                <div className="sandbox-result-box__head">
                  <strong>
                    Best for {chess.turn() === 'w' ? 'White' : 'Black'}:{' '}
                    {bestMoveInfo.san}
                  </strong>
                  <span className="sandbox-eval-card__num">
                    {bestMoveInfo.evalText}
                  </span>
                </div>
                <p className="sandbox-result-box__text">
                  {bestMoveInfo.reason}
                </p>
                {bestMoveInfo.lineSan.length > 0 && (
                  <LinePreview
                    baseFen={bestMoveInfo.fen}
                    lineSan={bestMoveInfo.lineSan}
                    lineSummary=""
                    movesAhead={coachSettings.movesAhead}
                    coachIdeaStyle
                    preview={linePreview}
                    onStartPreview={() =>
                      setLinePreview({
                        baseFen: bestMoveInfo.fen,
                        fens: bestMoveInfo.lineFens,
                        lineSan: bestMoveInfo.lineSan,
                        step: 1,
                      })
                    }
                    onPrevStep={() =>
                      setLinePreview((p) =>
                        p && p.step > 0 ? { ...p, step: p.step - 1 } : p,
                      )
                    }
                    onNextStep={() =>
                      setLinePreview((p) =>
                        p && p.step < p.fens.length - 1
                          ? { ...p, step: p.step + 1 }
                          : p,
                      )
                    }
                    onSelectStep={(step) =>
                      setLinePreview((p) => (p ? { ...p, step } : p))
                    }
                    onExitPreview={() => setLinePreview(null)}
                  />
                )}
              </div>
            )}

            {/* Opponent / My Threat ideas */}
            {ideasPanel && ideasPanel.fen === currentFen && (
              <div
                id="sandbox-ideas-card"
                className={`sandbox-result-box ${
                  ideasPanel.kind === 'opponent'
                    ? 'sandbox-result-box--threat'
                    : ''
                }`}
                role="region"
                aria-label={ideasPanel.title}
              >
                <div className="sandbox-result-box__head">
                  <strong>{ideasPanel.title}</strong>
                  <button
                    type="button"
                    className="icon-close-btn"
                    aria-label="Close ideas"
                    onClick={() => setIdeasPanel(null)}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </div>
                {ideasPanel.items.length === 0 ? (
                  <p className="sandbox-result-box__text">
                    No immediate forcing threats found.
                  </p>
                ) : (
                  <ul className="sandbox-ideas-list">
                    {ideasPanel.items.map((item) => (
                      <li key={item.uci} className="sandbox-ideas-list__item">
                        <span className="sandbox-ideas-list__san">
                          {item.san}
                        </span>
                        <span>{item.sentence}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Toggles & Actions */}
            <div className="sandbox-options-block">
              <div className="setting-row">
                <label
                  htmlFor="sandbox-autoflip-switch"
                  className="setting-row__label"
                >
                  Auto-flip board after each move
                </label>
                <button
                  id="sandbox-autoflip-switch"
                  type="button"
                  role="switch"
                  aria-checked={autoFlip}
                  className={`toggle-switch ${autoFlip ? 'toggle-switch--on' : ''}`}
                  onClick={() => setAutoFlip((v) => !v)}
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="setting-row">
                <label
                  htmlFor="sandbox-ratemoves-switch"
                  className="setting-row__label"
                >
                  Rate my moves
                </label>
                <button
                  id="sandbox-ratemoves-switch"
                  type="button"
                  role="switch"
                  aria-checked={rateMoves}
                  className={`toggle-switch ${rateMoves ? 'toggle-switch--on' : ''}`}
                  onClick={() => setRateMoves((v) => !v)}
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <div className="sandbox-secondary-actions">
                <button
                  id="sandbox-save-pos-btn"
                  type="button"
                  className="btn btn--xs"
                  onClick={() => {
                    const res = addSavedPosition({
                      name: `Sandbox position (move ${initialStartMoveNum})`,
                      fen: currentFen,
                    });
                    setSaveNotice(
                      res.error ?? `Saved "${res.position.name}".`,
                    );
                    window.setTimeout(() => setSaveNotice(null), 2600);
                  }}
                >
                  <Icon name="star" size={12} />
                  <span>Save position</span>
                </button>

                <button
                  id="sandbox-review-btn"
                  type="button"
                  className="btn btn--xs"
                  disabled={cursor === 0}
                  onClick={() => {
                    const saved = buildSandboxSavedGame();
                    upsertSavedGame(saved);
                    onGamesChanged();
                    onReviewGame(saved);
                  }}
                >
                  <Icon name="eye" size={12} />
                  <span>Review game</span>
                </button>
              </div>
              {saveNotice && (
                <p className="editor-options__note" role="status">
                  {saveNotice}
                </p>
              )}
            </div>
          </div>

          {/* Sandbox Move List (scrolls inside its own box) */}
          <section className="moves-panel sandbox-moves-panel" aria-label="Sandbox moves">
            <div className="moves-panel__header">
              <h2 className="moves-panel__title">Moves</h2>
              <span className="moves-panel__count">
                {cursor} / {moves.length} plies
              </span>
            </div>
            <div ref={movesContainerRef} className="moves-list sandbox-moves-list">
              {moves.length === 0 ? (
                <p className="moves-list__empty">
                  Move pieces on the board for either side.
                </p>
              ) : (
                <div className="sandbox-moves-flow">
                  {moves.map((m) => {
                    const rec = rateMoves ? moveRecordsByPly[m.ply] : null;
                    const isCurrent = m.ply === cursor;
                    const isFuture = m.ply > cursor;
                    return (
                      <button
                        key={m.ply}
                        type="button"
                        className={`sandbox-move-chip ${
                          isCurrent ? 'sandbox-move-chip--active' : ''
                        } ${isFuture ? 'sandbox-move-chip--future' : ''}`}
                        onClick={() => {
                          setBestMoveInfo(null);
                          setIdeasPanel(null);
                          setLinePreview(null);
                          setCursor(m.ply);
                        }}
                      >
                        {m.color === 'w' && (
                          <span className="sandbox-move-chip__num">
                            {m.moveNumber}.
                          </span>
                        )}
                        {m.color === 'b' && m.ply === 1 && (
                          <span className="sandbox-move-chip__num">
                            {m.moveNumber}…
                          </span>
                        )}
                        <span>{m.san}</span>
                        {rec && (
                          <span
                            className={`move-dot move-dot--${rec.class}`}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </aside>
      </main>

      {/* Mobile bottom bar (< 600px) */}
      <nav
        className="mobile-bottom-nav mobile-bottom-nav--two"
        aria-label="Mobile sandbox navigation"
      >
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobilePane === 'board' ? 'mobile-nav-btn--active' : ''
          }`}
          onClick={() => setMobilePane('board')}
        >
          <Icon name="play" size={16} />
          <span>Board</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${
            mobilePane === 'tools' ? 'mobile-nav-btn--active' : ''
          }`}
          onClick={() => setMobilePane('tools')}
        >
          <Icon name="coach" size={16} />
          <span>Tools &amp; Moves</span>
        </button>
      </nav>

      <PromotionDialog
        pendingPromotion={pendingPromotion}
        onSelect={(piece) => {
          const p = pendingPromotion;
          setPendingPromotion(null);
          if (p) executeMove(p.from, p.to, piece);
        }}
        onCancel={() => setPendingPromotion(null)}
      />

      {botDialogOpen && (
        <BotSetupDialog
          startFen={currentFen}
          turnInFen={chess.turn()}
          onStart={(setup) => {
            setBotDialogOpen(false);
            onContinueVsBot(setup);
          }}
          onCancel={() => setBotDialogOpen(false)}
        />
      )}
    </div>
  );
}
