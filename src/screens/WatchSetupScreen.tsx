import { useMemo, useState } from 'react';
import { DrawRulesSettings } from '../components/DrawRulesSettings';
import { Icon } from '../components/Icons';
import { ScreenHeader } from '../components/ScreenHeader';
import {
  BOT_RATING_MAX,
  BOT_RATING_MIN,
  BOT_STRENGTH_LEVELS,
  formatApproxRating,
  getNearestStrengthLevel,
} from '../engine/strength';
import type { UiTheme } from '../hooks/useAppearance';
import type { WatchDrawRulesSettings } from '../watch/drawRules';
import {
  DEFAULT_BLACK_BOT_NAME,
  DEFAULT_WHITE_BOT_NAME,
  filterBotNameInput,
  formatBotDisplayLabel,
  MAX_BOT_NAME_LENGTH,
  normalizeBotName,
  suggestBotNamePair,
} from '../watch/names';
import {
  saveWatchConfig,
  validateCustomFen,
  type OpeningMode,
  type WatchMatchConfig,
} from '../watch/openings';

interface WatchSetupScreenProps {
  initialConfig: WatchMatchConfig;
  drawRules: WatchDrawRulesSettings;
  onDrawRulesChange: (next: WatchDrawRulesSettings) => void;
  workerError: string | null;
  onDismissWorkerError: () => void;
  theme: UiTheme;
  onToggleTheme: () => void;
  onOpenShortcuts: () => void;
  onGoHome: () => void;
  onOpenPuzzles?: () => void;
  onOpenEditor?: () => void;
  onStartMatch: (config: WatchMatchConfig) => void;
}

interface BotStrengthPickerProps {
  side: 'w' | 'b';
  name: string;
  rating: number;
  disabled?: boolean;
  onNameChange: (name: string) => void;
  onNameBlur: () => void;
  onChange: (rating: number) => void;
}

function BotStrengthPicker({
  side,
  name,
  rating,
  disabled = false,
  onNameChange,
  onNameBlur,
  onChange,
}: BotStrengthPickerProps) {
  const nearest = getNearestStrengthLevel(rating);
  const sideLabel = side === 'w' ? 'White bot' : 'Black bot';
  const defaultName =
    side === 'w' ? DEFAULT_WHITE_BOT_NAME : DEFAULT_BLACK_BOT_NAME;
  const displayName = normalizeBotName(name, side);
  const sliderId = `watch-rating-${side}`;
  const nameInputId = `watch-name-${side}`;

  return (
    <section
      className={`watch-bot-card ${disabled ? 'watch-bot-card--linked' : ''}`}
      aria-label={`${sideLabel} strength`}
    >
      <div className="watch-bot-card__head">
        <div className="watch-bot-card__title-group">
          <span
            className={`player-strip__dot player-strip__dot--${side}`}
            aria-hidden="true"
          />
          <h3 className="watch-bot-card__title">{sideLabel}</h3>
        </div>
        <span className="watch-bot-card__name">
          {formatBotDisplayLabel(displayName, rating)}
        </span>
      </div>

      <div className="watch-bot-name-row">
        <label htmlFor={nameInputId} className="setting-row__label">
          Name
        </label>
        <input
          id={nameInputId}
          type="text"
          className="text-input watch-bot-name-input"
          value={name}
          maxLength={MAX_BOT_NAME_LENGTH}
          placeholder={defaultName}
          autoComplete="off"
          onChange={(e) => onNameChange(filterBotNameInput(e.target.value))}
          onBlur={onNameBlur}
        />
      </div>

      <div className="watch-level-grid" role="group" aria-label={`${sideLabel} preset levels`}>
        {BOT_STRENGTH_LEVELS.map((level) => {
          const isSelected = nearest.id === level.id && Math.abs(rating - level.approxRating) <= 100;
          return (
            <button
              key={level.id}
              type="button"
              disabled={disabled}
              className={`watch-level-btn ${
                isSelected ? 'watch-level-btn--active' : ''
              }`}
              aria-pressed={isSelected}
              onClick={() => onChange(level.approxRating)}
            >
              <span className="watch-level-btn__label">{level.label}</span>
              <span className="watch-level-btn__rating">
                {level.ratingDisplay}
              </span>
            </button>
          );
        })}
      </div>

      <div className="watch-bot-card__slider">
        <div className="setting-row__slider-head">
          <label htmlFor={sliderId} className="setting-row__label">
            Approximate rating
          </label>
          <span className="setting-row__val">
            {nearest.label} · {formatApproxRating(rating)}
          </span>
        </div>
        <input
          id={sliderId}
          type="range"
          className="range-input"
          min={BOT_RATING_MIN}
          max={BOT_RATING_MAX}
          step={50}
          value={rating}
          disabled={disabled}
          aria-valuetext={`${formatApproxRating(rating)} approximate rating, ${nearest.label}`}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <div className="range-scale" aria-hidden="true">
          <span>~800</span>
          <span>~1600</span>
          <span>~2400</span>
          <span>~3000+</span>
        </div>
      </div>
    </section>
  );
}

export function WatchSetupScreen({
  initialConfig,
  drawRules,
  onDrawRulesChange,
  workerError,
  onDismissWorkerError,
  theme,
  onToggleTheme,
  onOpenShortcuts,
  onGoHome,
  onOpenPuzzles,
  onOpenEditor,
  onStartMatch,
}: WatchSetupScreenProps) {
  const [config, setConfig] = useState<WatchMatchConfig>(initialConfig);

  const updateConfig = (patch: Partial<WatchMatchConfig>) => {
    setConfig((prev) => {
      const next: WatchMatchConfig = { ...prev, ...patch };
      if (next.sameStrength) {
        next.blackRating = next.whiteRating;
      }
      saveWatchConfig(next);
      return next;
    });
  };

  const handleSwapSides = () => {
    setConfig((prev) => {
      const next: WatchMatchConfig = {
        ...prev,
        whiteName: prev.blackName,
        blackName: prev.whiteName,
        whiteRating: prev.blackRating,
        blackRating: prev.whiteRating,
      };
      saveWatchConfig(next);
      return next;
    });
  };

  const handleSuggestNames = () => {
    setConfig((prev) => {
      const pair = suggestBotNamePair(prev.whiteName, prev.blackName);
      const next: WatchMatchConfig = {
        ...prev,
        whiteName: pair.whiteName,
        blackName: pair.blackName,
      };
      saveWatchConfig(next);
      return next;
    });
  };

  const fenValidation = useMemo(() => {
    if (config.openingMode !== 'custom-fen') {
      return { valid: true, error: null, normalizedFen: null };
    }
    return validateCustomFen(config.customFen);
  }, [config.customFen, config.openingMode]);

  const canStart = config.openingMode !== 'custom-fen' || fenValidation.valid;

  const handleStart = () => {
    if (!canStart) return;
    onDismissWorkerError();
    const finalConfig: WatchMatchConfig = {
      ...config,
      whiteName: normalizeBotName(config.whiteName, 'w'),
      blackName: normalizeBotName(config.blackName, 'b'),
      blackRating: config.sameStrength ? config.whiteRating : config.blackRating,
    };
    saveWatchConfig(finalConfig);
    onStartMatch(finalConfig);
  };

  return (
    <div className="app-shell app-shell--setup">
      <ScreenHeader
        onGoHome={onGoHome}
        onOpenPuzzles={onOpenPuzzles}
        onOpenEditor={onOpenEditor}
        statusMessage="Watch setup"
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />

      <main className="setup-stage" aria-label="Watch two engines setup">
        <div className="setup-container">
          {workerError && (
            <div className="engine-error-banner setup-error-banner" role="alert">
              <Icon name="alert" size={15} />
              <span>
                <strong>Unable to start match:</strong> {workerError}
              </span>
              <button
                type="button"
                className="icon-close-btn"
                aria-label="Dismiss error"
                onClick={onDismissWorkerError}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          )}

          <div className="setup-header">
            <div>
              <h2 className="setup-heading">Watch two engines</h2>
              <p className="setup-subheading">
                Ratings are approximate. Both sides are classified live by
                full-strength Stockfish.
              </p>
            </div>

            <div className="setup-header__actions">
              <div className="setup-inline-toggle">
                <label
                  htmlFor="watch-same-strength-switch"
                  className="setting-row__label"
                >
                  Same strength for both
                </label>
                <button
                  id="watch-same-strength-switch"
                  type="button"
                  role="switch"
                  aria-checked={config.sameStrength}
                  className={`toggle-switch ${
                    config.sameStrength ? 'toggle-switch--on' : ''
                  }`}
                  onClick={() =>
                    updateConfig({
                      sameStrength: !config.sameStrength,
                      blackRating: !config.sameStrength
                        ? config.whiteRating
                        : config.blackRating,
                    })
                  }
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <button
                id="watch-suggest-names-btn"
                type="button"
                className="btn btn--sm"
                onClick={handleSuggestNames}
                title="Fill two short friendly bot names"
              >
                <Icon name="edit" size={14} />
                <span>Suggest names</span>
              </button>

              <button
                id="watch-swap-btn"
                type="button"
                className="btn btn--sm"
                onClick={handleSwapSides}
                title="Swap White and Black bot names and strengths"
              >
                <Icon name="flip" size={14} />
                <span>Swap</span>
              </button>
            </div>
          </div>

          <div className="setup-bots-grid">
            <BotStrengthPicker
              side="w"
              name={config.whiteName}
              rating={config.whiteRating}
              onNameChange={(whiteName) =>
                setConfig((prev) => ({ ...prev, whiteName }))
              }
              onNameBlur={() =>
                updateConfig({
                  whiteName: normalizeBotName(config.whiteName, 'w'),
                })
              }
              onChange={(whiteRating) => updateConfig({ whiteRating })}
            />

            <BotStrengthPicker
              side="b"
              name={config.blackName}
              rating={
                config.sameStrength ? config.whiteRating : config.blackRating
              }
              disabled={config.sameStrength}
              onNameChange={(blackName) =>
                setConfig((prev) => ({ ...prev, blackName }))
              }
              onNameBlur={() =>
                updateConfig({
                  blackName: normalizeBotName(config.blackName, 'b'),
                })
              }
              onChange={(blackRating) => updateConfig({ blackRating })}
            />
          </div>

          <section className="setup-options-card" aria-label="Match pacing and rules">
            <div className="setup-options-grid">
              <div className="setting-row setting-row--stack">
                <div className="setting-row__slider-head">
                  <label htmlFor="watch-think-slider" className="setting-row__label">
                    Thinking time per move
                  </label>
                  <span className="setting-row__val">
                    {config.thinkTimeSec.toFixed(1)} s
                  </span>
                </div>
                <input
                  id="watch-think-slider"
                  type="range"
                  className="range-input"
                  min={0.2}
                  max={2.0}
                  step={0.1}
                  value={config.thinkTimeSec}
                  onChange={(e) =>
                    updateConfig({ thinkTimeSec: Number(e.target.value) })
                  }
                />
                <div className="range-scale" aria-hidden="true">
                  <span>0.2 s</span>
                  <span>0.8 s</span>
                  <span>2.0 s</span>
                </div>
              </div>

              <div className="setting-row setting-row--stack">
                <div className="setting-row__slider-head">
                  <label htmlFor="watch-pace-slider" className="setting-row__label">
                    Move pace
                  </label>
                  <span className="setting-row__val">
                    {config.movePaceSec.toFixed(1)} s
                  </span>
                </div>
                <input
                  id="watch-pace-slider"
                  type="range"
                  className="range-input"
                  min={0.5}
                  max={5.0}
                  step={0.1}
                  value={config.movePaceSec}
                  onChange={(e) =>
                    updateConfig({ movePaceSec: Number(e.target.value) })
                  }
                />
                <div className="range-scale" aria-hidden="true">
                  <span>0.5 s fast</span>
                  <span>1.5 s</span>
                  <span>5.0 s slow</span>
                </div>
              </div>
            </div>

            <div className="setup-opening-row">
              <div className="setting-row">
                <span className="setting-row__label">Opening variety</span>
                <div className="segmented segmented--three">
                  {(
                    [
                      ['standard', 'Standard start'],
                      ['random-short', 'Random short opening'],
                      ['custom-fen', 'Custom FEN'],
                    ] as [OpeningMode, string][]
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      id={`watch-opening-${mode}`}
                      type="button"
                      className={`segmented__btn ${
                        config.openingMode === mode
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={config.openingMode === mode}
                      onClick={() => updateConfig({ openingMode: mode })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {config.openingMode === 'custom-fen' && (
                <div className="setup-fen-box">
                  <label htmlFor="watch-custom-fen" className="setting-row__label">
                    Starting FEN
                  </label>
                  <input
                    id="watch-custom-fen"
                    type="text"
                    className={`setup-fen-input ${
                      !fenValidation.valid ? 'setup-fen-input--invalid' : ''
                    }`}
                    placeholder="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
                    value={config.customFen}
                    onChange={(e) => updateConfig({ customFen: e.target.value })}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  {!fenValidation.valid && fenValidation.error && (
                    <span className="setup-fen-error" role="alert">
                      {fenValidation.error}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="setup-rules-row">
              <div className="setup-rule-item">
                <label
                  htmlFor="watch-autostop-switch"
                  className="setting-row__label"
                >
                  Auto-stop when decided (+10 pawns for 8 consecutive moves)
                </label>
                <button
                  id="watch-autostop-switch"
                  type="button"
                  role="switch"
                  aria-checked={config.autoStopDecided}
                  className={`toggle-switch ${
                    config.autoStopDecided ? 'toggle-switch--on' : ''
                  }`}
                  onClick={() =>
                    updateConfig({ autoStopDecided: !config.autoStopDecided })
                  }
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>

              <span className="setup-max-note">
                Max length: {drawRules.maxGameLengthMoves} moves (draw).
              </span>
            </div>
          </section>

          <section className="setup-options-card">
            <DrawRulesSettings
              settings={drawRules}
              onChange={onDrawRulesChange}
              idPrefix="setup-draw-rules"
            />
          </section>

          <div className="setup-footer">
            <button
              type="button"
              className="btn"
              onClick={onGoHome}
            >
              Back to Home
            </button>
            <button
              id="watch-start-match-btn"
              type="button"
              className="btn btn--accent setup-start-btn"
              disabled={!canStart}
              onClick={handleStart}
            >
              <Icon name="play" size={14} />
              <span>Start match</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
