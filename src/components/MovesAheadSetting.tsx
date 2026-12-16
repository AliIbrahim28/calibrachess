import {
  LONG_LINE_RELIABILITY_NOTE,
} from '../coach/lineExtend';
import {
  clampMovesAhead,
  MOVES_AHEAD_MAX,
  MOVES_AHEAD_MIN,
  MOVES_AHEAD_RELIABILITY_THRESHOLD,
  type LessonLength,
  type ReviewCommentOn,
  type ReviewOpponentComments,
  type ReviewPacing,
} from '../coach/types';
import { Icon } from './Icons';

export interface MovesAheadSettingProps {
  movesAhead: number;
  onMovesAheadChange: (next: number) => void;
  lessonLength?: LessonLength;
  onLessonLengthChange?: (next: LessonLength) => void;
  reviewPacing?: ReviewPacing;
  onReviewPacingChange?: (next: ReviewPacing) => void;
  reviewCommentOn?: ReviewCommentOn;
  onReviewCommentOnChange?: (next: ReviewCommentOn) => void;
  reviewExplainOpponent?: ReviewOpponentComments;
  onReviewExplainOpponentChange?: (next: ReviewOpponentComments) => void;
  compact?: boolean;
  idPrefix?: string;
}

const LESSON_LENGTH_OPTIONS: { value: LessonLength; label: string }[] = [
  { value: 'short', label: 'Short' },
  { value: 'normal', label: 'Normal' },
  { value: 'full', label: 'Full' },
];

const COMMENT_ON_OPTIONS: { value: ReviewCommentOn; label: string }[] = [
  { value: 'mistakes', label: 'Mistakes only' },
  { value: 'mistakes-and-key', label: 'Mistakes & key' },
  { value: 'every-move', label: 'Every move' },
];

const OPPONENT_OPTIONS: { value: ReviewOpponentComments; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'key-moments', label: 'Key moments' },
  { value: 'every-move', label: 'Every move' },
];

export function MovesAheadSetting({
  movesAhead,
  onMovesAheadChange,
  lessonLength,
  onLessonLengthChange,
  reviewPacing,
  onReviewPacingChange,
  reviewCommentOn,
  onReviewCommentOnChange,
  reviewExplainOpponent,
  onReviewExplainOpponentChange,
  compact = false,
  idPrefix = 'coach',
}: MovesAheadSettingProps) {
  const clamped = clampMovesAhead(movesAhead);
  const showReliabilityNote = clamped > MOVES_AHEAD_RELIABILITY_THRESHOLD;
  const sliderId = `${idPrefix}-moves-ahead-slider`;

  return (
    <div
      className={`moves-ahead-setting ${compact ? 'moves-ahead-setting--compact' : ''}`}
    >
      <div className="setting-row setting-row--stack">
        <div className="setting-row__slider-head">
          <label htmlFor={sliderId} className="setting-row__label">
            Moves ahead to explain
          </label>
          <span
            id={`${idPrefix}-moves-ahead-value`}
            className="setting-row__val"
          >
            {clamped} {clamped === 1 ? 'move' : 'moves'} ahead
          </span>
        </div>

        <div className="moves-ahead-stepper">
          <button
            id={`${idPrefix}-moves-ahead-dec`}
            type="button"
            className="icon-ctrl-btn"
            aria-label="Decrease moves ahead"
            disabled={clamped <= MOVES_AHEAD_MIN}
            onClick={() => onMovesAheadChange(clampMovesAhead(clamped - 1))}
          >
            <span>&minus;</span>
          </button>

          <input
            id={sliderId}
            type="range"
            className="range-input"
            min={MOVES_AHEAD_MIN}
            max={MOVES_AHEAD_MAX}
            step={1}
            value={clamped}
            aria-valuetext={`${clamped} moves ahead`}
            onChange={(e) =>
              onMovesAheadChange(clampMovesAhead(Number(e.target.value)))
            }
          />

          <button
            id={`${idPrefix}-moves-ahead-inc`}
            type="button"
            className="icon-ctrl-btn"
            aria-label="Increase moves ahead"
            disabled={clamped >= MOVES_AHEAD_MAX}
            onClick={() => onMovesAheadChange(clampMovesAhead(clamped + 1))}
          >
            <span>+</span>
          </button>
        </div>

        {!compact && (
          <div className="range-scale" aria-hidden="true">
            <span>1</span>
            <span>6 Default</span>
            <span>10</span>
            <span>20</span>
          </div>
        )}

        {showReliabilityNote && (
          <p
            id={`${idPrefix}-moves-ahead-reliability-note`}
            className="moves-ahead-note"
            role="note"
          >
            <Icon name="alert" size={12} />
            <span>{LONG_LINE_RELIABILITY_NOTE}</span>
          </p>
        )}
      </div>

      {lessonLength && onLessonLengthChange && (
        <div className="setting-row">
          <span className="setting-row__label">Lesson length</span>
          <div className="segmented segmented--three">
            {LESSON_LENGTH_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                id={`${idPrefix}-lesson-length-${opt.value}`}
                type="button"
                className={`segmented__btn ${
                  lessonLength === opt.value ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={lessonLength === opt.value}
                onClick={() => onLessonLengthChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {reviewPacing && onReviewPacingChange && (
        <div className="setting-row">
          <span className="setting-row__label">Review pacing</span>
          <div className="segmented">
            <button
              id={`${idPrefix}-review-pacing-auto`}
              type="button"
              className={`segmented__btn ${
                reviewPacing === 'auto' ? 'segmented__btn--active' : ''
              }`}
              aria-pressed={reviewPacing === 'auto'}
              onClick={() => onReviewPacingChange('auto')}
            >
              Auto-advance
            </button>
            <button
              id={`${idPrefix}-review-pacing-wait`}
              type="button"
              className={`segmented__btn ${
                reviewPacing === 'wait' ? 'segmented__btn--active' : ''
              }`}
              aria-pressed={reviewPacing === 'wait'}
              onClick={() => onReviewPacingChange('wait')}
            >
              Wait for me
            </button>
          </div>
        </div>
      )}

      {reviewCommentOn && onReviewCommentOnChange && (
        <div className="setting-row setting-row--stack">
          <span className="setting-row__label">Comment on</span>
          <div className="segmented segmented--three">
            {COMMENT_ON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                id={`${idPrefix}-comment-on-${opt.value}`}
                type="button"
                className={`segmented__btn ${
                  reviewCommentOn === opt.value ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={reviewCommentOn === opt.value}
                onClick={() => onReviewCommentOnChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {reviewExplainOpponent && onReviewExplainOpponentChange && (
        <div className="setting-row setting-row--stack">
          <span className="setting-row__label">Explain opponent moves</span>
          <div className="segmented segmented--three">
            {OPPONENT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                id={`${idPrefix}-opponent-comments-${opt.value}`}
                type="button"
                className={`segmented__btn ${
                  reviewExplainOpponent === opt.value
                    ? 'segmented__btn--active'
                    : ''
                }`}
                aria-pressed={reviewExplainOpponent === opt.value}
                onClick={() => onReviewExplainOpponentChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
