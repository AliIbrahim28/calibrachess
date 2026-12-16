import { BOARD_THEMES, type BoardTheme } from '../../hooks/appearanceModel';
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
  const { pieceSet, pieceFaces, update } = usePieceSettings();
  const renderers = pieceRenderersFor(pieceSet);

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
          {BOARD_THEMES.map(({ id, label }) => (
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
              <span className="board-swatch__label">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row">
        <span className="setting-row__label">Piece set</span>
        <div className="segmented">
          {(
            [
              ['pebble', 'Pebble'],
              ['classic', 'Classic'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`segmented__btn ${pieceSet === id ? 'segmented__btn--active' : ''}`}
              aria-pressed={pieceSet === id}
              onClick={() => update({ pieceSet: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row">
        <span className="setting-row__label" id="piece-faces-label">
          Piece faces
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={pieceFaces}
          aria-labelledby="piece-faces-label"
          disabled={pieceSet !== 'pebble'}
          className={`toggle-switch ${pieceFaces ? 'toggle-switch--on' : ''}`}
          onClick={() => update({ pieceFaces: !pieceFaces })}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
