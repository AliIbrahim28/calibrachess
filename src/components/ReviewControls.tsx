import { useEffect, useRef, useState } from 'react';
import type {
  CoachSettings,
  LessonLength,
  ReviewCommentOn,
  ReviewOpponentComments,
  ReviewPacing,
} from '../coach/types';
import type {
  WalkthroughSpeedMultiplier,
  WalkthroughStatus,
} from '../review/useWalkthrough';
import { Icon } from './Icons';
import { MovesAheadSetting } from './MovesAheadSetting';

const SPEED_OPTIONS: readonly WalkthroughSpeedMultiplier[] = [0.5, 1, 1.5, 2];

interface ReviewControlsProps {
  viewIndex: number;
  totalPlies: number;
  walkthroughStatus: WalkthroughStatus;
  speedMultiplier: WalkthroughSpeedMultiplier;
  canPrevMistake: boolean;
  canNextMistake: boolean;
  coachSettings: CoachSettings;
  onUpdateCoachSettings: (patch: Partial<CoachSettings>) => void;
  onStart: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEnd: () => void;
  onTogglePlayPause: () => void;
  onSpeedChange: (speed: WalkthroughSpeedMultiplier) => void;
  onPrevMistake: () => void;
  onNextMistake: () => void;
  onFlipBoard: () => void;
  onExitReview: () => void;
  onOpenSettingsPopover?: () => void;
}

export function ReviewControls({
  viewIndex,
  totalPlies,
  walkthroughStatus,
  speedMultiplier,
  canPrevMistake,
  canNextMistake,
  coachSettings,
  onUpdateCoachSettings,
  onStart,
  onPrev,
  onNext,
  onEnd,
  onTogglePlayPause,
  onSpeedChange,
  onPrevMistake,
  onNextMistake,
  onFlipBoard,
  onExitReview,
  onOpenSettingsPopover,
}: ReviewControlsProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setSettingsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [settingsOpen]);

  const isPlaying = walkthroughStatus === 'playing';
  const isPaused = walkthroughStatus === 'paused';

  return (
    <div
      className="review-controls-bar"
      role="toolbar"
      aria-label="Review playback controls"
    >
      <div className="review-controls-group">
        <button
          id="review-start-btn"
          type="button"
          className="icon-ctrl-btn"
          disabled={viewIndex <= 0}
          aria-label="Go to start"
          title="Start (Home)"
          onClick={onStart}
        >
          <Icon name="skipBack" size={14} />
        </button>

        <button
          id="review-prev-btn"
          type="button"
          className="icon-ctrl-btn"
          disabled={viewIndex <= 0}
          aria-label="Previous move"
          title="Previous move (Left arrow)"
          onClick={onPrev}
        >
          <Icon name="chevronLeft" size={14} />
        </button>

        <button
          id="review-play-pause-btn"
          type="button"
          className="btn btn--accent btn--sm"
          disabled={totalPlies === 0}
          onClick={onTogglePlayPause}
          title={
            isPlaying
              ? 'Pause walkthrough (Space)'
              : isPaused
                ? 'Resume walkthrough (Space)'
                : 'Play Coach walkthrough (Space)'
          }
        >
          <Icon name={isPlaying ? 'pause' : 'play'} size={13} />
          <span>{isPlaying ? 'Pause' : isPaused ? 'Resume' : 'Play'}</span>
        </button>

        <button
          id="review-next-btn"
          type="button"
          className="icon-ctrl-btn"
          disabled={viewIndex >= totalPlies}
          aria-label="Next move"
          title="Next move (Right arrow)"
          onClick={onNext}
        >
          <Icon name="chevronRight" size={14} />
        </button>

        <button
          id="review-end-btn"
          type="button"
          className="icon-ctrl-btn"
          disabled={viewIndex >= totalPlies}
          aria-label="Go to end"
          title="End (End)"
          onClick={onEnd}
        >
          <Icon name="skipForward" size={14} />
        </button>
      </div>

      <div
        className="watch-speed-pills"
        role="group"
        aria-label="Walkthrough speed"
      >
        {SPEED_OPTIONS.map((mult) => (
          <button
            key={mult}
            id={`review-speed-${String(mult).replace('.', '_')}`}
            type="button"
            className={`watch-speed-btn ${
              speedMultiplier === mult ? 'watch-speed-btn--active' : ''
            }`}
            aria-pressed={speedMultiplier === mult}
            onClick={() => onSpeedChange(mult)}
          >
            {mult}x
          </button>
        ))}
      </div>

      <div className="review-controls-group">
        <button
          id="review-prev-mistake-btn"
          type="button"
          className="btn btn--xs"
          disabled={!canPrevMistake}
          onClick={onPrevMistake}
          title="Previous mistake (P)"
        >
          <Icon name="chevronLeft" size={12} />
          <span>Prev mistake</span>
        </button>

        <button
          id="review-next-mistake-btn"
          type="button"
          className="btn btn--xs"
          disabled={!canNextMistake}
          onClick={onNextMistake}
          title="Next mistake (N)"
        >
          <span>Next mistake</span>
          <Icon name="chevronRight" size={12} />
        </button>

        <button
          id="review-flip-btn"
          type="button"
          className="icon-ctrl-btn"
          aria-label="Flip board"
          title="Flip board"
          onClick={onFlipBoard}
        >
          <Icon name="flip" size={14} />
        </button>

        <div className="popover-anchor">
          <button
            ref={triggerRef}
            id="review-settings-popover-btn"
            type="button"
            className={`icon-ctrl-btn ${settingsOpen ? 'icon-ctrl-btn--active' : ''}`}
            aria-label="Review coach settings"
            aria-expanded={settingsOpen}
            aria-haspopup="dialog"
            title="Moves ahead & walkthrough settings"
            onClick={() =>
              setSettingsOpen((prev) => {
                const next = !prev;
                if (next) onOpenSettingsPopover?.();
                return next;
              })
            }
          >
            <Icon name="sliders" size={14} />
          </button>

          {settingsOpen && (
            <div
              ref={popoverRef}
              id="review-settings-popover"
              className="quick-popover review-controls-popover"
              role="dialog"
              aria-label="Walkthrough settings"
            >
              <div className="quick-popover__head">
                <span className="quick-popover__title">Review Coach</span>
                <button
                  type="button"
                  className="icon-close-btn"
                  aria-label="Close review settings"
                  onClick={() => setSettingsOpen(false)}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
              <div className="quick-popover__group">
                <MovesAheadSetting
                  movesAhead={coachSettings.movesAhead}
                  onMovesAheadChange={(movesAhead) =>
                    onUpdateCoachSettings({ movesAhead })
                  }
                  lessonLength={coachSettings.lessonLength}
                  onLessonLengthChange={(lessonLength: LessonLength) =>
                    onUpdateCoachSettings({ lessonLength })
                  }
                  reviewPacing={coachSettings.reviewPacing}
                  onReviewPacingChange={(reviewPacing: ReviewPacing) =>
                    onUpdateCoachSettings({ reviewPacing })
                  }
                  reviewCommentOn={coachSettings.reviewCommentOn}
                  onReviewCommentOnChange={(reviewCommentOn: ReviewCommentOn) =>
                    onUpdateCoachSettings({ reviewCommentOn })
                  }
                  reviewExplainOpponent={coachSettings.reviewExplainOpponent}
                  onReviewExplainOpponentChange={(
                    reviewExplainOpponent: ReviewOpponentComments,
                  ) => onUpdateCoachSettings({ reviewExplainOpponent })}
                  compact
                  idPrefix="review-popover"
                />
              </div>
            </div>
          )}
        </div>

        <button
          id="review-exit-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onExitReview}
          title="Exit review (Escape)"
        >
          <Icon name="x" size={13} />
          <span>Exit</span>
        </button>
      </div>
    </div>
  );
}
