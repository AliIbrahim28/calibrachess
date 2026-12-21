import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { reportClassified, reportFirstFeedback } from '../../utils/coachTiming';
import { MoveClassGlyph } from '../MoveBadge';
import { TypingDots } from '../coachFeed/TypingDots';
import {
  collectRemarkStatuses,
  newStandout,
  type RemarkStatus,
  type SheetCell,
  type SheetItem,
  type SheetMomentItem,
  type SheetRemark,
  type SheetRowItem,
} from './scoresheetModel';

interface ScoresheetProps {
  items: SheetItem[];
  /** Ply shown on the board (history index); its cell gets a marker. */
  viewPly: number;
  onSelectPly: (ply: number) => void;
  /** Moment that holds the live warning: gets the actions and hint line. */
  activeMomentId: string | null;
  momentActions: ReactNode;
  momentHint: string | null;
  emptyText: string | null;
  /** Extra content after the last item (game summary). */
  footer?: ReactNode;
}

/**
 * The Play coach feed as a scoresheet: one quiet line per move, a moment card
 * only when something happened. It never owns a scroll box; the panel pane
 * around it is the one scroller, and this keeps the newest line in view.
 */
export function Scoresheet({
  items,
  viewPly,
  onSelectPly,
  activeMomentId,
  momentActions,
  momentHint,
  emptyText,
  footer = null,
}: ScoresheetProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const seenRef = useRef<Map<string, RemarkStatus>>(new Map());
  const [bookOpen, setBookOpen] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  // Dev timing: first paint of a "thinking" remark, and its replacement.
  useLayoutEffect(() => {
    const seen = seenRef.current;
    const present = new Set<string>();
    for (const { id, status } of collectRemarkStatuses(items)) {
      present.add(id);
      const previous = seen.get(id);
      if (previous === undefined && status === 'thinking') {
        reportFirstFeedback(id);
      } else if (previous === 'thinking' && status === 'ready') {
        reportClassified(id);
      }
      seen.set(id, status);
    }
    for (const id of seen.keys()) {
      if (!present.has(id)) seen.delete(id);
    }
  }, [items]);

  const newStandoutId = newStandout(items)?.id ?? null;
  const last = items[items.length - 1];
  const lastRow = last?.kind === 'row' ? last : null;
  const scrollKey = last
    ? `${last.id}|${items.length}|${lastRow?.black?.san ?? ''}|${
        lastRow?.remark?.status ?? ''
      }|${last.kind === 'tip' ? last.lines.length : ''}|${activeMomentId ?? ''}|${
        momentHint ?? ''
      }|${footer ? 'f' : ''}`
    : '';

  // Keep the newest line in view (the pane around us is the scroller). A card
  // with a decision to make shows from its headline down; its buttons stick to
  // the bottom of the pane, so both are visible however small the pane is. A
  // brilliant or great move just played shows from its headline down as well.
  // The pane shrinks when the lesson controls open under it, so follow that too.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const pane = root?.closest('.ppanel__pane');
    if (!root || !pane || !scrollKey) return;
    const showNewest = () => {
      const card = root.querySelector('[data-active-moment], [data-standout]');
      let top = pane.scrollHeight;
      if (card) {
        const cardTop =
          card.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
        top = Math.min(cardTop, pane.scrollHeight - pane.clientHeight);
      }
      pane.scrollTo({ top, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    };
    showNewest();
    if (!activeMomentId || typeof ResizeObserver === 'undefined') return;
    let height = pane.clientHeight;
    const observer = new ResizeObserver(() => {
      if (pane.clientHeight === height) return;
      height = pane.clientHeight;
      showNewest();
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [activeMomentId, prefersReducedMotion, scrollKey]);

  return (
    <div ref={rootRef} className="sheet" role="log" aria-live="polite" aria-label="Coach scoresheet">
      {items.length === 0 && emptyText && <p className="sheet__empty">{emptyText}</p>}
      {items.map((item) => {
        if (item.kind === 'row') {
          return (
            <SheetRow key={item.id} row={item} viewPly={viewPly} onSelectPly={onSelectPly} />
          );
        }
        if (item.kind === 'book') {
          const label =
            item.fromMove === item.toMove
              ? `Move ${item.fromMove}`
              : `Moves ${item.fromMove}–${item.toMove}`;
          return (
            <Fragment key={item.id}>
              <button
                type="button"
                className="sheet__group"
                aria-expanded={bookOpen}
                onClick={() => setBookOpen((open) => !open)}
              >
                <b>{label}</b>
                <span>
                  {item.opening ? `${item.opening}, all book` : 'all book'}
                </span>
                <svg className="sheet__chev" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
              {bookOpen &&
                item.rows.map((row) => (
                  <SheetRow
                    key={row.id}
                    row={row}
                    viewPly={viewPly}
                    onSelectPly={onSelectPly}
                  />
                ))}
            </Fragment>
          );
        }
        if (item.kind === 'tip') {
          return (
            <div key={item.id} className="sheet__note">
              {item.lines.map((line) => (
                <p key={line.id}>{line.text}</p>
              ))}
            </div>
          );
        }
        return (
          <Moment
            key={item.id}
            moment={item}
            actions={item.id === activeMomentId ? momentActions : null}
            isNewStandout={item.id === newStandoutId}
            hint={item.id === activeMomentId ? momentHint : null}
          />
        );
      })}
      {footer}
    </div>
  );
}

function MoveCell({
  cell,
  viewPly,
  onSelectPly,
}: {
  cell: SheetCell | null;
  viewPly: number;
  onSelectPly: (ply: number) => void;
}) {
  if (!cell) return <span className="sheet__mv sheet__mv--empty" aria-hidden="true" />;
  const isViewed = cell.ply === viewPly;
  return (
    <button
      type="button"
      className={`sheet__mv ${cell.isPlayer ? '' : 'sheet__mv--opp'} ${
        isViewed ? 'sheet__mv--viewed' : ''
      }`}
      aria-current={isViewed ? 'step' : undefined}
      onClick={() => onSelectPly(cell.ply)}
    >
      {cell.san}
    </button>
  );
}

function RemarkText({ remark }: { remark: SheetRemark | null }) {
  if (!remark) return <span className="sheet__why" />;
  if (remark.status === 'thinking') {
    return (
      <span className="sheet__why sheet__why--thinking" aria-label="Coach is checking this move">
        <TypingDots />
      </span>
    );
  }
  const reason = remark.reason ? ` ${remark.reason}` : '';
  return (
    <span className="sheet__why" title={`${remark.word}${reason}`}>
      <span className="sheet__tag" data-tone={remark.tone ?? 'none'}>
        {remark.tone && <MoveClassGlyph moveClass={remark.tone} size={13} />}
        {remark.word}
      </span>
      {remark.reason && <span className="sheet__reason">{remark.reason}</span>}
    </span>
  );
}

function SheetRow({
  row,
  viewPly,
  onSelectPly,
}: {
  row: SheetRowItem;
  viewPly: number;
  onSelectPly: (ply: number) => void;
}) {
  return (
    <div
      className={`sheet__row ${row.continued ? 'sheet__row--continued' : ''}`}
      data-feed-id={row.playerFeedId ?? undefined}
      data-remark={row.remark?.status ?? undefined}
    >
      <span className="sheet__no">{row.continued ? `${row.moveNumber}…` : `${row.moveNumber}.`}</span>
      <MoveCell cell={row.white} viewPly={viewPly} onSelectPly={onSelectPly} />
      <MoveCell cell={row.black} viewPly={viewPly} onSelectPly={onSelectPly} />
      <RemarkText remark={row.remark} />
      <span className="sheet__ev">{row.evalText ?? ''}</span>
    </div>
  );
}

function withHighlight(body: string, highlight: string | null): ReactNode {
  if (!highlight) return body;
  const at = body.indexOf(highlight);
  if (at < 0) return body;
  return (
    <>
      {body.slice(0, at)}
      <mark>{highlight}</mark>
      {body.slice(at + highlight.length)}
    </>
  );
}

function Moment({
  moment,
  actions,
  isNewStandout,
  hint,
}: {
  moment: SheetMomentItem;
  actions: ReactNode;
  isNewStandout: boolean;
  hint: string | null;
}) {
  return (
    <article
      className="sheet__moment"
      data-tone={moment.tone}
      data-side={moment.side}
      data-active-moment={actions ? '' : undefined}
      data-standout={isNewStandout ? '' : undefined}
      aria-label={`Key moment: ${moment.moveLabel}, ${moment.tagWord}`}
    >
      <div className="sheet__moment-top">
        <span className="sheet__moment-mv">{moment.moveLabel}</span>
        <span className="sheet__tag" data-tone={moment.tone}>
          {moment.tone !== 'opponent' && <MoveClassGlyph moveClass={moment.tone} size={14} />}
          {moment.tagWord}
        </span>
        <span className="lcd" aria-label={`Eval ${moment.evalBefore} to ${moment.evalAfter}`}>
          {moment.evalBefore} → {moment.evalAfter}
        </span>
      </div>
      <h2 className="sheet__verdict">{moment.verdict}</h2>
      {moment.body && <p className="sheet__body">{withHighlight(moment.body, moment.highlight)}</p>}
      {moment.better && (
        <p className="sheet__better">
          Better was <b>{moment.better}</b>.
        </p>
      )}
      {hint && <p className="sheet__hint">Hint: {hint}</p>}
      {actions && <div className="sheet__acts">{actions}</div>}
    </article>
  );
}
