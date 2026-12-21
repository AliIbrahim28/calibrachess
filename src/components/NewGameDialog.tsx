import { useEffect, useRef } from 'react';
import type { Color } from 'chess.js';
import { usePieceRenderers } from '../pieces/pieceSet';
import { BOT_STRENGTH_LEVELS, getNearestStrengthLevel } from '../engine/strength';

interface NewGameDialogProps {
  isOpen: boolean;
  canDismiss: boolean;
  startingFen?: string | null;
  botRating: number;
  onBotRatingChange: (rating: number) => void;
  onStartGame: (color: Color) => void;
  onClose: () => void;
}

export function NewGameDialog({
  isOpen,
  canDismiss,
  startingFen = null,
  botRating,
  onBotRatingChange,
  onStartGame,
  onClose,
}: NewGameDialogProps) {
  const pieces = usePieceRenderers();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pickedRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      pickedRef.current = false;
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback for browsers without native `closedby="any"` light dismiss.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    if (!pickedRef.current) {
      onClose();
    }
  };

  const handleSelectColor = (color: Color) => {
    pickedRef.current = true;
    dialogRef.current?.close(color);
    onStartGame(color);
  };

  const WhiteKing = pieces.wK;
  const BlackKing = pieces.bK;

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog new-game-dialog"
      aria-labelledby="new-game-dialog-title"
      closedby="any"
      onClose={handleClose}
    >
      <div className="modal-dialog__content">
        <div className="new-game-dialog__header">
          <h1 id="new-game-dialog-title" className="modal-dialog__title">
            {startingFen ? 'Play From Position' : 'New Game'}
          </h1>
          <p className="new-game-dialog__subtitle">
            {startingFen
              ? 'Pick a bot and your side to continue from this board.'
              : 'Pick a bot, then your side.'}
          </p>
        </div>

        <div className="bot-setup-levels" role="group" aria-label="Bot strength">
          {BOT_STRENGTH_LEVELS.map((level) => {
            const active = getNearestStrengthLevel(botRating).id === level.id;
            return (
              <button
                key={level.id}
                type="button"
                className={`bot-setup-level-btn ${active ? 'bot-setup-level-btn--active' : ''}`}
                aria-pressed={active}
                onClick={() => onBotRatingChange(level.approxRating)}
              >
                <span className="bot-setup-level-btn__name">{level.label}</span>
                <span className="bot-setup-level-btn__elo">{level.ratingDisplay}</span>
              </button>
            );
          })}
        </div>

        <div className="new-game-dialog__choices">
          <button
            type="button"
            className="side-choice-btn"
            autoFocus
            onClick={() => handleSelectColor('w')}
          >
            <span className="side-choice-btn__piece" aria-hidden="true">
              {WhiteKing ? (
                <WhiteKing
                  svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                />
              ) : null}
            </span>
            <span className="side-choice-btn__label">Play as White</span>
            <span className="side-choice-btn__hint">Move first</span>
          </button>

          <button
            type="button"
            className="side-choice-btn"
            onClick={() => handleSelectColor('b')}
          >
            <span
              className="side-choice-btn__piece side-choice-btn__piece--black"
              aria-hidden="true"
            >
              {BlackKing ? (
                <BlackKing
                  svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                />
              ) : null}
            </span>
            <span className="side-choice-btn__label">Play as Black</span>
            <span className="side-choice-btn__hint">Bot moves first</span>
          </button>
        </div>

        {canDismiss && (
          <button
            type="button"
            className="btn btn--ghost modal-dialog__cancel"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
        )}
      </div>
    </dialog>
  );
}
