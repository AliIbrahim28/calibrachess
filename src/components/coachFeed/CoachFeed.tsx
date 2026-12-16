import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { MOVE_CLASS_META } from '../../analysis/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { reportClassified, reportFirstFeedback } from '../../utils/coachTiming';
import { MoveClassGlyph } from '../MoveBadge';
import { CoachAvatar } from './CoachAvatar';
import type { FeedEntry, FeedMoveEntry } from './feedModel';
import { TypingDots } from './TypingDots';

interface CoachFeedProps {
  entries: FeedEntry[];
  /** Extra content shown inside one move's message (the live warning text + hints). */
  slot?: { moveId: string; content: ReactNode } | null;
  emptyText?: string;
}

/**
 * Chat-style coach feed: newest message at the bottom, auto-scrolls to it.
 * A move's message keeps the same element from "thinking" to classified, so
 * the text swaps in place instead of a new message popping in.
 */
export function CoachFeed({ entries, slot = null, emptyText }: CoachFeedProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const seenRef = useRef<Map<string, FeedMoveEntry['status']>>(new Map());
  const prefersReducedMotion = usePrefersReducedMotion();

  const lastEntry = entries[entries.length - 1];
  const scrollKey = lastEntry
    ? `${lastEntry.id}|${lastEntry.kind === 'move' ? lastEntry.status : ''}|${
        lastEntry.kind === 'move' ? lastEntry.lessonLines.length : lastEntry.lines.length
      }|${slot?.moveId ?? ''}`
    : '';

  // Dev timing: first paint of a new "thinking" message, and its replacement.
  useLayoutEffect(() => {
    const seen = seenRef.current;
    const present = new Set<string>();
    for (const entry of entries) {
      if (entry.kind !== 'move') continue;
      present.add(entry.id);
      const previous = seen.get(entry.id);
      if (previous === undefined && entry.status === 'thinking') {
        reportFirstFeedback(entry.id);
      } else if (previous === 'thinking' && entry.status === 'ready') {
        reportClassified(entry.id);
      }
      seen.set(entry.id, entry.status);
    }
    for (const id of seen.keys()) {
      if (!present.has(id)) seen.delete(id);
    }
  }, [entries]);

  // Keep the newest message in view.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !scrollKey) return;
    list.scrollTo({
      top: list.scrollHeight,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  }, [prefersReducedMotion, scrollKey]);

  return (
    <ol
      ref={listRef}
      className="coach-feed"
      aria-label="Coach messages"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {entries.length === 0 && emptyText && (
        <li className="coach-feed__empty">{emptyText}</li>
      )}
      {entries.map((entry) =>
        entry.kind === 'move' ? (
          <MoveMessage
            key={entry.id}
            entry={entry}
            slot={slot?.moveId === entry.id ? slot.content : null}
          />
        ) : (
          <li key={entry.id} className="coach-msg coach-msg--lesson">
            <CoachAvatar />
            <div className="coach-msg__bubble">
              <div className="coach-msg__meta">
                <span className="coach-msg__label">Coach tip</span>
              </div>
              {entry.lines.map((line) => (
                <p key={line.id} className="coach-msg__line">
                  {line.text}
                </p>
              ))}
            </div>
          </li>
        ),
      )}
    </ol>
  );
}

function MoveMessage({
  entry,
  slot,
}: {
  entry: FeedMoveEntry;
  slot: ReactNode;
}) {
  const meta = entry.moveClass ? MOVE_CLASS_META[entry.moveClass] : null;
  return (
    <li
      className={`coach-msg coach-msg--${entry.status}`}
      data-move-class={entry.moveClass ?? undefined}
      data-feed-id={entry.id}
    >
      <CoachAvatar />
      <div className="coach-msg__bubble">
        <div className="coach-msg__meta">
          <span className="coach-msg__move">{entry.moveLabel}</span>
          {entry.moveClass && meta && (
            <span
              className="coach-msg__class"
              style={{
                color: `var(--class-${entry.moveClass})`,
                backgroundColor: `var(--class-${entry.moveClass}-tint)`,
              }}
            >
              <MoveClassGlyph moveClass={entry.moveClass} size={11} />
              <span>{meta.label}</span>
            </span>
          )}
        </div>

        <div className="coach-msg__content" key={entry.status}>
          {entry.status === 'thinking' ? (
            <TypingDots />
          ) : slot ? (
            slot
          ) : (
            <>
              <p className="coach-msg__text">{entry.text}</p>
              {entry.detail && (
                <p className="coach-msg__detail">{entry.detail}</p>
              )}
            </>
          )}
          {entry.lessonLines.map((line) => (
            <p key={line.id} className="coach-msg__line">
              {line.text}
            </p>
          ))}
        </div>
      </div>
    </li>
  );
}
