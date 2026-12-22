import type { WarningExplanationText } from '../coach/explain';
import type { CoachWarning } from '../coach/types';
import { Icon } from './Icons';
import { MoveClassGlyph } from './MoveBadge';
import { SpeakButton } from './SpeakButton';

interface WarningMessageProps {
  warning: CoachWarning;
  explanation: WarningExplanationText & { isGemini?: boolean };
  hintExplanation: string | null;
  onSpeak: () => void;
}

/**
 * The warning text after a weak move (headline, why, pattern, next-time tip
 * and the hint ladder). Shown inside that move's message in the coach feed.
 */
export function WarningMessage({
  warning,
  explanation,
  hintExplanation,
  onSpeak,
}: WarningMessageProps) {
  const { hintLevel, bestMoveFrom, bestMoveTo, moveRecord } = warning;
  const moveClass = moveRecord.class;

  return (
    <div
      className="warning-banner warning-banner--message"
      role="alert"
      data-warning-class={moveClass}
      style={{
        borderColor: `var(--class-${moveClass})`,
        backgroundColor: `var(--class-${moveClass}-tint)`,
      }}
    >
      <div className="warning-banner__top">
        <span
          className="warning-banner__badge"
          style={{ backgroundColor: `var(--class-${moveClass})` }}
          aria-hidden="true"
        >
          <MoveClassGlyph moveClass={moveClass} size={11} />
        </span>
        <strong
          className="warning-banner__headline"
          style={{ color: `var(--class-${moveClass})` }}
        >
          {explanation.headline}
        </strong>
        <SpeakButton label="Replay warning explanation" onClick={onSpeak} />
      </div>

      <p
        key={`warn-body-${explanation.isGemini ? 'g' : 't'}`}
        className={`warning-banner__body ${
          explanation.isGemini ? 'gemini-text-fade' : ''
        }`}
      >
        {explanation.body}
      </p>

      {explanation.patternLabel && (
        <div className="warning-banner__detail">
          <span className="warning-banner__pattern-tag">
            Pattern: {explanation.patternLabel}
          </span>
        </div>
      )}

      {explanation.nextTimeTip && (
        <p
          key={`warn-tip-${explanation.isGemini ? 'g' : 't'}`}
          className={`warning-banner__next-time ${
            explanation.isGemini ? 'gemini-text-fade' : ''
          }`}
        >
          <strong>Next time:</strong> {explanation.nextTimeTip}
        </p>
      )}

      {hintLevel >= 1 && bestMoveFrom && (
        <div className="warning-banner__hint" data-hint-level={hintLevel}>
          <Icon name="lightbulb" size={14} />
          {hintLevel === 1 && (
            <span>
              <strong>Hint 1/3:</strong> Try moving the piece on{' '}
              <code>{bestMoveFrom}</code>.
            </span>
          )}
          {hintLevel === 2 && (
            <span>
              <strong>Hint 2/3:</strong> Consider{' '}
              <code>{moveRecord.bestMoveSan}</code> ({bestMoveFrom} →{' '}
              {bestMoveTo}).
            </span>
          )}
          {hintLevel >= 3 && (
            <span>
              <strong>Hint 3/3:</strong>{' '}
              {hintExplanation ??
                `Play ${moveRecord.bestMoveSan} instead of ${moveRecord.san}.`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface WarningActionsProps {
  warning: CoachWarning;
  onTakeBack: () => void;
  onShowHint: () => void;
  onContinue: () => void;
}

/** Take back / hint / continue buttons for the live warning, kept in the panel's action dock. */
export function WarningActions({
  warning,
  onTakeBack,
  onShowHint,
  onContinue,
}: WarningActionsProps) {
  const { hintLevel, moveRecord } = warning;
  const hintButtonLabel =
    hintLevel === 0
      ? 'Show hint'
      : hintLevel < 3
        ? `Next hint (${hintLevel}/3)`
        : 'Hint shown (3/3)';

  return (
    <div
      className="warning-banner__actions warning-actions"
      data-warning-class={moveRecord.class}
      style={{ borderColor: `var(--class-${moveRecord.class})` }}
    >
      <button
        type="button"
        className="btn btn--accent btn--xs"
        onClick={onTakeBack}
      >
        Take back and try again <kbd className="kbd-hint">Z</kbd>
      </button>

      <button
        type="button"
        className="btn btn--xs"
        disabled={hintLevel >= 3}
        onClick={onShowHint}
      >
        {hintButtonLabel} <kbd className="kbd-hint">H</kbd>
      </button>

      <button
        type="button"
        className="btn btn--ghost btn--xs"
        onClick={onContinue}
      >
        Continue anyway <kbd className="kbd-hint">Enter</kbd>
      </button>
    </div>
  );
}
