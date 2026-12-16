import type { ReactNode } from 'react';

interface BoardActionDockProps {
  /** One short line naming what the buttons are about. */
  label?: ReactNode;
  tone?: string;
  children: ReactNode;
}

/**
 * Action buttons for the coach (take back, hint, lesson steps), drawn as an
 * overlay at the bottom of the board column. It sits on top of the layout,
 * never inside it, so showing or hiding it cannot move the board.
 */
export function BoardActionDock({ label, tone, children }: BoardActionDockProps) {
  return (
    <div className="board-dock" data-tone={tone} role="region" aria-label="Coach actions">
      {label && <p className="board-dock__label">{label}</p>}
      <div className="board-dock__actions">{children}</div>
    </div>
  );
}
