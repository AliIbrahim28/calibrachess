import {
  clampMaxGameLengthMoves,
  DRAW_SENSITIVITY_MOVES,
  MAX_MAX_GAME_LENGTH_MOVES,
  MIN_MAX_GAME_LENGTH_MOVES,
  type DrawSensitivity,
  type WatchDrawRulesSettings,
} from '../watch/drawRules';

interface DrawRulesSettingsProps {
  settings: WatchDrawRulesSettings;
  onChange: (next: WatchDrawRulesSettings) => void;
  idPrefix?: string;
}

const SENSITIVITY_OPTIONS: { value: DrawSensitivity; label: string }[] = [
  { value: 'quick', label: `Quick (${DRAW_SENSITIVITY_MOVES.quick})` },
  { value: 'normal', label: `Normal (${DRAW_SENSITIVITY_MOVES.normal})` },
  { value: 'patient', label: `Patient (${DRAW_SENSITIVITY_MOVES.patient})` },
];

export function DrawRulesSettings({
  settings,
  onChange,
  idPrefix = 'draw-rules',
}: DrawRulesSettingsProps) {
  const patch = (partial: Partial<WatchDrawRulesSettings>) => {
    onChange({ ...settings, ...partial });
  };

  return (
    <section className="draw-rules-section" aria-label="Watch draw rules">
      <div className="draw-rules-section__head">
        <h3 className="settings-section__title">Draw rules</h3>
        <span className="draw-rules-section__scope">Watch matches only</span>
      </div>

      {/* Stalemate (read-only) */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <span className="setting-row__label">Stalemate</span>
          <span className="draw-rule-row__readonly">Always a draw</span>
        </div>
        <p className="draw-rule-row__desc">
          Standard rule of chess when the side to move has no legal move and is
          not in check.
        </p>
      </div>

      {/* Threefold repetition */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <label
            htmlFor={`${idPrefix}-threefold`}
            className="setting-row__label"
          >
            Threefold repetition
          </label>
          <button
            id={`${idPrefix}-threefold`}
            type="button"
            role="switch"
            aria-checked={settings.threefoldRepetition}
            className={`toggle-switch ${
              settings.threefoldRepetition ? 'toggle-switch--on' : ''
            }`}
            onClick={() =>
              patch({ threefoldRepetition: !settings.threefoldRepetition })
            }
          >
            <span className="toggle-switch__thumb" aria-hidden="true" />
          </button>
        </div>
        <p className="draw-rule-row__desc">
          Ends the match as a draw when the same position repeats three times.
        </p>
      </div>

      {/* Fifty-move rule */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <label
            htmlFor={`${idPrefix}-fifty-move`}
            className="setting-row__label"
          >
            Fifty-move rule
          </label>
          <button
            id={`${idPrefix}-fifty-move`}
            type="button"
            role="switch"
            aria-checked={settings.fiftyMoveRule}
            className={`toggle-switch ${
              settings.fiftyMoveRule ? 'toggle-switch--on' : ''
            }`}
            onClick={() => patch({ fiftyMoveRule: !settings.fiftyMoveRule })}
          >
            <span className="toggle-switch__thumb" aria-hidden="true" />
          </button>
        </div>
        <p className="draw-rule-row__desc">
          Draws after 50 full moves (100 plies) with no capture or pawn move.
        </p>
      </div>

      {/* Insufficient material */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <label
            htmlFor={`${idPrefix}-insufficient`}
            className="setting-row__label"
          >
            Insufficient material
          </label>
          <button
            id={`${idPrefix}-insufficient`}
            type="button"
            role="switch"
            aria-checked={settings.insufficientMaterial}
            className={`toggle-switch ${
              settings.insufficientMaterial ? 'toggle-switch--on' : ''
            }`}
            onClick={() =>
              patch({ insufficientMaterial: !settings.insufficientMaterial })
            }
          >
            <span className="toggle-switch__thumb" aria-hidden="true" />
          </button>
        </div>
        <p className="draw-rule-row__desc">
          Draws when neither side has enough pieces to force checkmate (K vs K,
          K+B, K+N, same-color bishops).
        </p>
      </div>

      {/* Going nowhere draw */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <label
            htmlFor={`${idPrefix}-going-nowhere`}
            className="setting-row__label"
          >
            Declare a draw when the game is going nowhere
          </label>
          <button
            id={`${idPrefix}-going-nowhere`}
            type="button"
            role="switch"
            aria-checked={settings.goingNowhereDraw}
            className={`toggle-switch ${
              settings.goingNowhereDraw ? 'toggle-switch--on' : ''
            }`}
            onClick={() =>
              patch({ goingNowhereDraw: !settings.goingNowhereDraw })
            }
          >
            <span className="toggle-switch__thumb" aria-hidden="true" />
          </button>
        </div>
        <p className="draw-rule-row__desc">
          After move 30, draws if eval stays within ±0.25 pawns with no captures
          or pawn moves for 20 plies.
        </p>

        {settings.goingNowhereDraw && (
          <div className="draw-rule-row__sub">
            <span className="setting-row__label">Sensitivity</span>
            <div className="segmented segmented--three">
              {SENSITIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  id={`${idPrefix}-sensitivity-${opt.value}`}
                  type="button"
                  className={`segmented__btn ${
                    settings.goingNowhereSensitivity === opt.value
                      ? 'segmented__btn--active'
                      : ''
                  }`}
                  aria-pressed={settings.goingNowhereSensitivity === opt.value}
                  onClick={() => patch({ goingNowhereSensitivity: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Max game length */}
      <div className="draw-rule-row">
        <div className="draw-rule-row__main">
          <label
            htmlFor={`${idPrefix}-max-length`}
            className="setting-row__label"
          >
            Max game length (moves)
          </label>
          <input
            id={`${idPrefix}-max-length`}
            type="number"
            className="text-input text-input--mono draw-rule-row__num"
            min={MIN_MAX_GAME_LENGTH_MOVES}
            max={MAX_MAX_GAME_LENGTH_MOVES}
            step={5}
            value={settings.maxGameLengthMoves}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (Number.isFinite(raw)) {
                patch({ maxGameLengthMoves: clampMaxGameLengthMoves(raw) });
              }
            }}
          />
        </div>
        <p className="draw-rule-row__desc">
          Safety limit between {MIN_MAX_GAME_LENGTH_MOVES} and{' '}
          {MAX_MAX_GAME_LENGTH_MOVES} moves so long matches always finish.
        </p>
      </div>
    </section>
  );
}
