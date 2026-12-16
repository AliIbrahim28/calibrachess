import type { Color, PieceSymbol } from 'chess.js';
import { usePieceRenderers } from '../pieces/pieceSet';

interface CapturedPiecesProps {
  side: Color;
  displayName?: string;
  roleLabel: string;
  capturedPieces: PieceSymbol[];
  materialAdvantage: number;
  isActiveTurn: boolean;
  isThinking?: boolean;
}

const PIECE_NAMES: Record<PieceSymbol, string> = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
  k: 'King',
};

export function CapturedPieces({
  side,
  displayName,
  roleLabel,
  capturedPieces,
  materialAdvantage,
  isActiveTurn,
  isThinking = false,
}: CapturedPiecesProps) {
  const pieces = usePieceRenderers();
  const capturedColor: Color = side === 'w' ? 'b' : 'w';
  const sideLabel = displayName || (side === 'w' ? 'White' : 'Black');

  return (
    <div
      className={`player-strip ${isActiveTurn ? 'player-strip--active' : ''}`}
      aria-label={`${sideLabel} (${roleLabel}) player info`}
    >
      <div className="player-strip__identity">
        <span
          className={`player-strip__dot player-strip__dot--${side}`}
          aria-hidden="true"
        />
        <span className="player-strip__name">{sideLabel}</span>
        <span className="player-strip__role">{roleLabel}</span>
        {isThinking ? (
          <span className="player-strip__thinking-badge">Thinking…</span>
        ) : (
          isActiveTurn && (
            <span className="player-strip__turn-badge">Turn</span>
          )
        )}
      </div>

      <div
        className="captured-tray"
        aria-label={`Pieces captured by ${sideLabel}`}
      >
        {capturedPieces.length > 0 ? (
          <ul className="captured-tray__list">
            {capturedPieces.map((piece, index) => {
              const key = `${capturedColor}${piece.toUpperCase()}`;
              const PieceRenderer = pieces[key];
              return (
                <li
                  key={`${key}-${index}`}
                  className={`captured-tray__item captured-tray__item--${capturedColor}`}
                  title={PIECE_NAMES[piece]}
                >
                  {PieceRenderer ? (
                    <PieceRenderer
                      svgStyle={{ width: '100%', height: '100%', display: 'block' }}
                    />
                  ) : (
                    piece.toUpperCase()
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="captured-tray__empty">—</span>
        )}

        {materialAdvantage > 0 && (
          <span className="captured-tray__advantage">+{materialAdvantage}</span>
        )}
      </div>
    </div>
  );
}
