import { useRef, useState } from 'react';
import type { Color } from 'chess.js';
import {
  BOT_RATING_MAX,
  BOT_RATING_MIN,
  BOT_STRENGTH_LEVELS,
  formatApproxRating,
  getNearestStrengthLevel,
} from '../engine/strength';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Icon } from './Icons';

export interface CustomBotGameSetup {
  startFen: string;
  playerColor: Color;
  botRating: number;
  skillLevel: number;
  coachMode: boolean;
  allowTakeBacks: boolean;
  movetimeMs: number;
}

interface BotSetupDialogProps {
  startFen: string;
  turnInFen: Color;
  onStart: (setup: CustomBotGameSetup) => void;
  onCancel: () => void;
}

type ColorChoice = 'side-to-move' | 'w' | 'b';

export function BotSetupDialog({
  startFen,
  turnInFen,
  onStart,
  onCancel,
}: BotSetupDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, true, onCancel);

  const [colorChoice, setColorChoice] = useState<ColorChoice>('side-to-move');
  const [botRating, setBotRating] = useState<number>(1600);
  const [coachMode, setCoachMode] = useState<boolean>(true);
  const [allowTakeBacks, setAllowTakeBacks] = useState<boolean>(true);
  const [thinkSeconds, setThinkSeconds] = useState<number>(0.8);

  const nearestLevel = getNearestStrengthLevel(botRating);
  const resolvedColor: Color =
    colorChoice === 'side-to-move' ? turnInFen : colorChoice;
  const botMovesFirst = resolvedColor !== turnInFen;

  const handleStart = () => {
    onStart({
      startFen,
      playerColor: resolvedColor,
      botRating,
      skillLevel: nearestLevel.fallbackSkillLevel,
      coachMode,
      allowTakeBacks,
      movetimeMs: Math.round(thinkSeconds * 1000),
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bot-setup-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div ref={dialogRef} className="modal-card modal-card--bot-setup">
        <div className="quick-popover__head">
          <h2
            id="bot-setup-title"
            className="modal-card__title modal-card__title--left"
          >
            Play against a bot
          </h2>
          <button
            type="button"
            className="icon-close-btn"
            aria-label="Close"
            onClick={onCancel}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="bot-setup-body">
          {/* Side selector */}
          <div className="bot-setup-field">
            <span className="setting-row__label">Your side</span>
            <div className="segmented segmented--three">
              <button
                id="bot-setup-side-turn"
                type="button"
                className={`segmented__btn ${
                  colorChoice === 'side-to-move' ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={colorChoice === 'side-to-move'}
                onClick={() => setColorChoice('side-to-move')}
              >
                Side to move ({turnInFen === 'w' ? 'White' : 'Black'})
              </button>
              <button
                id="bot-setup-side-w"
                type="button"
                className={`segmented__btn ${
                  colorChoice === 'w' ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={colorChoice === 'w'}
                onClick={() => setColorChoice('w')}
              >
                White
              </button>
              <button
                id="bot-setup-side-b"
                type="button"
                className={`segmented__btn ${
                  colorChoice === 'b' ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={colorChoice === 'b'}
                onClick={() => setColorChoice('b')}
              >
                Black
              </button>
            </div>
            {botMovesFirst && (
              <p className="bot-setup-hint">
                Stockfish will play the first move as{' '}
                {turnInFen === 'w' ? 'White' : 'Black'}.
              </p>
            )}
          </div>

          {/* Bot strength level cards + custom slider */}
          <div className="bot-setup-field">
            <div className="setting-row__slider-head">
              <span className="setting-row__label">
                Bot strength (approximate rating)
              </span>
              <span className="setting-row__val">
                {nearestLevel.label} · {formatApproxRating(botRating)}
              </span>
            </div>

            <div className="bot-setup-levels">
              {BOT_STRENGTH_LEVELS.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  className={`bot-setup-level-btn ${
                    nearestLevel.id === lvl.id
                      ? 'bot-setup-level-btn--active'
                      : ''
                  }`}
                  aria-pressed={nearestLevel.id === lvl.id}
                  onClick={() => setBotRating(lvl.approxRating)}
                >
                  <span className="bot-setup-level-btn__name">{lvl.label}</span>
                  <span className="bot-setup-level-btn__elo">
                    {lvl.ratingDisplay}
                  </span>
                </button>
              ))}
            </div>

            <input
              id="bot-setup-rating-slider"
              type="range"
              className="range-input"
              min={BOT_RATING_MIN}
              max={BOT_RATING_MAX}
              step={50}
              value={botRating}
              aria-label="Custom approximate bot rating"
              onChange={(e) => setBotRating(Number(e.target.value))}
            />
          </div>

          {/* Coach vs Review mode */}
          <div className="setting-row">
            <span className="setting-row__label">Mode</span>
            <div className="segmented">
              <button
                id="bot-setup-mode-coach"
                type="button"
                className={`segmented__btn ${
                  coachMode ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={coachMode}
                onClick={() => {
                  setCoachMode(true);
                  setAllowTakeBacks(true);
                }}
              >
                Coach mode
              </button>
              <button
                id="bot-setup-mode-review"
                type="button"
                className={`segmented__btn ${
                  !coachMode ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={!coachMode}
                onClick={() => setCoachMode(false)}
              >
                Review mode
              </button>
            </div>
          </div>

          {/* Take-backs allowed */}
          <div className="setting-row">
            <label
              htmlFor="bot-setup-takebacks-switch"
              className="setting-row__label"
            >
              Take-backs allowed
            </label>
            <button
              id="bot-setup-takebacks-switch"
              type="button"
              role="switch"
              aria-checked={allowTakeBacks}
              className={`toggle-switch ${
                allowTakeBacks ? 'toggle-switch--on' : ''
              }`}
              onClick={() => setAllowTakeBacks((v) => !v)}
            >
              <span className="toggle-switch__thumb" aria-hidden="true" />
            </button>
          </div>

          {/* Thinking time */}
          <div className="bot-setup-field">
            <div className="setting-row__slider-head">
              <label
                htmlFor="bot-setup-think-slider"
                className="setting-row__label"
              >
                Engine thinking time
              </label>
              <span className="setting-row__val">{thinkSeconds.toFixed(1)}s</span>
            </div>
            <input
              id="bot-setup-think-slider"
              type="range"
              className="range-input"
              min={0.2}
              max={2.0}
              step={0.1}
              value={thinkSeconds}
              onChange={(e) => setThinkSeconds(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="confirm-dialog__actions">
          <button
            type="button"
            className="btn btn--sm"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            id="bot-setup-start-btn"
            type="button"
            className="btn btn--accent btn--sm"
            onClick={handleStart}
          >
            <Icon name="play" size={13} />
            <span>Start game</span>
          </button>
        </div>
      </div>
    </div>
  );
}
