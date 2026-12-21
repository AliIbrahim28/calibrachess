import { PIECE_SETS, SCHEMES, type UiTheme } from '../../hooks/appearanceModel';
import { pieceRenderersFor, usePieceSettings } from '../../pieces/pieceSet';

/** A corner of a board: enough to see both colours on both squares. */
const PREVIEW = ['bN', 'bQ', 'wK', 'wN'] as const;

/**
 * Settings > Appearance. Each card is drawn in its own scheme (data-scheme
 * sets that scheme's colours on the card only), with the pieces in use.
 */
export function SchemePicker({
  theme,
  onThemeChange,
}: {
  theme: UiTheme;
  onThemeChange: (theme: UiTheme) => void;
}) {
  const { pieceSet } = usePieceSettings();
  const renderers = pieceRenderersFor(pieceSet);

  return (
    <div className="setting-row look-row">
      <span className="setting-row__label" id="scheme-picker-label">
        Colours
      </span>
      <div className="look-list" role="radiogroup" aria-labelledby="scheme-picker-label">
        {SCHEMES.map(({ id, label, note }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={theme === id}
            className="scheme-card"
            data-scheme={id}
            onClick={() => onThemeChange(id)}
          >
            <span className="scheme-card__board" aria-hidden="true">
              {PREVIEW.map((key) => {
                const Piece = renderers[key];
                return (
                  <span key={key}>
                    <Piece />
                  </span>
                );
              })}
            </span>
            <span className="scheme-card__text">
              <b>{label}</b>
              <span>{note}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function PieceSetPicker() {
  const { pieceSet, update } = usePieceSettings();
  return (
    <div className="setting-row look-row">
      <span className="setting-row__label" id="piece-set-label">
        Pieces
      </span>
      <div className="look-list" role="radiogroup" aria-labelledby="piece-set-label">
        {PIECE_SETS.map(({ id, label }) => {
          const { wK: King, bN: Knight } = pieceRenderersFor(id);
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={pieceSet === id}
              className="piece-set"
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
  );
}
