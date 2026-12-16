import type { CSSProperties } from 'react';
import type { Square } from 'chess.js';
import type { LessonArrow, LessonColor, LessonStep } from '../coach/lessons';
import type { BoardOrientation } from '../game/types';
import { GhostPieceSvg } from './GhostPieceSvg';
import { Icon } from './Icons';

interface ArrowBubbleProps {
  step: LessonStep;
  boardOrientation: BoardOrientation;
  boardSize: number;
  isSpeaking: boolean;
  showBubble: boolean;
  stepIndex: number;
  totalSteps: number;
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

function SolidArrowMiniIcon() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="arrow-chip__icon"
    >
      <line
        x1="2"
        y1="8"
        x2="11"
        y2="8"
        stroke="var(--played-outline)"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <line
        x1="2"
        y1="8"
        x2="11"
        y2="8"
        stroke="var(--played)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <polygon
        points="15,8 10,4.5 10,11.5"
        fill="var(--played)"
        stroke="var(--played-outline)"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface PlacedChip {
  key: string;
  arrow: LessonArrow;
  left: number;
  top: number;
}

export function ArrowBubble({
  step,
  boardOrientation,
  boardSize,
  isSpeaking,
  showBubble,
  stepIndex,
  totalSteps,
}: ArrowBubbleProps) {
  if (boardSize <= 0) {
    return null;
  }

  const sqSize = boardSize / 8;
  const strokeWidth = Math.max(5, Math.min(9.5, sqSize * 0.13));
  const headLength = Math.max(13, Math.min(21, sqSize * 0.29));
  const headHalfWidth = headLength * 0.6;

  const anchor = getSquareMetrics(step.bubbleSquare, boardOrientation, boardSize);
  const bubbleMargin = 8;
  const cloudTailGap = 16;
  const bubbleWidth = Math.min(248, Math.max(164, boardSize - bubbleMargin * 2));
  const bubbleLeft = Math.max(
    bubbleMargin,
    Math.min(boardSize - bubbleWidth - bubbleMargin, anchor.cx - bubbleWidth / 2),
  );

  const placeAbove = anchor.row >= 4;
  const tailLeft = Math.max(
    22,
    Math.min(bubbleWidth - 22, anchor.cx - bubbleLeft),
  );

  const bubblePositionStyle: CSSProperties = placeAbove
    ? {
        left: `${bubbleLeft}px`,
        bottom: `${Math.max(
          bubbleMargin + cloudTailGap,
          Math.min(boardSize - 92, boardSize - anchor.top + cloudTailGap),
        )}px`,
        width: `${bubbleWidth}px`,
      }
    : {
        left: `${bubbleLeft}px`,
        top: `${Math.max(
          bubbleMargin + cloudTailGap,
          Math.min(boardSize - 92, anchor.top + sqSize + cloudTailGap),
        )}px`,
        width: `${bubbleWidth}px`,
      };

  const bubbleAccent = COLOR_TOKEN[step.bubbleColor];

  // Collect played-move from-square rings and coach ghost pieces
  const playedFromSquares = step.arrows.filter((a) => a.style === 'played');
  const ghostPieces = step.arrows
    .filter((a) => a.style === 'coach' && a.ghostPiece)
    .map((a, idx) => ({
      key: `${step.id}-ghost-${a.ghostPiece!.square}-${idx}`,
      ghost: a.ghostPiece!,
      owner: a.owner ?? 'bestMove',
    }));

  // Compute clamped chip positions near each labeled arrow's destination, avoiding overlap
  const placedChips: PlacedChip[] = [];
  const chipHeight = 24;
  const chipMargin = 5;

  for (let idx = 0; idx < step.arrows.length; idx += 1) {
    const arrow = step.arrows[idx];
    if (!arrow.label) continue;
    const end = getSquareMetrics(arrow.to, boardOrientation, boardSize);
    const estWidth = Math.min(
      boardSize - chipMargin * 2,
      Math.max(92, arrow.label.length * 6.8 + 26),
    );
    const left = Math.max(
      chipMargin,
      Math.min(boardSize - estWidth - chipMargin, end.cx - estWidth / 2),
    );
    // Place chip above destination on lower ranks, below on upper ranks
    const preferredTop =
      end.row >= 4 ? end.top - chipHeight - 4 : end.top + sqSize + 4;
    let top = Math.max(
      chipMargin,
      Math.min(boardSize - chipHeight - chipMargin, preferredTop),
    );

    // Avoid overlapping an already placed chip
    for (const prev of placedChips) {
      const horizOverlap = Math.abs(prev.left - left) < estWidth * 0.85;
      const vertOverlap = Math.abs(prev.top - top) < chipHeight + 3;
      if (horizOverlap && vertOverlap) {
        const altBelow = prev.top + chipHeight + 4;
        const altAbove = prev.top - chipHeight - 4;
        if (altBelow + chipHeight <= boardSize - chipMargin) {
          top = altBelow;
        } else if (altAbove >= chipMargin) {
          top = altAbove;
        }
      }
    }

    placedChips.push({
      key: `${step.id}-chip-${arrow.from}-${arrow.to}-${arrow.style ?? 'default'}-${idx}`,
      arrow,
      left,
      top,
    });
  }

  return (
    <div
      className="lesson-overlay"
      aria-live="polite"
      data-lesson-step={step.id}
    >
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

      {/* Arrow label chips ("You played e3", "Coach suggests Nxd5", "Threat: Nxc6") */}
      {placedChips.map(({ key, arrow, left, top }) => {
        const chipKind = arrow.style ?? 'coach';
        return (
          <div
            key={key}
            className={`arrow-label-chip arrow-label-chip--${chipKind}`}
            data-arrow-chip={chipKind}
            data-arrow-chip-owner={arrow.owner ?? 'lesson'}
            style={{ left: `${left}px`, top: `${top}px` }}
          >
            {chipKind === 'played' ? (
              <SolidArrowMiniIcon />
            ) : chipKind === 'threat' ? (
              <Icon name="alert" size={11} className="arrow-chip__icon" />
            ) : (
              <Icon name="lightbulb" size={11} className="arrow-chip__icon" />
            )}
            <span className="arrow-label-chip__text">{arrow.label}</span>
          </div>
        );
      })}

      {/* Anchored Translucent Cloud Speech Bubble */}
      {showBubble && step.text.trim().length > 0 && (
        <div
          className={`speech-bubble ${
            placeAbove ? 'speech-bubble--above' : 'speech-bubble--below'
          }`}
          data-bubble-square={step.bubbleSquare}
          style={{
            ...bubblePositionStyle,
            borderColor: `color-mix(in srgb, ${bubbleAccent} 68%, var(--bubble-border))`,
          }}
        >
          <span
            className={`speech-bubble__cloud-dot speech-bubble__cloud-dot--lg ${
              placeAbove
                ? 'speech-bubble__cloud-dot--bottom-lg'
                : 'speech-bubble__cloud-dot--top-lg'
            }`}
            style={{
              left: `${tailLeft}px`,
              borderColor: `color-mix(in srgb, ${bubbleAccent} 68%, var(--bubble-border))`,
            }}
            aria-hidden="true"
          />
          <span
            className={`speech-bubble__cloud-dot speech-bubble__cloud-dot--sm ${
              placeAbove
                ? 'speech-bubble__cloud-dot--bottom-sm'
                : 'speech-bubble__cloud-dot--top-sm'
            }`}
            style={{
              left: `${tailLeft}px`,
              borderColor: `color-mix(in srgb, ${bubbleAccent} 68%, var(--bubble-border))`,
            }}
            aria-hidden="true"
          />

          <div className="speech-bubble__meta">
            <span className="speech-bubble__coach-chip">
              <Icon name="coach" size={11} />
              <span>Coach</span>
            </span>
            <span
              className="speech-bubble__accent-dot"
              style={{ backgroundColor: bubbleAccent }}
              aria-hidden="true"
            />
            <span className="speech-bubble__step-badge">
              {stepIndex + 1} / {totalSteps}
            </span>
            {isSpeaking && (
              <span className="speech-bubble__speaking" aria-label="Speaking">
                <Icon name="volumeOn" size={12} />
                Speaking
              </span>
            )}
          </div>

          <p className="speech-bubble__text">{step.text}</p>
        </div>
      )}
    </div>
  );
}
