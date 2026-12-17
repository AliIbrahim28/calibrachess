import type { Color, PieceSymbol } from 'chess.js';
import { usePieceRenderers } from '../../pieces/pieceSet';
import { capturedLabel, groupCaptured } from './capturedGroups';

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
  const groups = groupCaptured(capturedPieces);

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
      <span className="pstrip__caps" role="img" aria-label={capturedLabel(groups)}>
        {groups.map(({ piece, count }) => {
          const key = `${capturedColor}${piece.toUpperCase()}`;
          const PieceRenderer = pieces[key];
          return (
            <span key={key} className="pstrip__cap" aria-hidden="true">
              <span className="pstrip__cap-icon">
                {PieceRenderer ? (
                  <PieceRenderer
                    svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                  />
                ) : (
                  piece.toUpperCase()
                )}
              </span>
              {count > 1 && <span className="pstrip__cap-count">×{count}</span>}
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
