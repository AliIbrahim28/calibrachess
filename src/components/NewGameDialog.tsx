import { useEffect, useRef } from 'react';
import type { Color } from 'chess.js';
import { usePieceRenderers } from '../pieces/pieceSet';
import { getStrengthLabel } from '../engine/types';

interface NewGameDialogProps {
  isOpen: boolean;
  canDismiss: boolean;
  startingFen?: string | null;
  skillLevel?: number;
  onSkillChange?: (level: number) => void;
  onStartGame: (color: Color) => void;
  onClose: () => void;
}

export function NewGameDialog({
  isOpen,
  canDismiss,
  startingFen = null,
  skillLevel,
  onSkillChange,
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
              ? 'Choose your side and opponent strength to continue from this board.'
              : 'Choose your side against Stockfish'}
          </p>
        </div>

        {startingFen &&
          typeof skillLevel === 'number' &&
          onSkillChange && (
            <div className="new-game-dialog__strength">
              <div className="setting-row__slider-head">
                <label
                  htmlFor="play-from-here-skill-slider"
                  className="setting-row__label"
                >
                  Opponent strength
                </label>
                <span className="setting-row__val">
                  {getStrengthLabel(skillLevel)} · Lvl {skillLevel}
                </span>
              </div>
              <input
                id="play-from-here-skill-slider"
                type="range"
                className="range-input"
                min={0}
                max={20}
                step={1}
                value={skillLevel}
                onChange={(e) => onSkillChange(Number(e.target.value))}
              />
            </div>
          )}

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
            <span className="side-choice-btn__hint">Engine moves first</span>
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
