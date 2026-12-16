import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import { buildBestMoveAdvice } from '../coach/explain';
import type { LessonStep } from '../coach/lessons';
import { loadCoachSettings } from '../coach/types';
import { ArrowBubble } from '../components/ArrowBubble';
import {
  BotSetupDialog,
  type CustomBotGameSetup,
} from '../components/BotSetupDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EditorToolbar } from '../components/EditorToolbar';
import { EvalBar } from '../components/EvalBar';
import { Icon } from '../components/Icons';
import { MyPositions } from '../components/MyPositions';
import {
  PiecePalette,
  PieceSvg,
  type EditorTool,
} from '../components/PiecePalette';
import { PositionOptions } from '../components/PositionOptions';
import { ScreenHeader } from '../components/ScreenHeader';
import { StartPlayingPanel } from '../components/StartPlayingPanel';
import { ValidationPanel } from '../components/ValidationPanel';
import { loadEditorDraft, saveEditorDraft } from '../editor/draft';
import {
  buildFen,
  cloneEditorState,
  computeAvailableCastling,
  computeLegalEnPassantTargets,
  coordsToSquare,
  createEmptyEditorState,
  createStartEditorState,
  extractFenFromPgnOrFen,
  FILES,
  mirrorEditorState,
  parseFenStrict,
  RANKS,
  sanitizeCastlingRights,
  squareToCoords,
  type CastlingRights,
  type EditorPositionState,
} from '../editor/fen';
import {
  addSavedPosition,
  deleteSavedPosition,
  loadSavedPositions,
  renameSavedPosition,
  type SavedPosition,
} from '../editor/positions';
import {
  applyValidationFix,
  validatePositionState,
  type PositionValidationResult,
  type ValidationIssue,
} from '../editor/validate';
import { Engine } from '../engine/Engine';
import {
  toWhitePerspective,
  type EngineEvaluation,
} from '../engine/types';
import type { BoardOrientation } from '../game/types';
import type { UiTheme } from '../hooks/useAppearance';
import { useFocusTrap } from '../hooks/useFocusTrap';

const MAX_UNDO_HISTORY = 60;

interface EditorScreenProps {
  initialFen?: string | null;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenPuzzles: () => void;
  onStartSandbox: (fen: string) => void;
  onStartBotGame: (setup: CustomBotGameSetup) => void;
  onStartWatchFromFen: (fen: string) => void;
}

interface InlineAnalysisResult {
  fen: string;
  evaluation: EngineEvaluation;
  bestSan: string;
  from: Square;
  to: Square;
  pieceType: PieceSymbol;
  pieceColor: Color;
  reason: string;
  lineSan: string[];
}

function formatEvalText(ev: EngineEvaluation): string {
  if (ev.mate !== null) {
    if (ev.mate === 0) return '#';
    return `${ev.mate > 0 ? '+' : '-'}M${Math.abs(ev.mate)}`;
  }
  const pawns = (ev.cp ?? 0) / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

function resolveInitialEditorState(initialFen?: string | null): EditorPositionState {
  if (initialFen) {
    const parsed = parseFenStrict(initialFen);
    if (parsed.ok && parsed.state) return parsed.state;
  }
  const draft = loadEditorDraft();
  if (draft) {
    const parsed = parseFenStrict(draft.fen);
    if (parsed.ok && parsed.state) return parsed.state;
  }
  return createStartEditorState();
}

export default function EditorScreen({
  initialFen = null,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onOpenPuzzles,
  onStartSandbox,
  onStartBotGame,
  onStartWatchFromFen,
}: EditorScreenProps) {
  const [state, setState] = useState<EditorPositionState>(() =>
    resolveInitialEditorState(initialFen),
  );
  const [undoStack, setUndoStack] = useState<EditorPositionState[]>([]);
  const [redoStack, setRedoStack] = useState<EditorPositionState[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const [orientation, setOrientation] = useState<BoardOrientation>('white');
  const [activeTool, setActiveTool] = useState<EditorTool>({ kind: 'move' });
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [cursorSquare, setCursorSquare] = useState<Square>('e4');
  const [focusedIssueId, setFocusedIssueId] = useState<string | null>(null);
  const [transientMessage, setTransientMessage] = useState<string | null>(null);
  const [castlingNotice, setCastlingNotice] = useState<string | null>(null);

  // Validation (debounced ~100ms for smooth rapid editing)
  const [validation, setValidation] = useState<PositionValidationResult>(() =>
    validatePositionState(resolveInitialEditorState(initialFen)),
  );

  // Saved positions library & Save dialog
  const [savedPositions, setSavedPositions] = useState<SavedPosition[]>(() =>
    loadSavedPositions(),
  );
  const [showingMyPositions, setShowingMyPositions] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNote, setSaveNote] = useState('');
  const [botDialogOpen, setBotDialogOpen] = useState(false);
  const [pendingLeaveTarget, setPendingLeaveTarget] = useState<
    'home' | 'puzzles' | null
  >(null);

  // Optional inline analysis (lazy Stockfish, never started for plain editing)
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [analyzeLoading, setAnalyzeLoading] = useState(false);
  const [analyzeResult, setAnalyzeResult] =
    useState<InlineAnalysisResult | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const engineInitRef = useRef<Promise<Engine | null> | null>(null);

  // Board sizing ref for locked 100dvh desktop layout
  const boardStageRef = useRef<HTMLDivElement | null>(null);
  const [boardSizePx, setBoardSizePx] = useState<number>(460);
  const saveDialogRef = useRef<HTMLDivElement | null>(null);
  const droppedInsideBoardRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const transientTimerRef = useRef<number | null>(null);
  const coachSettings = useMemo(() => loadCoachSettings(), []);

  useFocusTrap(saveDialogRef, saveDialogOpen, () => setSaveDialogOpen(false));

  const currentFen = useMemo(() => buildFen(state), [state]);
  const availableCastling = useMemo(
    () => computeAvailableCastling(state.pieces),
    [state.pieces],
  );
  const legalEpTargets = useMemo(
    () => computeLegalEnPassantTargets(state.pieces, state.turn),
    [state.pieces, state.turn],
  );

  // Debounced live validation (~100ms) + draft autosave
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextVal = validatePositionState(state);
      setValidation(nextVal);
      saveEditorDraft(buildFen(state));
    }, 100);
    return () => window.clearTimeout(timer);
  }, [state]);

  // Measure board stage dynamically so desktop fits strictly inside 100dvh
  useEffect(() => {
    const stage = boardStageRef.current;
    if (!stage) return;

    const compute = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const evalAllowance = analyzeOpen ? 34 : 0;
      const availW = Math.max(220, stage.clientWidth - evalAllowance);
      if (vw < 600) {
        const maxH = Math.max(220, Math.floor(vh * 0.44));
        setBoardSizePx(Math.floor(Math.min(availW, maxH)));
      } else if (vw < 900) {
        const maxH = Math.max(240, Math.floor(vh * 0.48));
        setBoardSizePx(Math.floor(Math.min(availW, maxH)));
      } else {
        const availH = Math.max(240, stage.clientHeight);
        setBoardSizePx(Math.floor(Math.min(availW, availH)));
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
  }, [analyzeOpen]);

  // Cleanup lazy engine and timers on unmount
  useEffect(() => {
    return () => {
      if (transientTimerRef.current !== null) {
        window.clearTimeout(transientTimerRef.current);
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (engineRef.current) {
        engineRef.current.destroy();
        engineRef.current = null;
      }
      engineInitRef.current = null;
    };
  }, []);

  const flashTransient = useCallback((msg: string) => {
    setTransientMessage(msg);
    if (transientTimerRef.current !== null) {
      window.clearTimeout(transientTimerRef.current);
    }
    transientTimerRef.current = window.setTimeout(() => {
      setTransientMessage(null);
      transientTimerRef.current = null;
    }, 3200);
  }, []);

  const commitState = useCallback(
    (
      updater: (prev: EditorPositionState) => EditorPositionState,
      options?: { autoCleanCastlingAndEp?: boolean },
    ) => {
      setState((prev) => {
        const rawNext = updater(cloneEditorState(prev));
        let finalNext = rawNext;

        if (options?.autoCleanCastlingAndEp !== false) {
          const { castling, cleared } = sanitizeCastlingRights(
            rawNext.pieces,
            rawNext.castling,
          );
          if (cleared.length > 0) {
            setCastlingNotice(`Cleared impossible castling: ${cleared.join(', ')}.`);
          }
          const legalEps = computeLegalEnPassantTargets(
            rawNext.pieces,
            rawNext.turn,
          );
          finalNext = {
            ...rawNext,
            castling,
            epSquare:
              rawNext.epSquare && legalEps.includes(rawNext.epSquare)
                ? rawNext.epSquare
                : null,
          };
        }

        setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_HISTORY - 1)), prev]);
        setRedoStack([]);
        setHasUnsavedChanges(true);
        return finalNext;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setState((curr) => {
        setRedoStack((r) => [...r, curr]);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setState((curr) => {
        setUndoStack((u) => [...u.slice(-(MAX_UNDO_HISTORY - 1)), curr]);
        return next;
      });
      return stack.slice(0, -1);
    });
  }, []);

  // Place a piece on a square (moving existing king of same color; blocking rank 1/8 pawns)
  const placePieceOnSquare = useCallback(
    (square: Square, color: Color, type: PieceSymbol) => {
      if (type === 'p' && (square[1] === '1' || square[1] === '8')) {
        flashTransient('Pawns cannot stand on the first or last rank.');
        return;
      }
      commitState((draft) => {
        if (type === 'k') {
          for (const [sq, p] of Object.entries(draft.pieces)) {
            if (p && p.type === 'k' && p.color === color) {
              delete draft.pieces[sq as Square];
            }
          }
        }
        draft.pieces[square] = { type, color };
        return draft;
      });
    },
    [commitState, flashTransient],
  );

  const removePieceOnSquare = useCallback(
    (square: Square) => {
      if (!state.pieces[square]) return;
      commitState((draft) => {
        delete draft.pieces[square];
        return draft;
      });
      if (selectedSquare === square) setSelectedSquare(null);
    },
    [commitState, selectedSquare, state.pieces],
  );

  const movePieceBetweenSquares = useCallback(
    (from: Square, to: Square) => {
      if (from === to) return;
      const piece = state.pieces[from];
      if (!piece) return;
      if (piece.type === 'p' && (to[1] === '1' || to[1] === '8')) {
        flashTransient('Pawns cannot stand on the first or last rank.');
        return;
      }
      commitState((draft) => {
        delete draft.pieces[from];
        draft.pieces[to] = { ...piece };
        return draft;
      });
      setSelectedSquare(null);
    },
    [commitState, flashTransient, state.pieces],
  );

  const handleSquareClick = useCallback(
    (square: Square) => {
      setCursorSquare(square);

      if (activeTool.kind === 'erase') {
        removePieceOnSquare(square);
        return;
      }

      if (activeTool.kind === 'piece') {
        placePieceOnSquare(square, activeTool.color, activeTool.type);
        return;
      }

      // Move tool
      if (selectedSquare) {
        if (selectedSquare === square) {
          setSelectedSquare(null);
        } else {
          movePieceBetweenSquares(selectedSquare, square);
        }
      } else if (state.pieces[square]) {
        setSelectedSquare(square);
      }
    },
    [
      activeTool,
      movePieceBetweenSquares,
      placePieceOnSquare,
      removePieceOnSquare,
      selectedSquare,
      state.pieces,
    ],
  );

  // Lazy Stockfish analysis for "Analyze this position"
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

  useEffect(() => {
    if (!analyzeOpen) {
      return;
    }
    if (!validation.isPlayable || !validation.normalizedFen) {
      return;
    }

    let cancelled = false;
    const targetFen = validation.normalizedFen;
    const depth = Math.min(14, coachSettings.analysisDepth);

    const run = async () => {
      setAnalyzeLoading(true);
      let lines = getCachedFenAnalysis(targetFen, depth, 3);
      if (!lines) {
        const eng = await getLazyEngine();
        if (!eng || cancelled) {
          if (!cancelled) setAnalyzeLoading(false);
          return;
        }
        try {
          lines = await eng.analyze(targetFen, { depth, multiPV: 3 });
          if (lines && lines.length > 0) {
            setCachedFenAnalysis(targetFen, depth, 3, lines);
          }
        } catch {
          lines = null;
        }
      }

      if (cancelled) return;
      const top = lines?.[0];
      if (!top || !top.move || top.move.length < 4) {
        setAnalyzeResult(null);
        setAnalyzeLoading(false);
        return;
      }

      try {
        const chess = new Chess(targetFen);
        const from = top.move.slice(0, 2) as Square;
        const to = top.move.slice(2, 4) as Square;
        const promo =
          top.move.length >= 5 ? (top.move[4] as PieceSymbol) : undefined;
        const piece = chess.get(from);
        const advice = buildBestMoveAdvice({
          fen: targetFen,
          playerColor: chess.turn(),
          lines: lines!,
          threat: null,
          style: coachSettings.style,
          movesAhead: coachSettings.movesAhead,
        });
        const mv = chess.move({ from, to, promotion: promo });
        const whiteEval = toWhitePerspective(
          { cp: top.cp, mate: top.mate },
          targetFen,
        );

        setAnalyzeResult({
          fen: targetFen,
          evaluation: whiteEval,
          bestSan: mv?.san ?? top.move,
          from,
          to,
          pieceType: promo ?? piece?.type ?? 'p',
          pieceColor: piece?.color ?? (targetFen.split(' ')[1] === 'b' ? 'b' : 'w'),
          reason: advice?.explanation ?? 'Engine top recommendation.',
          lineSan: advice?.lineSan ?? [],
        });
      } catch {
        setAnalyzeResult(null);
      } finally {
        setAnalyzeLoading(false);
      }
    };

    const debounce = window.setTimeout(() => void run(), 180);
    return () => {
      cancelled = true;
      window.clearTimeout(debounce);
    };
  }, [
    analyzeOpen,
    coachSettings.analysisDepth,
    coachSettings.movesAhead,
    coachSettings.style,
    getLazyEngine,
    validation.isPlayable,
    validation.normalizedFen,
  ]);

  // Keyboard shortcuts: Arrow keys, Delete/Backspace, Enter/Space, Ctrl+Z, Ctrl+Y
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (saveDialogOpen || botDialogOpen || pendingLeaveTarget) return;
      const target = event.target as HTMLElement | null;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormInput) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        handleRedo();
        return;
      }

      if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        event.preventDefault();
        const { file, rank } = squareToCoords(cursorSquare);
        const dir = orientation === 'white' ? 1 : -1;
        let nf = file;
        let nr = rank;
        if (event.key === 'ArrowUp') nr += dir;
        if (event.key === 'ArrowDown') nr -= dir;
        if (event.key === 'ArrowRight') nf += dir;
        if (event.key === 'ArrowLeft') nf -= dir;
        const nextSq = coordsToSquare(
          Math.max(0, Math.min(7, nf)),
          Math.max(0, Math.min(7, nr)),
        );
        if (nextSq) setCursorSquare(nextSq);
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removePieceOnSquare(cursorSquare);
        return;
      }

      if (event.key === 'Enter' || event.key === ' ') {
        // Only intercept if focus is not on a button
        if (target?.tagName === 'BUTTON') return;
        event.preventDefault();
        handleSquareClick(cursorSquare);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    botDialogOpen,
    cursorSquare,
    handleRedo,
    handleSquareClick,
    handleUndo,
    orientation,
    pendingLeaveTarget,
    removePieceOnSquare,
    saveDialogOpen,
  ]);

  // Highlighted error squares (all errors + focused issue)
  const highlightedSquares = useMemo(() => {
    const set = new Set<Square>();
    if (focusedIssueId) {
      const issue = validation.issues.find((i) => i.id === focusedIssueId);
      if (issue) {
        for (const sq of issue.squares) set.add(sq);
        return set;
      }
    }
    for (const err of validation.errors) {
      for (const sq of err.squares) set.add(sq);
    }
    return set;
  }, [focusedIssueId, validation.errors, validation.issues]);

  // Active ArrowBubble step when inline Analyze is showing a best move
  const analysisLessonStep = useMemo<LessonStep | null>(() => {
    if (
      !analyzeOpen ||
      !validation.isPlayable ||
      !analyzeResult ||
      analyzeResult.fen !== validation.normalizedFen
    ) {
      return null;
    }
    return {
      id: `editor-analyze-${analyzeResult.from}-${analyzeResult.to}`,
      text: '',
      arrows: [
        {
          from: analyzeResult.from,
          to: analyzeResult.to,
          color: 'blue',
          owner: 'bestMove',
          style: 'coach',
          label: `Coach suggests ${analyzeResult.bestSan}`,
          ghostPiece: {
            type: analyzeResult.pieceType,
            color: analyzeResult.pieceColor,
            square: analyzeResult.to,
          },
          ariaLabel: `Coach suggestion ${analyzeResult.bestSan}`,
        },
      ],
      highlights: [],
      bubbleSquare: analyzeResult.to,
      bubbleColor: 'blue',
    };
  }, [analyzeOpen, analyzeResult, validation.isPlayable, validation.normalizedFen]);

  const displayedRanks = useMemo(
    () => (orientation === 'white' ? [...RANKS] : [...RANKS].reverse()),
    [orientation],
  );
  const displayedFiles = useMemo(
    () => (orientation === 'white' ? [...FILES] : [...FILES].reverse()),
    [orientation],
  );

  const handleCopyFen = useCallback(() => {
    const text = validation.normalizedFen ?? currentFen;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    flashTransient('FEN copied to clipboard.');
  }, [currentFen, flashTransient, validation.normalizedFen]);

  const handlePasteFenOrPgn = useCallback(
    (rawText: string): { ok: boolean; error: string | null } => {
      const extracted = extractFenFromPgnOrFen(rawText);
      if (!extracted.ok || !extracted.fen) {
        return { ok: false, error: extracted.error ?? 'Invalid FEN or PGN.' };
      }
      const parsed = parseFenStrict(extracted.fen);
      if (!parsed.ok || !parsed.state) {
        return { ok: false, error: parsed.error ?? 'Invalid FEN.' };
      }
      setCastlingNotice(null);
      setFocusedIssueId(null);
      // Do NOT auto-strip illegal pasted fields before validation so user sees exact issues/notices
      commitState(() => parsed.state!, { autoCleanCastlingAndEp: false });
      return { ok: true, error: null };
    },
    [commitState],
  );

  const handleSavePositionSubmit = () => {
    const fenToSave = validation.normalizedFen ?? currentFen;
    const res = addSavedPosition({
      name: saveName.trim() || 'Custom position',
      fen: fenToSave,
      note: saveNote.trim(),
    });
    setSavedPositions(res.positions);
    setHasUnsavedChanges(false);
    setSaveDialogOpen(false);
    setSaveName('');
    setSaveNote('');
    flashTransient(
      res.error
        ? res.error
        : `Saved "${res.position.name}" to My positions.`,
    );
  };

  const handleRequestLeave = (target: 'home' | 'puzzles') => {
    if (hasUnsavedChanges) {
      setPendingLeaveTarget(target);
      return;
    }
    if (target === 'home') onGoHome();
    else onOpenPuzzles();
  };

  const activeAnalysisForCurrentFen =
    analyzeResult && analyzeResult.fen === validation.normalizedFen
      ? analyzeResult
      : null;

  return (
    <div className="app-shell app-shell--editor">
      <ScreenHeader
        onGoHome={() => handleRequestLeave('home')}
        onOpenPuzzles={() => handleRequestLeave('puzzles')}
        statusMessage="Board Editor"
        isGameOver
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
        activeNav="editor"
      />

      <main className="workspace workspace--editor" aria-label="Board editor workspace">
        {/* Left Column: Toolbar + Interactive Editor Board + Start Playing Panel */}
        <section className="board-column editor-board-column" aria-label="Position editor board">
          <EditorToolbar
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            savedPositionsCount={savedPositions.length}
            showingMyPositions={showingMyPositions}
            onStartPosition={() => {
              setCastlingNotice(null);
              setFocusedIssueId(null);
              commitState(() => createStartEditorState());
            }}
            onClearBoard={() => {
              setCastlingNotice(null);
              setFocusedIssueId(null);
              commitState(() => createEmptyEditorState());
            }}
            onFlipBoard={() =>
              setOrientation((o) => (o === 'white' ? 'black' : 'white'))
            }
            onMirrorBoard={() => {
              setCastlingNotice(null);
              commitState((draft) => mirrorEditorState(draft));
            }}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onLoadTemplate={(tplFen) => {
              const parsed = parseFenStrict(tplFen);
              if (parsed.ok && parsed.state) {
                setCastlingNotice(null);
                setFocusedIssueId(null);
                commitState(() => parsed.state!);
              }
            }}
            onCopyFen={handleCopyFen}
            onPasteFenOrPgn={handlePasteFenOrPgn}
            onOpenSaveDialog={() => {
              setSaveName('');
              setSaveNote('');
              setSaveDialogOpen(true);
            }}
            onToggleMyPositions={() => setShowingMyPositions((v) => !v)}
          />

          {/* Interactive Editor Board Stage */}
          <div ref={boardStageRef} className="board-stage editor-board-stage">
            <div
              className={`board-row ${
                analyzeOpen ? 'board-row--with-eval' : ''
              }`}
            >
              {analyzeOpen && (
                <EvalBar
                  evaluation={
                    activeAnalysisForCurrentFen?.evaluation ?? {
                      cp: 0,
                      mate: null,
                    }
                  }
                  checkmateWinner={
                    validation.terminalReason === 'checkmate'
                      ? state.turn === 'w'
                        ? 'b'
                        : 'w'
                      : null
                  }
                  boardOrientation={orientation}
                  playerColor="w"
                  evalBarStyle="white-black"
                  heightPx={boardSizePx}
                />
              )}

              <div
                id="editor-board-grid"
                className="editor-board"
                style={{
                  width: `${boardSizePx}px`,
                  height: `${boardSizePx}px`,
                }}
                role="grid"
                aria-label="Editable chessboard"
                onDragOver={(e) => {
                  e.preventDefault();
                }}
              >
                {displayedRanks.map((rank, rIdx) =>
                  displayedFiles.map((file, fIdx) => {
                    const sq = `${file}${rank}` as Square;
                    const piece = state.pieces[sq];
                    const isLight =
                      (FILES.indexOf(file) + Number(rank)) % 2 !== 0;
                    const isErrorSq = highlightedSquares.has(sq);
                    const isSelected = selectedSquare === sq;
                    const isCursor = cursorSquare === sq;
                    const showRankCoord = fIdx === 0;
                    const showFileCoord = rIdx === 7;

                    return (
                      <div
                        key={sq}
                        data-square={sq}
                        role="gridcell"
                        aria-label={`${sq}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ' empty'}`}
                        className={`editor-sq ${
                          isLight ? 'editor-sq--light' : 'editor-sq--dark'
                        } ${isErrorSq ? 'editor-sq--error' : ''} ${
                          isSelected ? 'editor-sq--selected' : ''
                        } ${isCursor ? 'editor-sq--cursor' : ''}`}
                        onClick={() => handleSquareClick(sq)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          removePieceOnSquare(sq);
                        }}
                        onPointerDown={(e) => {
                          if (e.pointerType === 'touch' && piece) {
                            longPressTimerRef.current = window.setTimeout(() => {
                              removePieceOnSquare(sq);
                              longPressTimerRef.current = null;
                            }, 520);
                          }
                        }}
                        onPointerUp={() => {
                          if (longPressTimerRef.current !== null) {
                            window.clearTimeout(longPressTimerRef.current);
                            longPressTimerRef.current = null;
                          }
                        }}
                        onPointerCancel={() => {
                          if (longPressTimerRef.current !== null) {
                            window.clearTimeout(longPressTimerRef.current);
                            longPressTimerRef.current = null;
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          droppedInsideBoardRef.current = true;
                          const raw = e.dataTransfer.getData(
                            'application/x-chess-editor-piece',
                          );
                          if (!raw) return;
                          try {
                            const payload = JSON.parse(raw) as
                              | { source: 'palette'; color: Color; type: PieceSymbol }
                              | { source: 'board'; from: Square };
                            if (payload.source === 'palette') {
                              placePieceOnSquare(sq, payload.color, payload.type);
                            } else if (payload.source === 'board') {
                              movePieceBetweenSquares(payload.from, sq);
                            }
                          } catch {
                            // Ignore malformed drag data
                          }
                        }}
                      >
                        {showRankCoord && (
                          <span
                            className={`editor-coord editor-coord--rank ${
                              isLight
                                ? 'editor-coord--on-light'
                                : 'editor-coord--on-dark'
                            }`}
                            aria-hidden="true"
                          >
                            {rank}
                          </span>
                        )}
                        {showFileCoord && (
                          <span
                            className={`editor-coord editor-coord--file ${
                              isLight
                                ? 'editor-coord--on-light'
                                : 'editor-coord--on-dark'
                            }`}
                            aria-hidden="true"
                          >
                            {file}
                          </span>
                        )}

                        {piece && (
                          <span
                            className="editor-sq__piece"
                            draggable
                            onDragStart={(e) => {
                              droppedInsideBoardRef.current = false;
                              e.dataTransfer.setData(
                                'application/x-chess-editor-piece',
                                JSON.stringify({ source: 'board', from: sq }),
                              );
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              if (!droppedInsideBoardRef.current) {
                                removePieceOnSquare(sq);
                              }
                            }}
                          >
                            <PieceSvg color={piece.color} type={piece.type} />
                          </span>
                        )}
                      </div>
                    );
                  }),
                )}

                {analysisLessonStep && (
                  <ArrowBubble
                    step={analysisLessonStep}
                    boardOrientation={orientation}
                    boardSize={boardSizePx}
                    isSpeaking={false}
                    showBubble={false}
                    stepIndex={0}
                    totalSteps={1}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Mobile inline piece palette under board (< 900px) */}
          <div className="editor-mobile-palette">
            <PiecePalette
              activeTool={activeTool}
              onSelectTool={(t) => {
                setActiveTool(t);
                setSelectedSquare(null);
              }}
            />
          </div>

          {/* Start Playing Panel */}
          <StartPlayingPanel
            isPlayable={validation.isPlayable}
            isLegal={validation.isLegal}
            playBlockedReason={validation.playBlockedReason}
            isAnalyzeOpen={analyzeOpen}
            onPlayBothSides={() => {
              if (!validation.isPlayable || !validation.normalizedFen) return;
              onStartSandbox(validation.normalizedFen);
            }}
            onPlayAgainstBot={() => {
              if (!validation.isPlayable || !validation.normalizedFen) return;
              setBotDialogOpen(true);
            }}
            onWatchEnginesFromHere={() => {
              if (!validation.isPlayable || !validation.normalizedFen) return;
              onStartWatchFromFen(validation.normalizedFen);
            }}
            onToggleAnalyze={() => {
              setAnalyzeOpen((prev) => {
                const next = !prev;
                if (!next && engineRef.current) {
                  engineRef.current.destroy();
                  engineRef.current = null;
                  engineInitRef.current = null;
                  setAnalyzeResult(null);
                }
                return next;
              });
            }}
            onCopyFen={handleCopyFen}
            onSavePosition={() => {
              setSaveName('');
              setSaveNote('');
              setSaveDialogOpen(true);
            }}
          />
        </section>

        {/* Right Side Column: Palette + Options + Validation + Optional Analysis / My Positions */}
        <aside className="side-column editor-side-column" aria-label="Editor controls and status">
          <div className="editor-side-scroll">
            {showingMyPositions ? (
              <MyPositions
                positions={savedPositions}
                onLoad={(pos) => {
                  const parsed = parseFenStrict(pos.fen);
                  if (parsed.ok && parsed.state) {
                    setCastlingNotice(null);
                    setFocusedIssueId(null);
                    commitState(() => parsed.state!);
                    setShowingMyPositions(false);
                    flashTransient(`Loaded "${pos.name}".`);
                  }
                }}
                onRename={(id, name, note) =>
                  setSavedPositions(renameSavedPosition(id, name, note))
                }
                onDelete={(id) => setSavedPositions(deleteSavedPosition(id))}
                onClose={() => setShowingMyPositions(false)}
              />
            ) : (
              <>
                <div className="editor-desktop-palette">
                  <PiecePalette
                    activeTool={activeTool}
                    onSelectTool={(t) => {
                      setActiveTool(t);
                      setSelectedSquare(null);
                    }}
                  />
                </div>

                {/* Live Validation Panel (reserved area — no layout shift) */}
                <ValidationPanel
                  validation={validation}
                  transientMessage={transientMessage}
                  focusedIssueId={focusedIssueId}
                  onFocusIssue={(issue: ValidationIssue) =>
                    setFocusedIssueId((prev) =>
                      prev === issue.id ? null : issue.id,
                    )
                  }
                  onApplyFix={(issue) => {
                    setFocusedIssueId(null);
                    commitState((draft) => applyValidationFix(draft, issue));
                  }}
                />

                {/* Inline Analysis Card (when "Analyze this position" is open) */}
                {analyzeOpen && (
                  <section
                    id="editor-analysis-card"
                    className="editor-analysis-card"
                    aria-label="Position analysis"
                  >
                    <div className="editor-analysis-card__head">
                      <strong>Position analysis</strong>
                      {activeAnalysisForCurrentFen && (
                        <span className="editor-analysis-card__eval">
                          {formatEvalText(activeAnalysisForCurrentFen.evaluation)}
                        </span>
                      )}
                    </div>
                    {!validation.isPlayable ? (
                      <p className="editor-analysis-card__body">
                        {validation.playBlockedReason ??
                          'No moves to analyze in this position.'}
                      </p>
                    ) : analyzeLoading ? (
                      <p className="editor-analysis-card__body">
                        <span className="spinner" aria-hidden="true" />{' '}
                        Finding best move…
                      </p>
                    ) : activeAnalysisForCurrentFen ? (
                      <>
                        <p className="editor-analysis-card__best">
                          Best move:{' '}
                          <strong>{activeAnalysisForCurrentFen.bestSan}</strong>
                        </p>
                        <p className="editor-analysis-card__body">
                          {activeAnalysisForCurrentFen.reason}
                        </p>
                        {activeAnalysisForCurrentFen.lineSan.length > 0 && (
                          <p className="editor-analysis-card__line">
                            {activeAnalysisForCurrentFen.lineSan.join(' ')}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="editor-analysis-card__body">
                        Ready to analyze.
                      </p>
                    )}
                  </section>
                )}

                {/* Position Options (Side to move, Castling, En passant, Counters) */}
                <PositionOptions
                  turn={state.turn}
                  castling={state.castling}
                  availableCastling={availableCastling}
                  castlingNotice={castlingNotice}
                  epSquare={state.epSquare}
                  legalEpTargets={legalEpTargets}
                  halfmove={state.halfmove}
                  fullmove={state.fullmove}
                  onTurnChange={(turn) => {
                    setFocusedIssueId(null);
                    commitState((draft) => ({ ...draft, turn }));
                  }}
                  onToggleCastling={(key: keyof CastlingRights) => {
                    setCastlingNotice(null);
                    commitState((draft) => ({
                      ...draft,
                      castling: {
                        ...draft.castling,
                        [key]: !draft.castling[key],
                      },
                    }));
                  }}
                  onEpChange={(epSquare) =>
                    commitState((draft) => ({ ...draft, epSquare }), {
                      autoCleanCastlingAndEp: false,
                    })
                  }
                  onHalfmoveChange={(halfmove) =>
                    commitState((draft) => ({ ...draft, halfmove }))
                  }
                  onFullmoveChange={(fullmove) =>
                    commitState((draft) => ({ ...draft, fullmove }))
                  }
                />

                {/* Live FEN readout */}
                <div className="editor-fen-box">
                  <span className="editor-field__label">Current FEN</span>
                  <code id="editor-fen-readout" className="editor-fen-code">
                    {validation.normalizedFen ?? currentFen}
                  </code>
                </div>
              </>
            )}
          </div>
        </aside>
      </main>

      {/* Save position modal */}
      {saveDialogOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-position-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSaveDialogOpen(false);
          }}
        >
          <div ref={saveDialogRef} className="modal-card modal-card--narrow">
            <div className="quick-popover__head">
              <h2
                id="save-position-title"
                className="modal-card__title modal-card__title--left"
              >
                Save position
              </h2>
              <button
                type="button"
                className="icon-close-btn"
                aria-label="Close"
                onClick={() => setSaveDialogOpen(false)}
              >
                <Icon name="x" size={14} />
              </button>
            </div>

            <div className="editor-save-form">
              <label className="editor-field" htmlFor="save-pos-name-input">
                <span className="editor-field__label">Name</span>
                <input
                  id="save-pos-name-input"
                  type="text"
                  className="text-input"
                  maxLength={80}
                  placeholder="e.g., Lucena rook endgame"
                  value={saveName}
                  autoFocus
                  onChange={(e) => setSaveName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSavePositionSubmit();
                  }}
                />
              </label>

              <label className="editor-field" htmlFor="save-pos-note-input">
                <span className="editor-field__label">Note (optional)</span>
                <input
                  id="save-pos-note-input"
                  type="text"
                  className="text-input"
                  maxLength={280}
                  placeholder="Key idea or goal to practice"
                  value={saveNote}
                  onChange={(e) => setSaveNote(e.target.value)}
                />
              </label>
            </div>

            <div className="confirm-dialog__actions">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setSaveDialogOpen(false)}
              >
                Cancel
              </button>
              <button
                id="save-pos-confirm-btn"
                type="button"
                className="btn btn--accent btn--sm"
                onClick={handleSavePositionSubmit}
              >
                Save position
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bot setup dialog */}
      {botDialogOpen && validation.normalizedFen && (
        <BotSetupDialog
          startFen={validation.normalizedFen}
          turnInFen={state.turn}
          onStart={(setup) => {
            setBotDialogOpen(false);
            setHasUnsavedChanges(false);
            onStartBotGame(setup);
          }}
          onCancel={() => setBotDialogOpen(false)}
        />
      )}

      {/* Leave editor confirmation when unsaved edits exist */}
      {pendingLeaveTarget !== null && (
        <ConfirmDialog
          title="Leave the board editor?"
          message="You have unsaved edits. Your draft is saved automatically, so you can return later, or stay to save it to My positions."
          confirmLabel="Yes, leave"
          cancelLabel="No, keep editing"
          onConfirm={() => {
            const t = pendingLeaveTarget;
            setPendingLeaveTarget(null);
            if (t === 'home') onGoHome();
            else onOpenPuzzles();
          }}
          onCancel={() => setPendingLeaveTarget(null)}
        />
      )}
    </div>
  );
}
