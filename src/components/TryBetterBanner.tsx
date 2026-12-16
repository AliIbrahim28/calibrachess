import type { MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import type {
  TryBetterFeedback,
  TryBetterHintView,
} from '../review/tryBetter';
import { Icon } from './Icons';

interface TryBetterBannerProps {
  record: ClassifiedMoveRecord;
  isJudging: boolean;
  feedback: TryBetterFeedback | null;
  hint: TryBetterHintView;
  showingEngineAnswer: boolean;
  onHint: () => void;
  onShowAnswer: () => void;
  onGiveUp: () => void;
  onTryAgain: () => void;
  onBackToReview: () => void;
}

export function TryBetterBanner({
  record,
  isJudging,
  feedback,
  hint,
  showingEngineAnswer,
  onHint,
  onShowAnswer,
  onGiveUp,
  onTryAgain,
  onBackToReview,
}: TryBetterBannerProps) {
  const toneClass =
    feedback?.kind === 'better'
      ? 'try-better-feedback--better'
      : feedback?.kind === 'same-mistake' || feedback?.kind === 'worse'
        ? 'try-better-feedback--warn'
        : '';

  return (
    <section
      id="try-better-banner"
      className="try-better-banner"
      aria-label="Find a better move"
      aria-live="polite"
    >
      <div className="try-better-banner__head">
        <div className="try-better-banner__title-row">
          <Icon name="target" size={14} />
          <h3 className="try-better-banner__title">Find a better move</h3>
        </div>
        <button
          id="try-better-back-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onBackToReview}
        >
          <Icon name="x" size={12} />
          <span>Back to review</span>
        </button>
      </div>

      <p className="try-better-banner__prompt">
        Instead of <strong className="practice-move-code">{record.san}</strong>,
        play a stronger move for{' '}
        {record.color === 'w' ? 'White' : 'Black'} directly on the board.
      </p>

      {isJudging && (
        <div className="try-better-judging" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Checking your move with Stockfish…</span>
        </div>
      )}

      {!isJudging && feedback && (
        <div
          id="try-better-feedback"
          className={`try-better-feedback ${toneClass}`}
          data-feedback-kind={feedback.kind}
        >
          <p className="try-better-feedback__headline">{feedback.headline}</p>
          <p className="try-better-feedback__detail">{feedback.detail}</p>

          {feedback.kind === 'better' && feedback.hasEngineAlternative && !showingEngineAnswer && (
            <button
              id="try-better-show-engine-btn"
              type="button"
              className="btn btn--xs"
              onClick={onShowAnswer}
            >
              <Icon name="lightbulb" size={12} />
              <span>Show what the engine suggested ({feedback.engineBestSan})</span>
            </button>
          )}
        </div>
      )}

      {hint.text && (
        <p id="try-better-hint-text" className="try-better-hint">
          {hint.text}
        </p>
      )}

      {showingEngineAnswer && (
        <div id="try-better-answer-box" className="try-better-answer">
          Engine suggestion: <strong>{record.bestMoveSan}</strong>
          {record.bestLineSan.length > 1 && (
            <span className="try-better-answer__line">
              {' '}
              ({record.bestLineSan.slice(0, 4).join(' ')})
            </span>
          )}
        </div>
      )}

      <div className="try-better-banner__actions">
        {feedback && feedback.kind !== 'better' && (
          <button
            id="try-better-retry-btn"
            type="button"
            className="btn btn--accent btn--xs"
            onClick={onTryAgain}
          >
            <Icon name="undo" size={12} />
            <span>Try again</span>
          </button>
        )}

        <button
          id="try-better-hint-btn"
          type="button"
          className="btn btn--xs"
          disabled={hint.level >= 3 || isJudging}
          onClick={onHint}
        >
          <Icon name="lightbulb" size={12} />
          <span>
            {hint.level === 0 ? 'Hint' : `Hint (${hint.level}/3)`}
          </span>
        </button>

        <button
          id="try-better-show-answer-btn"
          type="button"
          className="btn btn--xs"
          disabled={isJudging}
          onClick={onShowAnswer}
        >
          <Icon name="eye" size={12} />
          <span>Show answer</span>
        </button>

        <button
          id="try-better-give-up-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onGiveUp}
        >
          <span>Give up</span>
        </button>
      </div>
    </section>
  );
}
