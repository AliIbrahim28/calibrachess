import { useEffect, useRef, type ReactNode } from 'react';
import { MOVE_MARK_META } from '../../analysis/types';
import { MoveClassGlyph } from '../MoveBadge';
import { momentMoveLabel, type ReviewMoment } from './reviewMomentsModel';

const KIND_WORD: Record<ReviewMoment['kind'], string | null> = {
  mistake: null,
  'opponent-blunder': null,
  great: null,
  'turning-point': 'Turning point',
  current: null,
};

interface ReviewMomentsProps {
  rows: ReviewMoment[];
  /** Ply on the board; its row is drawn expanded. */
  activePly: number;
  /** "2 mistakes · 1 blunder" under the heading. */
  countsLine: string;
  onSelect: (ply: number) => void;
  /** The expanded body of the active row (verdict, steps, arrows, actions). */
  renderExpanded: () => ReactNode;
  /** Shown above the list (analysis banner, walkthrough controls). */
  lead?: ReactNode;
  /** Shown when the move list is at the start position. */
  startNote: ReactNode;
}

function classWord(row: ReviewMoment): string {
  if (row.moveClass) return MOVE_MARK_META[row.moveClass].label;
  return KIND_WORD[row.kind] ?? 'Move';
}

/**
 * The Review key-moments scoresheet. Each row is one move (number, SAN,
 * class word with its dot, a short reason). The row for the move on the
 * board opens in place to show the coach's card. Only the panel pane
 * scrolls to keep it in view, never the page, so the board stays still.
 */
export function ReviewMoments({
  rows,
  activePly,
  countsLine,
  onSelect,
  renderExpanded,
  lead,
  startNote,
}: ReviewMomentsProps) {
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    const list = listRef.current;
    const pane = list?.closest<HTMLElement>('.ppanel__pane');
    const row = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (!pane || !row) return;
    const paneBox = pane.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top < paneBox.top) {
      pane.scrollTop -= paneBox.top - box.top + 8;
    } else if (box.top > paneBox.bottom - 96) {
      pane.scrollTop += box.top - paneBox.top - 8;
    }
  }, [activePly]);

  return (
    <div className="rmoments">
      {lead}
      <div className="rmoments__head">
        <h2 className="rmoments__title">Key moments</h2>
        <span className="rmoments__counts">{countsLine}</span>
      </div>
      {activePly === 0 && <div className="rmoments__start">{startNote}</div>}
      <ol ref={listRef} className="rmoments__list" aria-label="Key moments">
        {rows.map((row) => {
          const active = row.ply === activePly;
          const tone = row.moveClass ?? (row.kind === 'turning-point' ? 'turning' : 'none');
          return (
            <li
              key={row.ply}
              className="rmoments__item"
              data-active={active ? 'true' : undefined}
              data-kind={row.kind}
            >
              <button
                type="button"
                className="rmoments__row"
                id={`review-moment-${row.ply}`}
                aria-expanded={active}
                aria-controls={active ? `review-moment-body-${row.ply}` : undefined}
                onClick={() => onSelect(row.ply)}
              >
                <span className="rmoments__no">{momentMoveLabel(row.moveNumber, row.color)}</span>
                <span className="rmoments__san">{row.san}</span>
                <span className="rmoments__tag" data-tone={tone}>
                  {row.moveClass && <MoveClassGlyph moveClass={row.moveClass} size={13} />}
                  {classWord(row)}
                </span>
                <span className="rmoments__reason">
                  {row.kind === 'turning-point' && row.moveClass ? 'Turning point · ' : ''}
                  {row.kind === 'opponent-blunder' || (!row.isPlayerMove && row.kind !== 'great')
                    ? `Opponent · ${row.reason}`
                    : row.reason}
                </span>
              </button>
              {active && (
                <div id={`review-moment-body-${row.ply}`} className="rmoments__body">
                  {renderExpanded()}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {rows.length === 0 && activePly > 0 && <p className="rmoments__empty">No key moments yet.</p>}
    </div>
  );
}
