import { useEffect, useRef } from 'react';
import {
  MOVE_MARK_META,
  markFor,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import type { MovePair } from '../game/types';
import { Icon } from './Icons';
import { MoveClassGlyph } from './MoveBadge';

interface MoveListProps {
  movePairs: MovePair[];
  moveRecordsByPly: Record<number, ClassifiedMoveRecord>;
  /** Known opening moves at the start of the game; they read "Book". */
  bookPlies: number;
  viewIndex: number;
  isLive: boolean;
  onSelectMove: (ply: number) => void;
  onBackToLive: () => void;
  onWhyMove?: (ply: number) => void;
}

export function MoveList({
  movePairs,
  moveRecordsByPly,
  bookPlies,
  viewIndex,
  isLive,
  onSelectMove,
  onBackToLive,
  onWhyMove,
}: MoveListProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);

  // Scroll ONLY the move-list container (never the window/page).
  useEffect(() => {
    const container = scrollContainerRef.current;
    const target = activeMoveRef.current;
    if (!container) return;

    if (!target) {
      container.scrollTop = 0;
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const relativeTop = targetRect.top - containerRect.top + container.scrollTop;
    const relativeBottom = relativeTop + targetRect.height;

    if (relativeTop < container.scrollTop) {
      container.scrollTop = relativeTop;
    } else if (relativeBottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = relativeBottom - container.clientHeight;
    }
  }, [viewIndex, movePairs.length]);

  const renderMoveButton = (
    ply: number,
    san: string,
    isActive: boolean,
  ) => {
    const record = moveRecordsByPly[ply];
    const mark = record ? markFor(record, bookPlies) : null;
    const meta = mark ? MOVE_MARK_META[mark] : null;
    const canAskWhy = Boolean(onWhyMove && record && ply > 0);

    if (canAskWhy) {
      return (
        <div
          className={`move-list__cell-wrap ${isActive ? 'move-list__cell-wrap--active' : ''}`}
        >
          <button
            ref={isActive ? activeMoveRef : null}
            type="button"
            className={`move-list__btn ${isActive ? 'move-list__btn--active' : ''}`}
            data-ply={ply}
            data-move-class={mark ?? undefined}
            aria-current={isActive ? 'step' : undefined}
            title={meta ? `${san}: ${meta.label}` : san}
            onClick={() => onSelectMove(ply)}
          >
            <span className="move-list__san">{san}</span>
            {mark && (
              <span
                className="move-list__mark"
                style={{ color: `var(--class-${mark})` }}
                role="img"
                aria-label={meta?.label}
              >
                <MoveClassGlyph moveClass={mark} size={13} />
              </span>
            )}
          </button>
          <button
            type="button"
            className="move-list__why-btn"
            aria-label={`Why ${san}?`}
            title={`Why this move? (${san})`}
            onClick={(e) => {
              e.stopPropagation();
              onSelectMove(ply);
              onWhyMove?.(ply);
            }}
          >
            ?
          </button>
        </div>
      );
    }

    return (
      <button
        ref={isActive ? activeMoveRef : null}
        type="button"
        className={`move-list__btn ${isActive ? 'move-list__btn--active' : ''}`}
        data-ply={ply}
        data-move-class={mark ?? undefined}
        aria-current={isActive ? 'step' : undefined}
        title={meta ? `${san}: ${meta.label}` : san}
        onClick={() => onSelectMove(ply)}
      >
        <span className="move-list__san">{san}</span>
        {mark && (
          <span
            className="move-list__mark"
            style={{ color: `var(--class-${mark})` }}
            role="img"
            aria-label={meta?.label}
          >
            <MoveClassGlyph moveClass={mark} size={13} />
          </span>
        )}
      </button>
    );
  };

  return (
    <section className="move-panel" aria-label="Move history">
      <div className="move-panel__header">
        <div className="move-panel__title-group">
          <Icon name="list" size={14} />
          <h2 className="move-panel__title">Moves</h2>
          {!isLive && (
            <span className="move-panel__review-tag">History</span>
          )}
        </div>

        {!isLive && (
          <button
            type="button"
            className="btn btn--accent btn--xs"
            onClick={onBackToLive}
          >
            Back to live
          </button>
        )}
      </div>

      <div className="move-panel__columns" aria-hidden="true">
        <span>#</span>
        <span>White</span>
        <span>Black</span>
      </div>

      <div ref={scrollContainerRef} className="move-panel__scroll">
        {movePairs.length === 0 ? (
          <p className="move-panel__empty">No moves yet.</p>
        ) : (
          <ol className="move-list">
            {movePairs.map((pair) => {
              const whiteActive = pair.white
                ? viewIndex === pair.white.ply
                : false;
              const blackActive = pair.black
                ? viewIndex === pair.black.ply
                : false;

              return (
                <li key={pair.moveNumber} className="move-list__row">
                  <span className="move-list__num">{pair.moveNumber}.</span>

                  {pair.white ? (
                    renderMoveButton(pair.white.ply, pair.white.san, whiteActive)
                  ) : (
                    <span className="move-list__placeholder" aria-hidden="true">…</span>
                  )}

                  {pair.black ? (
                    renderMoveButton(pair.black.ply, pair.black.san, blackActive)
                  ) : (
                    <span className="move-list__placeholder" aria-hidden="true" />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
