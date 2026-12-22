import { useRef } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Icon } from './Icons';

interface ShortcutsDialogProps {
  onClose: () => void;
}

const SHORTCUT_ITEMS: { keys: string[]; description: string }[] = [
  { keys: ['H'], description: 'Hint in a game or puzzle (press again for more)' },
  { keys: ['B'], description: 'Show the best move in a game or in review' },
  { keys: ['Backspace'], description: 'Take back your last move in a game' },
  { keys: ['←', '→'], description: 'Step through the moves (or lesson steps while playing)' },
  { keys: ['F'], description: 'Flip the board in a game' },
  { keys: ['Z'], description: 'Take back your move during a coach warning' },
  { keys: ['Enter'], description: 'Keep playing past a coach warning' },
  { keys: ['S'], description: 'Show the puzzle solution' },
  { keys: ['R'], description: 'Retry the current puzzle' },
  { keys: ['Space'], description: 'Play/pause lesson or review, or continue to next puzzle' },
  { keys: ['N', 'P'], description: 'Next/previous mistake in review, or next puzzle (N)' },
  { keys: ['M'], description: 'Mute or unmute voice for the current screen' },
  { keys: ['Ctrl+Z', 'Ctrl+Y'], description: 'Undo or redo edits in the Board Editor' },
  { keys: ['Delete'], description: 'Remove piece on selected square in the Board Editor' },
  { keys: ['Escape'], description: 'Stop the active lesson or close open dialogs and menus' },
  { keys: ['?'], description: 'Open this keyboard shortcuts guide' },
];

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, true, onClose);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="modal-card modal-card--shortcuts">
        <div className="quick-popover__head">
          <h2 className="modal-card__title modal-card__title--left">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Close keyboard shortcuts"
            onClick={onClose}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <ul className="shortcuts-list">
          {SHORTCUT_ITEMS.map((item) => (
            <li key={item.description} className="shortcuts-list__row">
              <span className="shortcuts-list__keys">
                {item.keys.map((k) => (
                  <kbd key={k} className="kbd-key">
                    {k}
                  </kbd>
                ))}
              </span>
              <span className="shortcuts-list__desc">{item.description}</span>
            </li>
          ))}
        </ul>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn--accent btn--sm"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
