import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { Square } from 'chess.js';
import {
  Chessboard,
  type Arrow,
  type ChessboardOptions,
  type SquareRenderer,
} from 'react-chessboard';
import type { MoveMark } from '../analysis/types';
import type { LessonStep } from '../coach/lessons';
import type { BoardOrientation, LastMove, LegalTarget } from '../game/types';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion';
import { usePieceRenderers } from '../pieces/pieceSet';
import { Icon } from './Icons';
import { LessonOverlay } from './LessonOverlay';
import { MoveBadge } from './MoveBadge';

interface BoardProps {
  fen: string;
  boardOrientation: BoardOrientation;
  boardSizePx?: number;
  isInteractive: boolean;
  lastMove: LastMove | null;
  checkedKingSquare: Square | null;
  selectedSquare: Square | null;
  legalTargets: LegalTarget[];
  badgeSquare: Square | null;
  badgeClass: MoveMark | null;
  arrows: Arrow[];
  hintFromSquare: Square | null;
  /** Arrows, highlights and ghost pieces for the active coach lesson step (coach text is never drawn on the board). */
  lessonStep: LessonStep | null;
  /** Keep the move-class badge visible even when an arrow/lesson overlay is active (used in Review). */
  showBadgeWithOverlay?: boolean;
  /** Highlight board with a dashed green border and "Coach's idea, not the real game" banner during line previews. */
  isCoachPreviewActive?: boolean;
  onExitCoachPreview?: () => void;
  overlay?: ReactNode;
  canDragPiece: (square: Square | null) => boolean;
  onPieceDrop: (sourceSquare: Square, targetSquare: Square | null) => boolean;
  onPieceDragStart: (square: Square | null) => void;
  onSquareClick: (square: Square) => void;
}

/** Piece slide duration for every move on the board (player, bot, step-through). */
const PIECE_ANIMATION_MS = 180;

/** Board letters and numbers that stay clear of the pieces on squares under 46px. */
const SMALL_COORDS = {
  alphaNotationStyle: { fontSize: '10px', position: 'absolute', bottom: 0, right: 2, userSelect: 'none' },
  numericNotationStyle: { fontSize: '10px', position: 'absolute', top: 1, left: 2, userSelect: 'none' },
} satisfies Partial<ChessboardOptions>;

function mapArrowColorToToken(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('235') || lower.includes('eb5757') || lower.includes('red')) {
    return 'var(--arrow-red)';
  }
  if (lower.includes('92') || lower.includes('5cc46a') || lower.includes('green')) {
    return 'var(--arrow-green)';
  }
  return 'var(--arrow-blue)';
}

export function Board({
  fen,
  boardOrientation,
  boardSizePx,
  isInteractive,
  lastMove,
  checkedKingSquare,
  selectedSquare,
  legalTargets,
  badgeSquare,
  badgeClass,
  arrows,
  hintFromSquare,
  lessonStep,
  showBadgeWithOverlay = false,
  isCoachPreviewActive = false,
  onExitCoachPreview,
  overlay,
  canDragPiece,
  onPieceDrop,
  onPieceDragStart,
  onSquareClick,
}: BoardProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const pieces = usePieceRenderers();
  const [measuredSize, setMeasuredSize] = useState(0);

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;

    const updateSize = () => {
      setMeasuredSize(element.clientWidth);
    };

    updateSize();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width !== undefined) {
        setMeasuredSize(width);
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const legalTargetMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const t of legalTargets) {
      map.set(t.square, t.isCapture);
    }
    return map;
  }, [legalTargets]);

  const squareStyles = useMemo<Record<string, CSSProperties>>(() => {
    const styles: Record<string, CSSProperties> = {};

    const mergeStyle = (square: Square, patch: CSSProperties) => {
      styles[square] = { ...styles[square], ...patch };
    };

    if (lastMove) {
      mergeStyle(lastMove.from, { backgroundColor: 'var(--sq-last-move)' });
      mergeStyle(lastMove.to, { backgroundColor: 'var(--sq-last-move)' });
    }

    if (badgeSquare && badgeClass) {
      mergeStyle(badgeSquare, {
        backgroundColor: `var(--class-${badgeClass}-bg)`,
        boxShadow: `inset 0 0 0 2px var(--class-${badgeClass})`,
      });
    }

    if (hintFromSquare) {
      mergeStyle(hintFromSquare, {
        backgroundColor: 'var(--sq-hint)',
        boxShadow: 'inset 0 0 0 3px var(--sq-hint-ring)',
      });
    }

    if (checkedKingSquare) {
      mergeStyle(checkedKingSquare, {
        backgroundColor: 'var(--sq-check)',
        boxShadow: 'inset 0 0 0 2px var(--class-blunder)',
      });
    }

    if (selectedSquare) {
      mergeStyle(selectedSquare, {
        backgroundColor: 'var(--sq-selected)',
      });
    }

    for (const target of legalTargets) {
      mergeStyle(target.square, { cursor: 'pointer' });
    }

    return styles;
  }, [
    badgeClass,
    badgeSquare,
    checkedKingSquare,
    hintFromSquare,
    lastMove,
    legalTargets,
    selectedSquare,
  ]);

  const themedArrows = useMemo<Arrow[]>(
    () =>
      arrows.map((arrow) => ({
        ...arrow,
        color: mapArrowColorToToken(arrow.color),
      })),
    [arrows],
  );

  // react-chessboard only applies its own `squareStyles` option when there is
  // no custom renderer, so the highlights are drawn here.
  const squareRenderer = useMemo<SquareRenderer>(() => {
    return ({ square, children }) => {
      const isCapture = legalTargetMap.get(square);
      return (
        <div className="board-sq-inner" style={squareStyles[square]}>
          {children}
          {isCapture !== undefined && (
            <span
              className={
                isCapture ? 'sq-target-ring' : 'sq-target-dot'
              }
              aria-hidden="true"
            />
          )}
        </div>
      );
    };
  }, [legalTargetMap, squareStyles]);

  const effectiveSize = boardSizePx && boardSizePx > 0 ? boardSizePx : measuredSize;
  const hasSmallSquares = effectiveSize > 0 && effectiveSize / 8 < 46;

  const options = useMemo<ChessboardOptions>(
    () => ({
      id: 'chess-coach-board',
      position: fen,
      pieces,
      boardOrientation,
      arrows: themedArrows,
      allowDragging: isInteractive,
      allowDrawingArrows: false,
      dragActivationDistance: 4,
      animationDurationInMs: PIECE_ANIMATION_MS,
      showAnimations: !prefersReducedMotion,
      lightSquareStyle: { backgroundColor: 'var(--board-light)' },
      darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
      lightSquareNotationStyle: {
        color: 'var(--board-coord-light)',
        fontWeight: 700,
      },
      darkSquareNotationStyle: {
        color: 'var(--board-coord-dark)',
        fontWeight: 700,
      },
      ...(hasSmallSquares ? SMALL_COORDS : null),
      dropSquareStyle: {
        boxShadow: 'inset 0 0 0 2px var(--sq-drop-ring)',
      },
      boardStyle: {
        borderRadius: 'var(--board-radius)',
        overflow: 'hidden',
        boxShadow: 'var(--board-case)',
      },
      squareRenderer,
      canDragPiece: ({ square }) => canDragPiece(square as Square | null),
      onPieceDrag: ({ square }) => onPieceDragStart(square as Square | null),
      onPieceDrop: ({ sourceSquare, targetSquare }) =>
        onPieceDrop(sourceSquare as Square, targetSquare as Square | null),
      onSquareClick: ({ square }) => onSquareClick(square as Square),
    }),
    [
      boardOrientation,
      canDragPiece,
      fen,
      hasSmallSquares,
      isInteractive,
      onPieceDragStart,
      onPieceDrop,
      onSquareClick,
      pieces,
      prefersReducedMotion,
      squareRenderer,
      themedArrows,
    ],
  );

  return (
    <div
      ref={frameRef}
      className={`board-frame ${
        isCoachPreviewActive ? 'board-frame--coach-preview' : ''
      }`}
      style={
        boardSizePx && boardSizePx > 0
          ? { width: `${boardSizePx}px`, height: `${boardSizePx}px` }
          : undefined
      }
    >
      <Chessboard options={options} />
      {isCoachPreviewActive && (
        <div
          id="coach-preview-board-banner"
          className="coach-preview-banner"
          role="status"
        >
          <span className="coach-preview-banner__label">
            <Icon name="lightbulb" size={12} />
            <span>Coach&rsquo;s idea, not the real game</span>
          </span>
          {onExitCoachPreview && (
            <button
              id="coach-preview-banner-exit-btn"
              type="button"
              className="btn btn--xs"
              onClick={onExitCoachPreview}
            >
              <Icon name="x" size={11} />
              <span>Exit preview</span>
            </button>
          )}
        </div>
      )}
      {badgeSquare && badgeClass && (showBadgeWithOverlay || !lessonStep) && (
        <MoveBadge
          key={`${badgeSquare}-${badgeClass}`}
          square={badgeSquare}
          moveClass={badgeClass}
          boardOrientation={boardOrientation}
          boardSize={effectiveSize}
        />
      )}
      {lessonStep && (
        <LessonOverlay
          step={lessonStep}
          boardOrientation={boardOrientation}
          boardSize={effectiveSize}
        />
      )}
      {overlay}
    </div>
  );
}
