import type { Color, PieceSymbol, Square } from 'chess.js';
import { usePieceRenderers } from '../pieces/pieceSet';
import { FILES, parseFenStrict, RANKS } from '../editor/fen';
import { Icon } from './Icons';

export type EditorTool =
  | { kind: 'move' }
  | { kind: 'erase' }
  | { kind: 'piece'; color: Color; type: PieceSymbol };

interface PiecePaletteProps {
  activeTool: EditorTool;
  onSelectTool: (tool: EditorTool) => void;
  onDragStartPiece?: (color: Color, type: PieceSymbol) => void;
}

const PIECE_ORDER: { type: PieceSymbol; label: string }[] = [
  { type: 'k', label: 'King' },
  { type: 'q', label: 'Queen' },
  { type: 'r', label: 'Rook' },
  { type: 'b', label: 'Bishop' },
  { type: 'n', label: 'Knight' },
  { type: 'p', label: 'Pawn' },
];

export function PieceSvg({
  color,
  type,
  size,
}: {
  color: Color;
  type: PieceSymbol;
  size?: number | string;
}) {
  const pieces = usePieceRenderers();
  const key = `${color}${type.toUpperCase()}`;
  const Renderer = pieces[key];
  if (!Renderer) return null;
  return (
    <Renderer
      svgStyle={{
        width: size ?? '100%',
        height: size ?? '100%',
        display: 'block',
        pointerEvents: 'none',
      }}
    />
  );
}

/**
 * Lightweight 8x8 mini board preview for saved positions and Custom History rows.
 */
export function MiniBoardPreview({
  fen,
  size = 56,
}: {
  fen: string;
  size?: number;
}) {
  const parsed = parseFenStrict(fen);
  const pieces = parsed.state?.pieces ?? {};

  return (
    <div
      className="mini-board"
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    >
      {RANKS.map((rank, rIdx) =>
        FILES.map((file, fIdx) => {
          const sq = `${file}${rank}` as Square;
          const piece = pieces[sq];
          const isLight = (rIdx + fIdx) % 2 === 0;
          return (
            <span
              key={sq}
              className={`mini-board__sq ${
                isLight ? 'mini-board__sq--light' : 'mini-board__sq--dark'
              }`}
            >
              {piece && <PieceSvg color={piece.color} type={piece.type} />}
            </span>
          );
        }),
      )}
    </div>
  );
}

export function PiecePalette({
  activeTool,
  onSelectTool,
  onDragStartPiece,
}: PiecePaletteProps) {
  const isPieceActive = (color: Color, type: PieceSymbol) =>
    activeTool.kind === 'piece' &&
    activeTool.color === color &&
    activeTool.type === type;

  const renderRow = (color: Color, title: string) => (
    <div className="palette-row" role="group" aria-label={`${title} pieces`}>
      <span className="palette-row__label">{title}</span>
      <div className="palette-row__grid">
        {PIECE_ORDER.map(({ type, label }) => {
          const active = isPieceActive(color, type);
          return (
            <button
              key={`${color}${type}`}
              id={`palette-piece-${color}${type}`}
              type="button"
              draggable
              aria-pressed={active}
              aria-label={`Place ${title} ${label}`}
              title={`Place ${title} ${label} (click or drag)`}
              className={`palette-piece-btn ${
                active ? 'palette-piece-btn--active' : ''
              }`}
              onClick={() => onSelectTool({ kind: 'piece', color, type })}
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  'application/x-chess-editor-piece',
                  JSON.stringify({ source: 'palette', color, type }),
                );
                e.dataTransfer.effectAllowed = 'copy';
                onDragStartPiece?.(color, type);
              }}
            >
              <span className="palette-piece-btn__svg" aria-hidden="true">
                <PieceSvg color={color} type={type} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="piece-palette" aria-label="Piece palette">
      <div className="palette-tools-row">
        <button
          id="palette-tool-move"
          type="button"
          className={`btn btn--xs palette-tool-btn ${
            activeTool.kind === 'move' ? 'palette-tool-btn--active' : ''
          }`}
          aria-pressed={activeTool.kind === 'move'}
          onClick={() => onSelectTool({ kind: 'move' })}
          title="Move pieces on the board"
        >
          <Icon name="compass" size={13} />
          <span>Move</span>
        </button>

        <button
          id="palette-tool-erase"
          type="button"
          className={`btn btn--xs palette-tool-btn ${
            activeTool.kind === 'erase' ? 'palette-tool-btn--active' : ''
          }`}
          aria-pressed={activeTool.kind === 'erase'}
          onClick={() => onSelectTool({ kind: 'erase' })}
          title="Click squares to remove pieces (or right-click / drag off board)"
        >
          <Icon name="trash" size={13} />
          <span>Eraser</span>
        </button>
      </div>

      {renderRow('w', 'White')}
      {renderRow('b', 'Black')}
    </div>
  );
}
