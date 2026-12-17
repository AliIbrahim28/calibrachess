import type { CSSProperties } from 'react';
import type { Square } from 'chess.js';
import type { LessonColor, LessonStep } from '../coach/lessons';
import type { BoardOrientation } from '../game/types';
import { GhostPieceSvg } from './GhostPieceSvg';

interface LessonOverlayProps {
  step: LessonStep;
  boardOrientation: BoardOrientation;
  boardSize: number;
}

const COLOR_TOKEN: Record<LessonColor, string> = {
  blue: 'var(--class-best)',
  green: 'var(--class-good)',
  yellow: 'var(--class-inaccuracy)',
  orange: 'var(--class-mistake)',
  red: 'var(--class-blunder)',
};

const BG_TOKEN: Record<LessonColor, string> = {
  blue: 'var(--class-best-bg)',
  green: 'var(--class-good-bg)',
  yellow: 'var(--class-inaccuracy-bg)',
  orange: 'var(--class-mistake-bg)',
  red: 'var(--class-blunder-bg)',
};

const ARROW_TOKEN: Record<LessonColor, string> = {
  blue: 'var(--arrow-blue)',
  green: 'var(--arrow-green)',
  yellow: 'var(--arrow-yellow)',
  orange: 'var(--arrow-orange)',
  red: 'var(--arrow-red)',
};

function getSquareMetrics(
  square: Square,
  orientation: BoardOrientation,
  boardSize: number,
) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;
  const sqSize = boardSize / 8;

  return {
    col,
    row,
    sqSize,
    left: col * sqSize,
    top: row * sqSize,
    cx: (col + 0.5) * sqSize,
    cy: (row + 0.5) * sqSize,
  };
}

/**
 * Board overlay for a coach lesson step: square highlights, played/coach/threat
 * arrows and ghost pieces. No words render on the board (Batch 4): what an
 * arrow means is said in the coach feed beside the board.
 */
export function LessonOverlay({
  step,
  boardOrientation,
  boardSize,
}: LessonOverlayProps) {
  if (boardSize <= 0) {
    return null;
  }

  const sqSize = boardSize / 8;
  const strokeWidth = Math.max(5, Math.min(9.5, sqSize * 0.13));
  const headLength = Math.max(13, Math.min(21, sqSize * 0.29));
  const headHalfWidth = headLength * 0.6;

  // Collect played-move from-square rings and coach ghost pieces
  const playedFromSquares = step.arrows.filter((a) => a.style === 'played');
  const ghostPieces = step.arrows
    .filter((a) => a.style === 'coach' && a.ghostPiece)
    .map((a, idx) => ({
      key: `${step.id}-ghost-${a.ghostPiece!.square}-${idx}`,
      ghost: a.ghostPiece!,
      owner: a.owner ?? 'bestMove',
    }));

  return (
    <div className="lesson-overlay" data-lesson-step={step.id}>
      {/* Flat square highlights */}
      {step.highlights.map((hl, idx) => {
        const m = getSquareMetrics(hl.square, boardOrientation, boardSize);
        const borderVar = COLOR_TOKEN[hl.color];
        const fillVar = BG_TOKEN[hl.color];
        return (
          <div
            key={`${step.id}-hl-${hl.square}-${idx}`}
            className="lesson-highlight"
            data-highlight-square={hl.square}
            data-highlight-owner={hl.owner ?? 'lesson'}
            style={{
              left: `${m.left}px`,
              top: `${m.top}px`,
              width: `${m.sqSize}px`,
              height: `${m.sqSize}px`,
              borderColor: borderVar,
              backgroundColor: fillVar,
            }}
          />
        );
      })}

      {/* Thin 2px from-square ring for played moves */}
      {playedFromSquares.map((arrow, idx) => {
        const m = getSquareMetrics(arrow.from, boardOrientation, boardSize);
        return (
          <div
            key={`${step.id}-played-from-${arrow.from}-${idx}`}
            className="played-from-ring"
            data-played-from-square={arrow.from}
            style={{
              left: `${m.left}px`,
              top: `${m.top}px`,
              width: `${m.sqSize}px`,
              height: `${m.sqSize}px`,
            }}
          />
        );
      })}

      {/* Translucent ~55% ghost pieces with dashed blue ring for coach suggestions */}
      {ghostPieces.map(({ key, ghost, owner }) => {
        const m = getSquareMetrics(ghost.square, boardOrientation, boardSize);
        const pieceSize = Math.max(18, Math.round(m.sqSize * 0.84));
        return (
          <div
            key={key}
            className="ghost-piece"
            data-ghost-piece={`${ghost.color}${ghost.type}@${ghost.square}`}
            data-ghost-owner={owner}
            style={{
              left: `${m.left}px`,
              top: `${m.top}px`,
              width: `${m.sqSize}px`,
              height: `${m.sqSize}px`,
            }}
          >
            <GhostPieceSvg
              type={ghost.type}
              color={ghost.color}
              size={pieceSize}
            />
          </div>
        );
      })}

      {/* SVG Arrows: Played (solid ink + 2px light outline), Coach (dashed blue), Threat (dashed red) */}
      {step.arrows.length > 0 && (
        <svg
          className="lesson-arrows-svg"
          width={boardSize}
          height={boardSize}
          viewBox={`0 0 ${boardSize} ${boardSize}`}
          aria-hidden="true"
        >
          {step.arrows.map((arrow, idx) => {
            const start = getSquareMetrics(
              arrow.from,
              boardOrientation,
              boardSize,
            );
            const end = getSquareMetrics(arrow.to, boardOrientation, boardSize);
            const dx = end.cx - start.cx;
            const dy = end.cy - start.cy;
            const dist = Math.hypot(dx, dy);
            if (dist < 1) return null;

            const ux = dx / dist;
            const uy = dy / dist;
            const px = -uy;
            const py = ux;

            const offset = arrow.parallelOffsetPx ?? 0;
            const ox = px * offset;
            const oy = py * offset;

            const tipOffset = sqSize * 0.14;
            const tipX = end.cx - ux * tipOffset + ox;
            const tipY = end.cy - uy * tipOffset + oy;

            const baseX = tipX - ux * headLength;
            const baseY = tipY - uy * headLength;

            const shaftStartX = start.cx + ux * (sqSize * 0.12) + ox;
            const shaftStartY = start.cy + uy * (sqSize * 0.12) + oy;
            const shaftLen = Math.max(
              1,
              Math.hypot(baseX - shaftStartX, baseY - shaftStartY),
            );

            const p1x = tipX;
            const p1y = tipY;
            const p2x = baseX + px * headHalfWidth;
            const p2y = baseY + py * headHalfWidth;
            const p3x = baseX - px * headHalfWidth;
            const p3y = baseY - py * headHalfWidth;
            const headPoints = `${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y}`;

            const styleKind = arrow.style;

            if (styleKind === 'played') {
              return (
                <g
                  key={`${step.id}-arrow-${arrow.from}-${arrow.to}-played-${idx}`}
                  data-lesson-arrow={`${arrow.from}-${arrow.to}`}
                  data-arrow-color="played"
                  data-arrow-style="played"
                  data-arrow-owner={arrow.owner ?? 'played'}
                  aria-label={arrow.ariaLabel ?? 'Played in the game'}
                >
                  {/* 2px light outline behind solid dark ink for contrast on light and dark squares */}
                  <line
                    x1={shaftStartX}
                    y1={shaftStartY}
                    x2={baseX}
                    y2={baseY}
                    stroke="var(--played-outline)"
                    strokeWidth={strokeWidth + 4}
                    strokeLinecap="round"
                  />
                  <polygon
                    points={headPoints}
                    fill="var(--played-outline)"
                    stroke="var(--played-outline)"
                    strokeWidth="4"
                    strokeLinejoin="round"
                  />
                  {/* Flat dark ink solid arrow */}
                  <line
                    x1={shaftStartX}
                    y1={shaftStartY}
                    x2={baseX}
                    y2={baseY}
                    stroke="var(--played)"
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                  />
                  <polygon points={headPoints} fill="var(--played)" />
                </g>
              );
            }

            if (styleKind === 'coach' || styleKind === 'threat') {
              const strokeVar =
                styleKind === 'threat'
                  ? 'var(--class-blunder)'
                  : 'var(--class-best)';
              const dataColor = styleKind === 'threat' ? 'red' : 'blue';
              return (
                <g
                  key={`${step.id}-arrow-${arrow.from}-${arrow.to}-${styleKind}-${idx}`}
                  data-lesson-arrow={`${arrow.from}-${arrow.to}`}
                  data-arrow-color={dataColor}
                  data-arrow-style={styleKind}
                  data-arrow-owner={arrow.owner ?? 'bestMove'}
                  aria-label={
                    arrow.ariaLabel ??
                    (styleKind === 'threat' ? 'Threat' : 'Coach suggestion')
                  }
                >
                  <line
                    className="lesson-arrow__dashed-shaft"
                    x1={shaftStartX}
                    y1={shaftStartY}
                    x2={baseX}
                    y2={baseY}
                    stroke={strokeVar}
                    strokeWidth={strokeWidth}
                    strokeLinecap="butt"
                    strokeDasharray="6 4"
                  />
                  <polygon
                    className="lesson-arrow__head"
                    points={headPoints}
                    fill={strokeVar}
                  />
                </g>
              );
            }

            // Default Play/Watch lesson arrow (unchanged)
            const strokeVar = ARROW_TOKEN[arrow.color];
            return (
              <g
                key={`${step.id}-arrow-${arrow.from}-${arrow.to}-${arrow.color}-${idx}`}
                data-lesson-arrow={`${arrow.from}-${arrow.to}`}
                data-arrow-color={arrow.color}
                data-arrow-owner={arrow.owner ?? 'lesson'}
              >
                <line
                  className="lesson-arrow__shaft"
                  x1={shaftStartX}
                  y1={shaftStartY}
                  x2={baseX}
                  y2={baseY}
                  stroke={strokeVar}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={shaftLen}
                  style={
                    {
                      '--arrow-len': `${shaftLen}`,
                    } as CSSProperties
                  }
                />
                <polygon
                  className="lesson-arrow__head"
                  points={headPoints}
                  fill={strokeVar}
                />
              </g>
            );
          })}
        </svg>
      )}

      {step.arrows.some((arrow) => arrow.label) && (
        <ul className="sr-only">
          {step.arrows.map((arrow, idx) =>
            arrow.label ? <li key={`${step.id}-label-${idx}`}>{arrow.label}</li> : null,
          )}
        </ul>
      )}
    </div>
  );
}
