import { useState } from 'react';
import { formatEvalNumber } from '../coach/explain';
import {
  MOVES_AHEAD_DEFAULT,
  type BestMoveAdvice,
  type LessonLength,
} from '../coach/types';
import type { LinePreviewState } from '../coach/useCoach';
import { Icon } from './Icons';
import { LinePreview } from './LinePreview';
import { MovesAheadSetting } from './MovesAheadSetting';
import { SpeakButton } from './SpeakButton';

interface BestMoveCardProps {
  baseFen?: string;
  advice: BestMoveAdvice | null;
  isVisible: boolean;
  isThinking: boolean;
  isGeminiEnhanced?: boolean;
  movesAhead?: number;
  lessonLength?: LessonLength;
  isExtendingLine?: boolean;
  onMovesAheadChange?: (next: number) => void;
  onLessonLengthChange?: (next: LessonLength) => void;
  onReveal: () => void;
  onSpeak: () => void;
  onReadWholeLine?: () => void;
  preview: LinePreviewState | null;
  onStartPreview: () => void;
  onPrevStep: () => void;
  onNextStep: () => void;
  onExitPreview: () => void;
}

export function BestMoveCard({
  baseFen,
  advice,
  isVisible,
  isThinking,
  isGeminiEnhanced = false,
  movesAhead = MOVES_AHEAD_DEFAULT,
  lessonLength,
  isExtendingLine = false,
  onMovesAheadChange,
  onLessonLengthChange,
  onReveal,
  onSpeak,
  onReadWholeLine,
  preview,
  onStartPreview,
  onPrevStep,
  onNextStep,
  onExitPreview,
}: BestMoveCardProps) {
  const [depthPopoverOpen, setDepthPopoverOpen] = useState(false);

  if (!isVisible) {
    return (
      <div className="coach-section coach-subcard--hidden-best">
        <div className="coach-section__header">
          <div className="coach-section__title-row">
            <Icon name="lightbulb" size={14} />
            <h3 className="coach-section__title">Best Move</h3>
          </div>
          <button
            type="button"
            className="btn btn--accent btn--xs"
            disabled={isThinking || !advice}
            onClick={onReveal}
          >
            Show best move
          </button>
        </div>
        <p className="coach-section__muted">
          Find the move yourself first, or press &ldquo;Show best move&rdquo;
          for the engine&rsquo;s idea.
        </p>
      </div>
    );
  }

  if (!advice) {
    return (
      <div className="coach-section">
        <div className="coach-section__header">
          <div className="coach-section__title-row">
            <Icon name="lightbulb" size={14} />
            <h3 className="coach-section__title">Best Move</h3>
          </div>
        </div>
        <p className="coach-section__muted">
          {isThinking
            ? 'Coach is still thinking…'
            : 'No suggestion available for this position.'}
        </p>
      </div>
    );
  }

  const evalLabel = formatEvalNumber(advice.evalCp, advice.mate);

  return (
    <div className="coach-section coach-subcard--best">
      <div className="coach-section__header">
        <div className="coach-section__title-row">
          <Icon name="lightbulb" size={14} />
          <h3 className="coach-section__title">Best Move</h3>
          <span className="best-move__san">{advice.moveSan}</span>
          <span className="best-move__eval">{evalLabel}</span>
        </div>
        <div className="coach-section__actions">
          {advice.isOnlyMove && (
            <span className="best-move__only-tag">Only move</span>
          )}
          {onMovesAheadChange && (
            <button
              id="best-move-depth-popover-btn"
              type="button"
              className={`btn btn--ghost btn--xs ${
                depthPopoverOpen ? 'btn--active' : ''
              }`}
              aria-expanded={depthPopoverOpen}
              title="Adjust moves ahead to explain"
              onClick={() => setDepthPopoverOpen((prev) => !prev)}
            >
              <Icon name="sliders" size={12} />
              <span>{movesAhead} ahead</span>
            </button>
          )}
          <SpeakButton
            label="Replay best move explanation"
            onClick={onSpeak}
          />
        </div>
      </div>

      {depthPopoverOpen && onMovesAheadChange && (
        <div className="inline-settings-popover" role="region" aria-label="Line depth settings">
          <MovesAheadSetting
            movesAhead={movesAhead}
            onMovesAheadChange={onMovesAheadChange}
            lessonLength={lessonLength}
            onLessonLengthChange={onLessonLengthChange}
            compact
            idPrefix="best-card"
          />
        </div>
      )}

      <p
        key={`best-exp-${isGeminiEnhanced ? 'g' : 't'}`}
        className={`best-move__explanation ${
          isGeminiEnhanced ? 'gemini-text-fade' : ''
        }`}
      >
        {advice.explanation}
      </p>

      <LinePreview
        baseFen={baseFen}
        lineSan={advice.lineSan}
        lineSummary={advice.lineSummary}
        movesAhead={movesAhead}
        isExtending={isExtendingLine}
        preview={preview}
        onStartPreview={onStartPreview}
        onPrevStep={onPrevStep}
        onNextStep={onNextStep}
        onExitPreview={onExitPreview}
        onReadWholeLine={onReadWholeLine}
      />

      {advice.alternatives.length > 0 && (
        <div className="best-move__alternatives">
          <span className="best-move__alt-label">Other options:</span>
          {advice.alternatives.map((alt) => (
            <span key={alt.moveUci} className="best-move__alt-chip">
              {alt.moveSan}{' '}
              <em>({formatEvalNumber(alt.evalCp, alt.mate)})</em>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
