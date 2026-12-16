import type { Color, PieceSymbol } from 'chess.js';
import { usePieceRenderers } from '../../pieces/pieceSet';

export type PlungerState = 'on' | 'thinking' | 'off';

interface PlayerStripProps {
  side: Color;
  name: string;
  detail: string;
  avatarLabel: string;
  capturedPieces: PieceSymbol[];
  materialAdvantage: number;
  plunger: PlungerState;
  plungerLabel: string;
}

const PIECE_NAMES: Record<PieceSymbol, string> = {
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
  k: 'king',
};

/**
 * Fixed-height player strip. Every slot (avatar, name, captured pieces,
 * material, turn plunger) has a fixed size, so nothing in it can move the
 * board when the game changes.
 */
export function PlayerStrip({
  side,
  name,
  detail,
  avatarLabel,
  capturedPieces,
  materialAdvantage,
  plunger,
  plungerLabel,
}: PlayerStripProps) {
  const pieces = usePieceRenderers();
  const capturedColor: Color = side === 'w' ? 'b' : 'w';
  const capturedLabel =
    capturedPieces.length > 0
      ? `Captured: ${capturedPieces.map((p) => PIECE_NAMES[p]).join(', ')}`
      : 'No captures yet';

  return (
    <div
      className="pstrip"
      data-side={side}
      aria-label={`${name}, ${detail}`}
    >
      <span className={`pstrip__avatar pstrip__avatar--${side}`} aria-hidden="true">
        {avatarLabel}
      </span>
      <span className="pstrip__who">
        <b>{name}</b>
        <span>{detail}</span>
      </span>
      <span className="pstrip__caps" aria-label={capturedLabel}>
        {capturedPieces.map((piece, index) => {
          const key = `${capturedColor}${piece.toUpperCase()}`;
          const PieceRenderer = pieces[key];
          return (
            <span key={`${key}-${index}`} className="pstrip__cap" aria-hidden="true">
              {PieceRenderer ? (
                <PieceRenderer
                  svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                />
              ) : (
                piece.toUpperCase()
              )}
            </span>
          );
        })}
      </span>
      <span className="pstrip__diff" aria-label={materialAdvantage > 0 ? `Up ${materialAdvantage}` : undefined}>
        {materialAdvantage > 0 ? `+${materialAdvantage}` : ''}
      </span>
      <span
        className={`pstrip__turn pstrip__turn--${plunger}`}
        role="status"
      >
        {plungerLabel}
      </span>
    </div>
  );
}
