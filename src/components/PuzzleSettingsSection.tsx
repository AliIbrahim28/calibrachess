import { useState } from 'react';
import {
  loadPuzzleSettings,
  resetPuzzleProgress,
  savePuzzleSettings,
} from '../puzzles/progress';
import type { PuzzleSettings } from '../puzzles/types';
import { useVoiceChannels } from '../voice/voiceStore';

interface PuzzleSettingsSectionProps {
  settings?: PuzzleSettings;
  onUpdateSettings?: (patch: Partial<PuzzleSettings>) => void;
  onAfterResetProgress?: () => void;
  idPrefix?: string;
  showVoiceToggle?: boolean;
}

export function PuzzleSettingsSection({
  settings: controlledSettings,
  onUpdateSettings,
  onAfterResetProgress,
  idPrefix = 'settings-puzzles',
  showVoiceToggle = false,
}: PuzzleSettingsSectionProps) {
  const [localSettings, setLocalSettings] = useState<PuzzleSettings>(() =>
    loadPuzzleSettings(),
  );
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetInput, setResetInput] = useState('');
  const [resetDoneNotice, setResetDoneNotice] = useState(false);
  const { puzzleVoiceEnabled, setPuzzleVoiceEnabled } = useVoiceChannels();

  const settings = controlledSettings ?? localSettings;

  const update = (patch: Partial<PuzzleSettings>) => {
    if (onUpdateSettings) {
      onUpdateSettings(patch);
      return;
    }
    setLocalSettings((prev) => {
      const next = { ...prev, ...patch };
      savePuzzleSettings(next);
      return next;
    });
  };

  const handleConfirmReset = () => {
    if (resetInput.trim() !== 'RESET') return;
    resetPuzzleProgress();
    setResetConfirmOpen(false);
    setResetInput('');
    setResetDoneNotice(true);
    onAfterResetProgress?.();
  };

  return (
    <div className="settings-section" aria-label="Puzzle settings">
      <h3 className="settings-section__title">Puzzles</h3>

      {showVoiceToggle && (
        <div className="setting-row">
          <label
            htmlFor={`${idPrefix}-voice-switch`}
            className="setting-row__label"
          >
            Coach voice (Puzzles)
          </label>
          <button
            id={`${idPrefix}-voice-switch`}
            type="button"
            role="switch"
            aria-checked={puzzleVoiceEnabled}
            className={`toggle-switch ${
              puzzleVoiceEnabled ? 'toggle-switch--on' : ''
            }`}
            onClick={() => setPuzzleVoiceEnabled(!puzzleVoiceEnabled)}
          >
            <span className="toggle-switch__thumb" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-alt-winning-switch`}
          className="setting-row__label"
        >
          Accept other winning moves
        </label>
        <button
          id={`${idPrefix}-alt-winning-switch`}
          type="button"
          role="switch"
          aria-checked={settings.acceptOtherWinningMoves}
          className={`toggle-switch ${
            settings.acceptOtherWinningMoves ? 'toggle-switch--on' : ''
          }`}
          onClick={() =>
            update({
              acceptOtherWinningMoves: !settings.acceptOtherWinningMoves,
            })
          }
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-show-theme-switch`}
          className="setting-row__label"
        >
          Show theme while solving
        </label>
        <button
          id={`${idPrefix}-show-theme-switch`}
          type="button"
          role="switch"
          aria-checked={settings.showThemeWhileSolving}
          className={`toggle-switch ${
            settings.showThemeWhileSolving ? 'toggle-switch--on' : ''
          }`}
          onClick={() =>
            update({ showThemeWhileSolving: !settings.showThemeWhileSolving })
          }
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-auto-speak-switch`}
          className="setting-row__label"
        >
          Auto-speak explanations
        </label>
        <button
          id={`${idPrefix}-auto-speak-switch`}
          type="button"
          role="switch"
          aria-checked={settings.autoSpeakExplanation}
          className={`toggle-switch ${
            settings.autoSpeakExplanation ? 'toggle-switch--on' : ''
          }`}
          onClick={() =>
            update({ autoSpeakExplanation: !settings.autoSpeakExplanation })
          }
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-daily-goal-input`}
          className="setting-row__label"
        >
          Daily goal (puzzles)
        </label>
        <input
          id={`${idPrefix}-daily-goal-input`}
          type="number"
          className="text-input puzzle-goal-input"
          min={1}
          max={50}
          value={settings.dailyGoal}
          onChange={(e) => {
            const val = Number.parseInt(e.target.value, 10);
            if (Number.isFinite(val)) {
              update({ dailyGoal: Math.max(1, Math.min(50, val)) });
            }
          }}
        />
      </div>

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-rate-rush-switch`}
          className="setting-row__label"
        >
          Count rush and streak in my rating
        </label>
        <button
          id={`${idPrefix}-rate-rush-switch`}
          type="button"
          role="switch"
          aria-checked={settings.countRushStreakInRating}
          className={`toggle-switch ${
            settings.countRushStreakInRating ? 'toggle-switch--on' : ''
          }`}
          onClick={() =>
            update({
              countRushStreakInRating: !settings.countRushStreakInRating,
            })
          }
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor={`${idPrefix}-auto-advance-switch`}
          className="setting-row__label"
        >
          Auto-advance to next puzzle
        </label>
        <button
          id={`${idPrefix}-auto-advance-switch`}
          type="button"
          role="switch"
          aria-checked={settings.autoAdvanceNext}
          className={`toggle-switch ${
            settings.autoAdvanceNext ? 'toggle-switch--on' : ''
          }`}
          onClick={() => update({ autoAdvanceNext: !settings.autoAdvanceNext })}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <p className="puzzle-settings-info">
        Hints cost a small amount of puzzle rating score (0.1 per hint, never
        below 0.3 for a solved puzzle).
      </p>

      {!resetConfirmOpen ? (
        <div className="setting-row">
          <span className="setting-row__label">Puzzle progress</span>
          <button
            id={`${idPrefix}-reset-btn`}
            type="button"
            className="btn btn--danger btn--xs"
            onClick={() => {
              setResetConfirmOpen(true);
              setResetDoneNotice(false);
            }}
          >
            Reset puzzle progress
          </button>
        </div>
      ) : (
        <div className="puzzle-reset-confirm" role="alertdialog" aria-label="Confirm reset puzzle progress">
          <p className="puzzle-reset-confirm__text">
            Type <strong>RESET</strong> to clear your puzzle rating, streaks,
            and mistakes queue.
          </p>
          <div className="puzzle-reset-confirm__row">
            <input
              id={`${idPrefix}-reset-input`}
              type="text"
              className="text-input"
              placeholder="Type RESET"
              value={resetInput}
              onChange={(e) => setResetInput(e.target.value)}
            />
            <button
              id={`${idPrefix}-reset-confirm-btn`}
              type="button"
              className="btn btn--danger btn--xs"
              disabled={resetInput.trim() !== 'RESET'}
              onClick={handleConfirmReset}
            >
              Confirm
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={() => {
                setResetConfirmOpen(false);
                setResetInput('');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {resetDoneNotice && (
        <p className="puzzle-settings-info" role="status">
          Puzzle progress reset to 800 rating.
        </p>
      )}
    </div>
  );
}
