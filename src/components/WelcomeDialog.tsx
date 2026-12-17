import { useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { markWelcomeSeen } from '../hooks/welcomeState';
import { Button } from './ui/Button';

interface WelcomeStep {
  kicker: string;
  title: string;
  body: string;
  points: string[];
}

/** First run (Batch 3 P11): two short steps, then Home. */
const STEPS: WelcomeStep[] = [
  {
    kicker: 'Welcome',
    title: 'A coach at your board',
    body: 'Play the Coach bot at any level while a full-strength coach watches every move and speaks up when it matters.',
    points: [
      'Take back a mistake or ask for a hint',
      'Review finished games move by move',
      'Puzzles, engine matches and a board editor',
    ],
  },
  {
    kicker: 'Good to know',
    title: 'Everything stays with you',
    body: 'Stockfish runs in your browser. Your games and settings are saved on this device only.',
    points: [
      'Explanations work offline out of the box',
      'An optional Gemini key in Settings gives richer wording',
      'Press ? at any time to see keyboard shortcuts',
    ],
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
      aria-labelledby="welcome-title"
    >
      <div ref={dialogRef} className="modal-card modal-card--welcome wel">
        <div className="wel__top">
          <p className="wel__kicker">
            {step.kicker}
            <span className="wel__count">
              {stepIndex + 1} of {STEPS.length}
            </span>
          </p>
          <Button id="welcome-skip-btn" variant="link" size="sm" onClick={handleDismiss}>
            Skip
          </Button>
        </div>

        <h2 id="welcome-title" className="wel__title">
          {step.title}
        </h2>
        <p className="wel__body">{step.body}</p>
        <ul className="wel__points">
          {step.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>

        <div className="wel__actions">
          {stepIndex > 0 && (
            <Button id="welcome-back-btn" variant="secondary" onClick={() => setStepIndex(0)}>
              Back
            </Button>
          )}
          {isLast ? (
            <Button id="welcome-done-btn" variant="primary" onClick={handleDismiss}>
              Go to Home
            </Button>
          ) : (
            <Button
              id="welcome-next-btn"
              variant="primary"
              onClick={() => setStepIndex((i) => Math.min(STEPS.length - 1, i + 1))}
            >
              Next
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
