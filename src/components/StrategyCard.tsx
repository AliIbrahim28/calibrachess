import type { StrategyPlan } from '../coach/types';
import { Icon, type IconName } from './Icons';
import { SpeakButton } from './SpeakButton';

interface StrategyCardProps {
  plan: StrategyPlan;
  isGeminiTip?: boolean;
  onExplainPlan: () => void;
}

const PHASE_LABELS: Record<StrategyPlan['phase'], string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

function pickTipIcon(text: string): IconName {
  const lower = text.toLowerCase();
  if (lower.includes('because')) return 'scale';
  if (lower.includes('center')) return 'target';
  if (lower.includes('castle') || lower.includes('king')) return 'crown';
  if (lower.includes('loose') || lower.includes('tactic')) return 'zap';
  if (lower.includes('undefended') || lower.includes('shield')) return 'shield';
  if (lower.includes('passed pawn') || lower.includes('push')) return 'arrowUp';
  if (lower.includes('connect')) return 'link';
  return 'compass';
}

export function StrategyCard({
  plan,
  isGeminiTip = false,
  onExplainPlan,
}: StrategyCardProps) {
  return (
    <div className="coach-section">
      <div className="coach-section__header">
        <div className="coach-section__title-row">
          <Icon name="compass" size={14} />
          <h3 className="coach-section__title">Strategy</h3>
          <span className="phase-pill">{PHASE_LABELS[plan.phase]}</span>
        </div>
        <div className="coach-section__actions">
          <button
            type="button"
            className="btn btn--xs"
            onClick={onExplainPlan}
          >
            Explain plan
          </button>
          <SpeakButton label="Speak strategy plan" onClick={onExplainPlan} />
        </div>
      </div>

      <ul className="strategy-list">
        {plan.tips.map((tip, idx) => (
          <li key={idx} className="strategy-list__item">
            <span className="strategy-list__icon" aria-hidden="true">
              <Icon name={pickTipIcon(tip.text)} size={13} />
            </span>
            <span>{tip.text}</span>
          </li>
        ))}
        <li
          key={`eval-tip-${isGeminiTip ? 'g' : 't'}`}
          className={`strategy-list__item strategy-list__item--eval ${
            isGeminiTip ? 'gemini-text-fade' : ''
          }`}
        >
          <span className="strategy-list__icon" aria-hidden="true">
            <Icon name="scale" size={13} />
          </span>
          <span>{plan.evalTip.text}</span>
        </li>
      </ul>
    </div>
  );
}
