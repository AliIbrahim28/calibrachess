import { useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type {
  ImportSideChoice,
  ParsedImportGame,
} from '../import/pgnParser';
import { Icon } from './Icons';

interface WhichSideDialogProps {
  game: ParsedImportGame;
  remainingCount?: number;
  onChoose: (choice: ImportSideChoice, rememberName: boolean) => void;
  onCancel: () => void;
}

export function WhichSideDialog({
  game,
  remainingCount = 1,
  onChoose,
  onCancel,
}: WhichSideDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [rememberName, setRememberName] = useState(true);

  useFocusTrap(dialogRef, true, onCancel);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="which-side-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div ref={dialogRef} className="modal-card modal-card--confirm">
        <div className="quick-popover__head">
          <h2 id="which-side-title" className="modal-card__title modal-card__title--left">
            Which side were you?
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Cancel import"
            onClick={onCancel}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <p className="confirm-dialog__text">
          {remainingCount > 1
            ? `Choose your side for this game (${remainingCount} games need a side). Choosing "Neither" lets the coach explain both sides without counting toward My Weaknesses.`
            : 'Choose which side you played, or choose "Neither" to study both sides without counting toward My Weaknesses.'}
        </p>

        <div className="which-side-summary">
          <span>
            <strong>White:</strong> {game.whiteName}
            {game.whiteRating ? ` (${game.whiteRating})` : ''}
          </span>
          <span>
            <strong>Black:</strong> {game.blackName}
            {game.blackRating ? ` (${game.blackRating})` : ''}
          </span>
          <span className="which-side-summary__meta">
            {game.opening} · {game.moveCount} moves · {game.resultTag}
          </span>
        </div>

        <div className="which-side-options">
          <button
            id="which-side-white-btn"
            type="button"
            className="btn btn--sm btn--accent"
            onClick={() => onChoose('w', rememberName)}
          >
            <span>White ({game.whiteName})</span>
          </button>

          <button
            id="which-side-black-btn"
            type="button"
            className="btn btn--sm"
            onClick={() => onChoose('b', rememberName)}
          >
            <span>Black ({game.blackName})</span>
          </button>

          <button
            id="which-side-neither-btn"
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => onChoose('neither', false)}
          >
            <span>Neither (just study)</span>
          </button>
        </div>

        <label className="which-side-remember">
          <input
            type="checkbox"
            checked={rememberName}
            onChange={(e) => setRememberName(e.target.checked)}
          />
          <span>Remember this player name for future imports</span>
        </label>
      </div>
    </div>
  );
}
