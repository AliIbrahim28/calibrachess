import { useEffect, useRef } from 'react';
import { puzzleFeedLabel, type PuzzleFeedRow } from './puzzleFeedModel';

const MOMENT_KINDS = new Set(['wrong', 'solved', 'failed']);

const MOMENT_VERDICT: Record<string, string> = {
  wrong: 'Not this one.',
  solved: 'Solved.',
  failed: 'Here’s the line.',
};

interface PuzzleFeedProps {
  rows: PuzzleFeedRow[];
}

/**
 * The Puzzles coach feed. Older rows are one line each (label word + dot
 * and the note). The newest row, when it is a wrong move or the result,
 * is drawn as a moment: a big verdict and the note under it. The list is
 * a live region so screen readers hear each new row once.
 */
export function PuzzleFeed({ rows }: PuzzleFeedProps) {
  const last = rows[rows.length - 1];
  const moment = last && MOMENT_KINDS.has(last.kind) ? last : null;
  const lineRows = moment ? rows.slice(0, -1) : rows;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastId = last?.id ?? -1;

  // Keep the newest row in view. Only the panel pane scrolls, never the page,
  // so the board cannot move.
  useEffect(() => {
    const root = rootRef.current;
    const pane = root?.closest<HTMLElement>('.ppanel__pane');
    const target = root?.lastElementChild?.lastElementChild ?? root?.lastElementChild;
    if (!pane || !(target instanceof HTMLElement)) return;
    const paneBox = pane.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    if (box.bottom > paneBox.bottom) {
      pane.scrollTop += Math.min(box.bottom - paneBox.bottom + 12, box.top - paneBox.top);
    }
  }, [lastId]);

  return (
    <div ref={rootRef} id="puzzle-feedback-banner" className="pfeed" role="log" aria-live="polite" aria-label="Puzzle coach">
      <ol className="pfeed__list">
        {lineRows.map((row) => (
          <li key={row.id} className="pfeed__row" data-kind={row.kind}>
            <span className="pfeed__tag">{puzzleFeedLabel(row)}</span>
            <span className="pfeed__text" id={row.kind === 'hint' ? 'puzzle-hint-text' : undefined}>
              {row.text}
            </span>
          </li>
        ))}
      </ol>
      {moment && (
        <section key={moment.id} className="pfeed__moment" data-kind={moment.kind} aria-label={puzzleFeedLabel(moment)}>
          <span className="pfeed__tag">{puzzleFeedLabel(moment)}</span>
          <p className="pfeed__verdict">{MOMENT_VERDICT[moment.kind]}</p>
          <p className="pfeed__note">{moment.text}</p>
        </section>
      )}
    </div>
  );
}
