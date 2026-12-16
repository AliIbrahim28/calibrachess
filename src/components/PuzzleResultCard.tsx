import type { LinePreviewState } from '../coach/useCoach';
import type { PuzzleLearningExplanation } from '../puzzles/explain';
import type { PuzzleSolveOutcome } from '../puzzles/types';
import { Icon } from './Icons';
import { LinePreview } from './LinePreview';
import { SpeakButton } from './SpeakButton';

interface PuzzleResultCardProps {
  outcome: PuzzleSolveOutcome;
  timeMs: number;
  attempts: number;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  ratingCounted: boolean;
  explanation: PuzzleLearningExplanation | null;
  movesAhead: number;
  linePreview: LinePreviewState | null;
  isPlayingLineOnBoard: boolean;
  onPlayLineOnBoard: () => void;
  onStartPreview: () => void;
  onPrevPreview: () => void;
  onNextPreview: () => void;
  onSelectPreviewStep: (step: number) => void;
  onExitPreview: () => void;
  onSpeakExplanation: () => void;
  onNextPuzzle: () => void;
  onRetryPuzzle: () => void;
  onAnalyzePosition: () => void;
  onEditPosition?: () => void;
}

function formatDuration(ms: number): string {
  const secs = Math.max(0, Math.round(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s}s`;
}

export function PuzzleResultCard({
  outcome,
  timeMs,
  attempts,
  ratingBefore,
  ratingAfter,
  ratingDelta,
  ratingCounted,
  explanation,
  movesAhead,
  linePreview,
  isPlayingLineOnBoard,
  onPlayLineOnBoard,
  onStartPreview,
  onPrevPreview,
  onNextPreview,
  onSelectPreviewStep,
  onExitPreview,
  onSpeakExplanation,
  onNextPuzzle,
  onRetryPuzzle,
  onAnalyzePosition,
  onEditPosition,
}: PuzzleResultCardProps) {
  const isSuccess = outcome === 'solved-clean' || outcome === 'solved-help';
  const title =
    outcome === 'solved-clean'
      ? 'Solved cleanly'
      : outcome === 'solved-help'
        ? 'Solved with help'
        : outcome === 'skipped'
          ? 'Puzzle skipped'
          : 'Puzzle failed';

  const deltaLabel = !ratingCounted
    ? 'Unrated'
    : ratingDelta > 0
      ? `+${ratingDelta}`
      : ratingDelta < 0
        ? String(ratingDelta)
        : '0';

  return (
    <div
      id="puzzle-result-card"
      className={`puzzle-result-card puzzle-result-card--${isSuccess ? 'ok' : 'fail'}`}
      aria-live="polite"
    >
      {/* Flat Result Header */}
      <div className="puzzle-result-card__head">
        <div className="puzzle-result-card__title-row">
          <span
            className={`puzzle-result-card__icon ${
              isSuccess
                ? 'puzzle-result-card__icon--ok'
                : 'puzzle-result-card__icon--fail'
            }`}
            aria-hidden="true"
          >
            <Icon name={isSuccess ? 'check' : 'x'} size={15} />
          </span>
          <h3 id="puzzle-result-title" className="puzzle-result-card__title">
            {title}
          </h3>
        </div>

        <button
          id="puzzle-next-primary-btn"
          type="button"
          className="btn btn--accent btn--sm"
          onClick={onNextPuzzle}
        >
          <span>Next puzzle</span>
          <Icon name="chevronRight" size={14} />
        </button>
      </div>

      {/* Metrics */}
      <div className="puzzle-result-card__metrics">
        <div className="watch-metric">
          <span className="watch-metric__label">Time</span>
          <span className="watch-metric__value">{formatDuration(timeMs)}</span>
        </div>
        <div className="watch-metric">
          <span className="watch-metric__label">Attempts</span>
          <span className="watch-metric__value">{attempts}</span>
        </div>
        <div className="watch-metric">
          <span className="watch-metric__label">Rating</span>
          <span
            id="puzzle-rating-change"
            className={`watch-metric__value ${
              ratingDelta > 0
                ? 'puzzle-delta--up'
                : ratingDelta < 0
                  ? 'puzzle-delta--down'
                  : ''
            }`}
          >
            {ratingCounted ? `${ratingAfter} (${deltaLabel})` : `${ratingBefore} (unrated)`}
          </span>
        </div>
      </div>

      {/* Secondary actions */}
      <div className="puzzle-result-card__actions">
        <button
          id="puzzle-result-retry-btn"
          type="button"
          className="btn btn--xs"
          onClick={onRetryPuzzle}
          title="Retry this puzzle (R)"
        >
          <Icon name="replay" size={12} />
          <span>Retry</span>
        </button>
        <button
          id="puzzle-result-analyze-btn"
          type="button"
          className="btn btn--xs"
          onClick={onAnalyzePosition}
          title="Open free analysis board from this position"
        >
          <Icon name="compass" size={12} />
          <span>Analyze</span>
        </button>
        {onEditPosition && (
          <button
            id="puzzle-result-edit-btn"
            type="button"
            className="btn btn--xs"
            onClick={onEditPosition}
            title="Open this position in the Board Editor"
          >
            <Icon name="edit" size={12} />
            <span>Edit position</span>
          </button>
        )}
      </div>

      {/* What to learn panel */}
      {explanation && (
        <section
          id="puzzle-what-to-learn"
          className="puzzle-learn-panel"
          aria-label="What to learn"
        >
          <div className="puzzle-learn-panel__head">
            <div className="puzzle-learn-panel__title-row">
              <Icon name="coach" size={14} />
              <h4 className="watch-card-title">What to learn</h4>
            </div>
            <div className="puzzle-learn-panel__head-actions">
              <button
                id="puzzle-play-line-btn"
                type="button"
                className="btn btn--xs"
                disabled={isPlayingLineOnBoard || explanation.solutionUci.length === 0}
                onClick={onPlayLineOnBoard}
              >
                <Icon name="play" size={12} />
                <span>
                  {isPlayingLineOnBoard ? 'Playing…' : 'Play it on the board'}
                </span>
              </button>
              <SpeakButton
                id="puzzle-learn-speak-btn"
                label="Replay puzzle explanation"
                onClick={onSpeakExplanation}
              />
            </div>
          </div>

          {/* Themes with one-line descriptions */}
          <ul className="puzzle-learn-themes">
            {explanation.themes.map((t) => (
              <li key={t.id} className="puzzle-learn-themes__item">
                <strong>{t.name}:</strong> {t.description}
              </li>
            ))}
          </ul>

          {/* Why it works */}
          <p
            key={`why-${explanation.isGeminiEnhanced ? 'g' : 't'}`}
            id="puzzle-why-it-works"
            className={`puzzle-learn-panel__text ${
              explanation.isGeminiEnhanced ? 'gemini-text-fade' : ''
            }`}
          >
            {explanation.whyItWorks}
          </p>

          {/* Wrong attempt refutation */}
          {explanation.wrongAttemptText && (
            <p
              id="puzzle-wrong-attempt-note"
              className="puzzle-learn-panel__wrong"
            >
              <Icon name="alert" size={13} />
              <span>{explanation.wrongAttemptText}</span>
            </p>
          )}

          {/* Look for this next time */}
          <p id="puzzle-next-time-tip" className="puzzle-learn-panel__tip">
            <strong>Look for this next time:</strong> {explanation.nextTimeTip}
          </p>

          {/* Numbered Coach's line preview */}
          {explanation.solutionSan.length > 0 && (
            <LinePreview
              baseFen={explanation.solutionBaseFen}
              lineSan={explanation.solutionSan}
              lineSummary=""
              movesAhead={movesAhead}
              coachIdeaStyle
              preview={linePreview}
              onStartPreview={onStartPreview}
              onPrevStep={onPrevPreview}
              onNextStep={onNextPreview}
              onSelectStep={onSelectPreviewStep}
              onExitPreview={onExitPreview}
            />
          )}
        </section>
      )}
    </div>
  );
}
