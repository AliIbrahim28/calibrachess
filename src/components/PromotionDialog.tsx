import { useEffect, useRef } from 'react';
import { usePieceRenderers } from '../pieces/pieceSet';
import type { PendingPromotion, PromotionPiece } from '../game/types';

interface PromotionDialogProps {
  pendingPromotion: PendingPromotion | null;
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: { piece: PromotionPiece; label: string }[] = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
];

export function PromotionDialog({
  pendingPromotion,
  onSelect,
  onCancel,
}: PromotionDialogProps) {
  const pieces = usePieceRenderers();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const chosenRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (pendingPromotion) {
      chosenRef.current = false;
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [pendingPromotion]);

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
    if (!chosenRef.current) {
      onCancel();
    }
  };

  const handleChoose = (piece: PromotionPiece) => {
    chosenRef.current = true;
    dialogRef.current?.close(piece);
    onSelect(piece);
  };

  const colorPrefix = pendingPromotion?.color ?? 'w';

  return (
    <dialog
      ref={dialogRef}
      className="promotion-dialog"
      aria-labelledby="promotion-dialog-title"
      closedby="any"
      onClose={handleClose}
    >
      <div className="promotion-dialog__content">
        <h1 id="promotion-dialog-title" className="promotion-dialog__title">
          Promote pawn to
        </h1>

        <div className="promotion-dialog__grid">
          {PROMOTION_OPTIONS.map(({ piece, label }, index) => {
            const key = `${colorPrefix}${piece.toUpperCase()}`;
            const PieceRenderer = pieces[key];

            return (
              <button
                key={piece}
                type="button"
                className="promotion-dialog__option"
                autoFocus={index === 0}
                onClick={() => handleChoose(piece)}
              >
                <span className="promotion-dialog__piece" aria-hidden="true">
                  {PieceRenderer ? (
                    <PieceRenderer
                      svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                    />
                  ) : (
                    label
                  )}
                </span>
                <span className="promotion-dialog__label">{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn--ghost promotion-dialog__cancel"
          onClick={() => dialogRef.current?.close()}
        >
          Cancel
        </button>
      </div>
    </dialog>
  );
}
