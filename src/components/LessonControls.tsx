import type { LessonPlayerStatus } from '../hooks/useLessonPlayer';
import { Icon } from './Icons';

interface LessonControlsProps {
  status: LessonPlayerStatus;
  stepIndex: number;
  totalSteps: number;
  isSpeaking: boolean;
  onPrev: () => void;
  onTogglePlayPause: () => void;
  onNext: () => void;
  onReplay: () => void;
  onSkip: () => void;
  onSelectStep: (index: number) => void;
}

export function LessonControls({
  status,
  stepIndex,
  totalSteps,
  isSpeaking,
  onPrev,
  onTogglePlayPause,
  onNext,
  onReplay,
  onSkip,
  onSelectStep,
}: LessonControlsProps) {
  if (status === 'idle' || totalSteps === 0) {
    return null;
  }

  const isPaused = status === 'paused';
  const isFinished = status === 'finished';

  return (
    <div
      className="lesson-controls"
      role="region"
      aria-label="Lesson playback controls"
    >
      <div className="lesson-controls__row">
        <div className="lesson-controls__status">
          {isSpeaking ? (
            <span className="now-speaking-pill">
              <Icon name="volumeOn" size={12} />
              <span>Speaking</span>
            </span>
          ) : isPaused ? (
            <span className="lesson-status-label">Paused</span>
          ) : isFinished ? (
            <span className="lesson-status-label">Done</span>
          ) : (
            <span className="lesson-status-label">
              {stepIndex + 1}/{totalSteps}
            </span>
          )}

          <div
            className="lesson-progress-dots"
            role="tablist"
            aria-label="Lesson steps"
          >
            {Array.from({ length: totalSteps }, (_, idx) => {
              const isActive = !isFinished && idx === stepIndex;
              const isCompleted = isFinished || idx < stepIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`lesson-dot ${
                    isActive
                      ? 'lesson-dot--active'
                      : isCompleted
                        ? 'lesson-dot--done'
                        : ''
                  }`}
                  aria-label={`Go to step ${idx + 1}`}
                  aria-selected={isActive}
                  role="tab"
                  onClick={() => onSelectStep(idx)}
                />
              );
            })}
          </div>
        </div>

        <div className="lesson-controls__buttons">
          <button
            type="button"
            className="btn btn--xs"
            disabled={!isFinished && stepIndex <= 0}
            onClick={onPrev}
            aria-label="Previous step"
          >
            <Icon name="chevronLeft" size={13} />
            <span>Previous</span>
          </button>

          <button
            type="button"
            className="btn btn--accent btn--xs"
            onClick={onTogglePlayPause}
            aria-label={isPaused || isFinished ? 'Play lesson' : 'Pause lesson'}
          >
            <Icon name={isPaused || isFinished ? 'play' : 'pause'} size={12} />
            <span>{isPaused || isFinished ? 'Play' : 'Pause'}</span>
          </button>

          <button
            type="button"
            className="btn btn--xs"
            disabled={isFinished}
            onClick={onNext}
            aria-label="Next step"
          >
            <span>Next</span>
            <Icon name="chevronRight" size={13} />
          </button>

          <button
            type="button"
            className="btn btn--xs"
            onClick={onReplay}
            aria-label="Replay lesson"
          >
            <Icon name="replay" size={12} />
            <span>Replay</span>
          </button>

          <button
            type="button"
            className="btn btn--ghost btn--xs"
            onClick={onSkip}
            aria-label="Skip lesson"
          >
            <Icon name="x" size={12} />
            <span>Skip</span>
          </button>
        </div>
      </div>
    </div>
  );
}
