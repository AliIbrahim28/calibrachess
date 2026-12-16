import type { Color, PieceSymbol } from 'chess.js';
import { usePieceRenderers } from '../pieces/pieceSet';

interface GhostPieceSvgProps {
  type: PieceSymbol;
  color: Color;
  size: number;
}

/**
 * A translucent coach-idea ghost piece, drawn with the piece set picked in Settings
 * so the suggestion looks like the real piece it stands for.
 */
export function GhostPieceSvg({ type, color, size }: GhostPieceSvgProps) {
  const pieces = usePieceRenderers();
  const Renderer = pieces[`${color}${type.toUpperCase()}`];
  if (!Renderer) return null;
  return (
    <span
      className="ghost-piece__svg"
      style={{ width: size, height: size, display: 'block' }}
      aria-hidden="true"
    >
      <Renderer svgStyle={{ width: '100%', height: '100%', display: 'block' }} />
    </span>
  );
}
