import type { ReactNode } from 'react';
import type { Square } from 'chess.js';
import { MOVE_CLASS_META, type MoveClass } from '../analysis/types';
import type { BoardOrientation } from '../game/types';

interface MoveBadgeProps {
  square: Square;
  moveClass: MoveClass;
  boardOrientation: BoardOrientation;
  boardSize: number;
}

const GLYPH_STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** "?" drawn in a 16x16 box, scaled/offset by the caller. */
function QuestionMark({ dx = 0, scale = 1 }: { dx?: number; scale?: number }) {
  return (
    <g transform={`translate(${dx} 0) translate(8 8) scale(${scale}) translate(-8 -8)`}>
      <path
        d="M5.2 5.6a2.8 2.8 0 1 1 4.1 2.5c-.8.4-1.3 1-1.3 1.9v.4"
        strokeWidth={2.3}
        {...GLYPH_STROKE}
      />
      <circle cx={8} cy={13.1} r={1.25} fill="currentColor" />
    </g>
  );
}

/** "!" drawn in a 16x16 box, scaled/offset by the caller. */
function ExclamationMark({ dx = 0, scale = 1 }: { dx?: number; scale?: number }) {
  return (
    <g transform={`translate(${dx} 0) translate(8 8) scale(${scale}) translate(-8 -8)`}>
      <path d="M8 3v6.6" strokeWidth={2.4} {...GLYPH_STROKE} />
      <circle cx={8} cy={13.1} r={1.25} fill="currentColor" />
    </g>
  );
}

/**
 * Move-classification glyph as a small original SVG icon (star, checks,
 * question/exclamation marks). Colour comes from `currentColor`.
 */
export function MoveClassGlyph({
  moveClass,
  size = 11,
}: {
  moveClass: MoveClass;
  size?: number;
}) {
  let content: ReactNode;
  switch (moveClass) {
    case 'great':
      content = (
        <path
          d="M8 1.9l1.8 3.8 4.1.5-3 2.8.8 4.1L8 11.1l-3.7 2 .8-4.1-3-2.8 4.1-.5z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={0.8}
          strokeLinejoin="round"
        />
      );
      break;
    case 'best':
      content = (
        <path d="M3 8.4l3.1 3.1L13 4.6" strokeWidth={2.6} {...GLYPH_STROKE} />
      );
      break;
    case 'good':
      content = (
        <path d="M3.6 8.6l2.8 2.8 6-6" strokeWidth={2.1} {...GLYPH_STROKE} />
      );
      break;
    case 'inaccuracy':
      content = (
        <>
          <QuestionMark dx={-2.6} scale={0.92} />
          <ExclamationMark dx={3.6} scale={0.92} />
        </>
      );
      break;
    case 'mistake':
      content = <QuestionMark />;
      break;
    case 'blunder':
      content = (
        <>
          <QuestionMark dx={-3} scale={0.88} />
          <QuestionMark dx={3} scale={0.88} />
        </>
      );
      break;
  }

  return (
    <svg
      className="move-class-glyph"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      data-glyph={moveClass}
    >
      {content}
    </svg>
  );
}

export function MoveBadge({
  square,
  moveClass,
  boardOrientation,
  boardSize,
}: MoveBadgeProps) {
  if (boardSize <= 0) {
    return null;
  }

  const fileIndex = square.charCodeAt(0) - 97;
  const rankIndex = Number(square[1]) - 1;

  const col = boardOrientation === 'white' ? fileIndex : 7 - fileIndex;
  const row = boardOrientation === 'white' ? 7 - rankIndex : rankIndex;

  const squareSize = boardSize / 8;
  const badgeSize = Math.max(17, Math.min(24, Math.round(squareSize * 0.34)));

  const rawLeft = (col + 1) * squareSize - badgeSize + 2;
  const rawTop = row * squareSize - 2;

  const left = Math.max(2, Math.min(boardSize - badgeSize - 2, rawLeft));
  const top = Math.max(2, Math.min(boardSize - badgeSize - 2, rawTop));

  const meta = MOVE_CLASS_META[moveClass];

  return (
    <div
      className="move-badge"
      data-square={square}
      data-move-class={moveClass}
      role="img"
      aria-label={`${meta.label} move on ${square}`}
      title={`${meta.label} (${square})`}
      style={{
        left: `${left}px`,
        top: `${top}px`,
        width: `${badgeSize}px`,
        height: `${badgeSize}px`,
        backgroundColor: `var(--class-${moveClass})`,
        fontSize: `${Math.round(badgeSize * 0.52)}px`,
      }}
    >
      <MoveClassGlyph
        moveClass={moveClass}
        size={Math.max(10, Math.round(badgeSize * 0.54))}
      />
    </div>
  );
}
