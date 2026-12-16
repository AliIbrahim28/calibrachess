import type { Color, Square } from 'chess.js';
import type { CastlingRights } from '../editor/fen';
import { Select } from './ui/Select';

interface PositionOptionsProps {
  turn: Color;
  castling: CastlingRights;
  availableCastling: CastlingRights;
  castlingNotice: string | null;
  epSquare: Square | null;
  legalEpTargets: Square[];
  halfmove: number;
  fullmove: number;
  onTurnChange: (turn: Color) => void;
  onToggleCastling: (key: keyof CastlingRights) => void;
  onEpChange: (sq: Square | null) => void;
  onHalfmoveChange: (val: number) => void;
  onFullmoveChange: (val: number) => void;
}

const CASTLING_ITEMS: { key: keyof CastlingRights; label: string; id: string }[] =
  [
    { key: 'wK', label: 'White O-O', id: 'editor-castle-wk' },
    { key: 'wQ', label: 'White O-O-O', id: 'editor-castle-wq' },
    { key: 'bK', label: 'Black O-O', id: 'editor-castle-bk' },
    { key: 'bQ', label: 'Black O-O-O', id: 'editor-castle-bq' },
  ];

export function PositionOptions({
  turn,
  castling,
  availableCastling,
  castlingNotice,
  epSquare,
  legalEpTargets,
  halfmove,
  fullmove,
  onTurnChange,
  onToggleCastling,
  onEpChange,
  onHalfmoveChange,
  onFullmoveChange,
}: PositionOptionsProps) {
  return (
    <div className="editor-options" aria-label="Position options">
      {/* Side to move */}
      <div className="setting-row">
        <span className="setting-row__label">Side to move</span>
        <div className="segmented" role="radiogroup" aria-label="Side to move">
          <button
            id="editor-turn-w"
            type="button"
            role="radio"
            aria-checked={turn === 'w'}
            className={`segmented__btn ${
              turn === 'w' ? 'segmented__btn--active' : ''
            }`}
            onClick={() => onTurnChange('w')}
          >
            White
          </button>
          <button
            id="editor-turn-b"
            type="button"
            role="radio"
            aria-checked={turn === 'b'}
            className={`segmented__btn ${
              turn === 'b' ? 'segmented__btn--active' : ''
            }`}
            onClick={() => onTurnChange('b')}
          >
            Black
          </button>
        </div>
      </div>

      {/* Castling rights */}
      <div className="editor-options__block">
        <span className="setting-row__label">Castling rights</span>
        <div className="editor-castling-grid">
          {CASTLING_ITEMS.map((item) => {
            const enabled = availableCastling[item.key];
            const checked = enabled && castling[item.key];
            return (
              <label
                key={item.key}
                htmlFor={item.id}
                className={`editor-check-item ${
                  !enabled ? 'editor-check-item--disabled' : ''
                }`}
              >
                <input
                  id={item.id}
                  type="checkbox"
                  checked={checked}
                  disabled={!enabled}
                  onChange={() => onToggleCastling(item.key)}
                />
                <span>{item.label}</span>
              </label>
            );
          })}
        </div>
        {castlingNotice && (
          <p className="editor-options__note" role="status">
            {castlingNotice}
          </p>
        )}
      </div>

      {/* En passant & Counters */}
      <div className="editor-counters-grid">
        <label className="editor-field" htmlFor="editor-ep-select">
          <span className="editor-field__label">En passant</span>
          <Select
            id="editor-ep-select"
            className="select-input"
            value={epSquare ?? ''}
            onChange={(e) =>
              onEpChange(e.target.value ? (e.target.value as Square) : null)
            }
          >
            <option value="">None</option>
            {legalEpTargets.map((sq) => (
              <option key={sq} value={sq}>
                {sq}
              </option>
            ))}
          </Select>
        </label>

        <label className="editor-field" htmlFor="editor-halfmove-input">
          <span className="editor-field__label">Halfmove</span>
          <input
            id="editor-halfmove-input"
            type="number"
            className="text-input text-input--xs"
            min={0}
            max={500}
            value={halfmove}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              onHalfmoveChange(Number.isFinite(v) ? Math.max(0, Math.min(500, v)) : 0);
            }}
          />
        </label>

        <label className="editor-field" htmlFor="editor-fullmove-input">
          <span className="editor-field__label">Move #</span>
          <input
            id="editor-fullmove-input"
            type="number"
            className="text-input text-input--xs"
            min={1}
            max={999}
            value={fullmove}
            onChange={(e) => {
              const v = Number.parseInt(e.target.value, 10);
              onFullmoveChange(Number.isFinite(v) ? Math.max(1, Math.min(999, v)) : 1);
            }}
          />
        </label>
      </div>
    </div>
  );
}
