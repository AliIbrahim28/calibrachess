import { useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { markWelcomeSeen } from '../hooks/welcomeState';
import { Icon, type IconName } from './Icons';

interface WelcomeStep {
  icon: IconName;
  title: string;
  body: string;
}

const STEPS: WelcomeStep[] = [
  {
    icon: 'coach',
    title: 'Live Coach Mode',
    body: 'Play against Stockfish at any level from 0 to 20 while a full-strength coach watches every move, warns you on mistakes, lets you take back or ask for progressive hints, and explains plans with board arrows and voice.',
  },
  {
    icon: 'history',
    title: 'Review, History & Weaknesses',
    body: 'Finished games are saved automatically to History with full move ratings. Revisit any game without re-analyzing, track your accuracy and mistake patterns in Stats, and practice your worst positions one by one.',
  },
  {
    icon: 'settings',
    title: 'Optional Gemini Explanations',
    body: 'Built-in explanations work offline out of the box. For richer natural phrasing, add your own Gemini API key in Settings → Coach explanations (or in .env). Keys typed in Settings stay in your own browser.',
  },
];

interface WelcomeDialogProps {
  onClose: () => void;
}

export function WelcomeDialog({ onClose }: WelcomeDialogProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const handleDismiss = () => {
    markWelcomeSeen();
    onClose();
  };

  useFocusTrap(dialogRef, true, handleDismiss);

  const step = STEPS[stepIndex];
  const isLast = stepIndex === STEPS.length - 1;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Chess Coach"
    >
      <div ref={dialogRef} className="modal-card modal-card--welcome">
        <div className="welcome-header">
          <div className="welcome-step-badge">
            <Icon name={step.icon} size={16} />
            <span>
              Step {stepIndex + 1} of {STEPS.length}
            </span>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--xs"
            onClick={handleDismiss}
          >
            Skip
          </button>
        </div>

        <h2 className="modal-card__title">{step.title}</h2>
        <p className="modal-card__subtitle welcome-body">{step.body}</p>

        <div className="welcome-dots" aria-hidden="true">
          {STEPS.map((s, idx) => (
            <span
              key={s.title}
              className={`welcome-dot ${
                idx === stepIndex ? 'welcome-dot--active' : ''
              }`}
            />
          ))}
        </div>

        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            disabled={stepIndex === 0}
            onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
          >
            Back
          </button>

          {isLast ? (
            <button
              type="button"
              className="btn btn--accent btn--sm"
              onClick={handleDismiss}
            >
              Start playing
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--accent btn--sm"
              onClick={() =>
                setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))
              }
            >
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
