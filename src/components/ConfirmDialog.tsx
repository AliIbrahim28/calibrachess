import { useRef } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  // Default focus is always on the Cancel ("No, keep playing") button so
  // pressing Enter cannot accidentally resign or abandon a game.
  useFocusTrap(dialogRef, true, onCancel, cancelBtnRef);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div ref={dialogRef} className="modal-card confirm-dialog-card">
        <h2
          id="confirm-dialog-title"
          className="modal-card__title modal-card__title--left"
        >
          {title}
        </h2>
        <p id="confirm-dialog-desc" className="modal-card__subtitle">
          {message}
        </p>

        <div className="confirm-dialog__actions">
          <button
            id="confirm-dialog-confirm-btn"
            type="button"
            className="btn confirm-dialog__btn confirm-dialog__btn--danger"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button
            ref={cancelBtnRef}
            id="confirm-dialog-cancel-btn"
            type="button"
            className="btn confirm-dialog__btn"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
