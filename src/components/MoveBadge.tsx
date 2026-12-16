import type { Square } from 'chess.js';
import { MOVE_CLASS_META, type MoveClass } from '../analysis/types';
import type { BoardOrientation } from '../game/types';
import { Icon } from './Icons';

interface MoveBadgeProps {
  square: Square;
  moveClass: MoveClass;
  boardOrientation: BoardOrientation;
  boardSize: number;
}

export function MoveClassGlyph({
  moveClass,
  size = 11,
}: {
  moveClass: MoveClass;
  size?: number;
}) {
  if (moveClass === 'great') {
    return <Icon name="star" size={size} strokeWidth={2.4} />;
  }
  if (moveClass === 'best' || moveClass === 'good') {
    return <Icon name="check" size={size} strokeWidth={2.6} />;
  }
  return <>{MOVE_CLASS_META[moveClass].badge}</>;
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
