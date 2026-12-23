import type { ReactNode } from 'react';
import { describeLcdEval } from './evalLabel';

interface PlayTopBarProps {
  title: string;
  subtitle: string;
  /** LCD eval reading ("+0.3"), or null to hide the window. */
  evalLabel: string | null;
  onBack: () => void;
  /** Sound switch and game menu, drawn at the right. */
  tools: ReactNode;
}

/** Phone top bar for Play, Review and Puzzles. */
export function PlayTopBar({ title, subtitle, evalLabel, onBack, tools }: PlayTopBarProps) {
  return (
    <header className="ptop">
      <button type="button" className="tool" aria-label="Back to Home" onClick={onBack}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      <div className="ptop__title">
        <b>{title}</b>
        <span>{subtitle}</span>
      </div>
      {evalLabel !== null && (
        <span className="lcd ptop__lcd" role="img" aria-label={`Evaluation: ${describeLcdEval(evalLabel)}`}>
          {evalLabel}
        </span>
      )}
      {tools}
    </header>
  );
}
