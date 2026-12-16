import { Icon } from './Icons';

interface PuzzleHintsProps {
  hintLevel: 0 | 1 | 2 | 3;
  hintText: string | null;
  wrongAttempts: number;
  isFinished: boolean;
  isSolutionPlaying: boolean;
  onRequestHint: () => void;
}

export function PuzzleHints({
  hintLevel,
  hintText,
  wrongAttempts,
  isFinished,
  isSolutionPlaying,
  onRequestHint,
}: PuzzleHintsProps) {
  const showNudge = !isFinished && wrongAttempts >= 2 && hintLevel === 0;
  const maxReached = hintLevel >= 3;

  return (
    <div
      id="puzzle-hints-slot"
      className="puzzle-hints-slot"
      aria-live="polite"
    >
      {hintLevel > 0 && hintText ? (
        <div className="puzzle-hint-box">
          <div className="puzzle-hint-box__head">
            <span className="puzzle-hint-box__title">
              <Icon name="lightbulb" size={13} />
              <span>Hint {hintLevel} / 3</span>
            </span>
            {!isFinished && !maxReached && !isSolutionPlaying && (
              <button
                id="puzzle-more-hint-btn"
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={onRequestHint}
              >
                Next hint (H)
              </button>
            )}
          </div>
          <p id="puzzle-hint-text" className="puzzle-hint-box__text">
            {hintText}
          </p>
        </div>
      ) : showNudge ? (
        <div id="puzzle-hint-nudge" className="puzzle-hint-nudge" role="status">
          <Icon name="lightbulb" size={13} />
          <span>Stuck on this tactic?</span>
          <button
            id="puzzle-nudge-hint-btn"
            type="button"
            className="btn btn--accent btn--xs"
            onClick={onRequestHint}
          >
            Show hint
          </button>
        </div>
      ) : (
        <p className="puzzle-hint-placeholder">
          Press <strong>Hint (H)</strong> for a 3-step nudge: piece, arrow, then
          tactical idea.
        </p>
      )}
    </div>
  );
}
