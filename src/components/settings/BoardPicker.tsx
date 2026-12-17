import { BOARD_THEMES, PIECE_SETS, type BoardTheme } from '../../hooks/appearanceModel';
import { designInfo } from '../../design/designs';
import { useDesign } from '../../design/designStore';
import { pieceRenderersFor, usePieceSettings } from '../../pieces/pieceSet';

interface BoardPickerProps {
  boardTheme: BoardTheme;
  onBoardThemeChange: (boardTheme: BoardTheme) => void;
  /** Smaller layout for quick-settings popovers: no large preview. */
  compact?: boolean;
}

const PREVIEW: (string | null)[][] = [
  ['bR', null, 'bQ', 'bK'],
  [null, 'bP', 'bN', null],
  ['wB', null, 'wP', null],
  ['wK', 'wN', null, 'wR'],
];

export function BoardPicker({
  boardTheme,
  onBoardThemeChange,
  compact = false,
}: BoardPickerProps) {
  const { pieceSet, update } = usePieceSettings();
  const renderers = pieceRenderersFor(pieceSet);
  // Each design names its three boards in its own colour family.
  const boardNames = designInfo(useDesign().design).boards;

  return (
    <div className={`board-picker ${compact ? 'board-picker--compact' : ''}`}>
      {!compact && (
        <div
          className="board-picker__preview"
          data-board-swatch={boardTheme}
          aria-hidden="true"
        >
          {PREVIEW.map((row, r) =>
            row.map((piece, c) => {
              const Renderer = piece ? renderers[piece] : null;
              return (
                <span
                  key={`${r}-${c}`}
                  className={`board-picker__sq ${
                    (r + c) % 2 === 0 ? 'board-picker__sq--light' : 'board-picker__sq--dark'
                  }`}
                >
                  {Renderer && <Renderer />}
                </span>
              );
            }),
          )}
        </div>
      )}

      <div className="setting-row board-picker__row">
        <span className="setting-row__label" id="board-picker-label">
          Board
        </span>
        <div className="board-picker__swatches" role="radiogroup" aria-labelledby="board-picker-label">
          {BOARD_THEMES.map(({ id }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={boardTheme === id}
              className={`board-swatch ${boardTheme === id ? 'board-swatch--active' : ''}`}
              data-board-swatch={id}
              onClick={() => onBoardThemeChange(id)}
            >
              <span className="board-swatch__squares" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
              <span className="board-swatch__label">{boardNames[id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row board-picker__row">
        <span className="setting-row__label" id="piece-set-label">
          Piece set
        </span>
        <div className="piece-sets" role="radiogroup" aria-labelledby="piece-set-label">
          {PIECE_SETS.map(({ id, label }) => {
            const King = pieceRenderersFor(id).wK;
            const Knight = pieceRenderersFor(id).bN;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={pieceSet === id}
                className={`piece-set ${pieceSet === id ? 'piece-set--active' : ''}`}
                onClick={() => update({ pieceSet: id })}
              >
                <span className="piece-set__pair" aria-hidden="true">
                  <King />
                  <Knight />
                </span>
                <span className="piece-set__label">{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
