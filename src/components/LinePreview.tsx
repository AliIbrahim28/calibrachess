import {
  formatNumberedLine,
  LONG_LINE_RELIABILITY_NOTE,
  SPOKEN_LINE_PREVIEW_PLIES,
} from '../coach/lineExtend';
import {
  MOVES_AHEAD_DEFAULT,
  MOVES_AHEAD_RELIABILITY_THRESHOLD,
} from '../coach/types';
import type { LinePreviewState } from '../coach/useCoach';
import { Icon } from './Icons';

interface LinePreviewProps {
  baseFen?: string;
  lineSan: string[];
  lineSummary: string;
  movesAhead?: number;
  isExtending?: boolean;
  /** In Review mode, label as "Coach's line" with dashed green styling and per-ply "idea" tags. */
  coachIdeaStyle?: boolean;
  preview: LinePreviewState | null;
  onStartPreview: () => void;
  onPrevStep: () => void;
  onNextStep: () => void;
  onSelectStep?: (stepIndex: number) => void;
  onExitPreview: () => void;
  onReadWholeLine?: () => void;
}

export function LinePreview({
  baseFen,
  lineSan,
  lineSummary,
  movesAhead = MOVES_AHEAD_DEFAULT,
  isExtending = false,
  coachIdeaStyle = false,
  preview,
  onStartPreview,
  onPrevStep,
  onNextStep,
  onSelectStep,
  onExitPreview,
  onReadWholeLine,
}: LinePreviewProps) {
  if (lineSan.length === 0) {
    return null;
  }

  const isPreviewing = preview !== null;
  const showReliabilityNote = movesAhead > MOVES_AHEAD_RELIABILITY_THRESHOLD;
  const numbered = baseFen
    ? formatNumberedLine(baseFen, lineSan, movesAhead)
    : lineSan.map((san, idx) => ({
        index: idx,
        san,
        label: `${idx + 1}. ${san}`,
        isMutedTail:
          showReliabilityNote && idx >= SPOKEN_LINE_PREVIEW_PLIES,
      }));

  return (
    <div
      className={`line-preview ${coachIdeaStyle ? 'line-preview--coach-idea' : ''}`}
    >
      <div className="line-preview__header">
        <span className="line-preview__label">
          {coachIdeaStyle ? "Coach's line" : 'The future of this move'}
          <span className="line-preview__depth-tag">
            {lineSan.length} {lineSan.length === 1 ? 'ply' : 'plies'}
          </span>
        </span>
        <div className="line-preview__header-actions">
          {onReadWholeLine && lineSan.length > SPOKEN_LINE_PREVIEW_PLIES && (
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={onReadWholeLine}
              title="Speak every move in this line"
            >
              <Icon name="volumeOn" size={12} />
              <span>Read the whole line</span>
            </button>
          )}
          {!isPreviewing ? (
            <button
              type="button"
              className="btn btn--xs"
              onClick={onStartPreview}
            >
              <Icon name="eye" size={12} />
              <span>Preview line</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--accent btn--xs"
              onClick={onExitPreview}
            >
              <Icon name="x" size={12} />
              <span>Exit preview</span>
            </button>
          )}
        </div>
      </div>

      {showReliabilityNote && (
        <p className="line-preview__reliability" role="note">
          {LONG_LINE_RELIABILITY_NOTE}
        </p>
      )}

      <div className="line-preview__moves">
        {numbered.map((item) => {
          const isCurrentStep = isPreviewing && preview.step === item.index + 1;
          const classes = [
            'line-preview__ply',
            isCurrentStep ? 'line-preview__ply--active' : '',
            item.isMutedTail ? 'line-preview__ply--tail' : '',
          ]
            .filter(Boolean)
            .join(' ');

          if (onSelectStep) {
            return (
              <button
                key={`${item.san}-${item.index}`}
                type="button"
                className={`${classes} line-preview__ply--clickable`}
                onClick={() => onSelectStep(item.index + 1)}
              >
                <span>{item.label}</span>
                {coachIdeaStyle && (
                  <span className="line-preview__idea-tag">idea</span>
                )}
              </button>
            );
          }

          return (
            <span key={`${item.san}-${item.index}`} className={classes}>
              <span>{item.label}</span>
              {coachIdeaStyle && (
                <span className="line-preview__idea-tag">idea</span>
              )}
            </span>
          );
        })}
        {isExtending && (
          <span className="line-preview__extending" role="status">
            Extending…
          </span>
        )}
      </div>

      {isPreviewing && (
        <div
          className="line-preview__controls"
          role="group"
          aria-label="Line preview controls"
        >
          <button
            type="button"
            className="btn btn--xs"
            disabled={preview.step <= 0}
            onClick={onPrevStep}
          >
            <Icon name="chevronLeft" size={13} />
            <span>Previous</span>
          </button>
          <span className="line-preview__step">
            Step {preview.step} / {preview.fens.length - 1}
          </span>
          <button
            type="button"
            className="btn btn--xs"
            disabled={preview.step >= preview.fens.length - 1}
            onClick={onNextStep}
          >
            <span>Next</span>
            <Icon name="chevronRight" size={13} />
          </button>
        </div>
      )}

      <p className="line-preview__summary">{lineSummary}</p>
    </div>
  );
}
