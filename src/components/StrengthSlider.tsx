import { getStrengthLabel } from '../engine/types';

interface StrengthSliderProps {
  skillLevel: number;
  onChange: (level: number) => void;
  disabled?: boolean;
}

export function StrengthSlider({
  skillLevel,
  onChange,
  disabled = false,
}: StrengthSliderProps) {
  const tier = getStrengthLabel(skillLevel);

  return (
    <section className="strength-card" aria-label="Engine strength">
      <div className="strength-card__header">
        <label htmlFor="engine-strength-slider" className="strength-card__title">
          Engine Strength
        </label>
        <span className="strength-card__value">
          <span className="strength-card__tier">{tier}</span>
          <span className="strength-card__level">Lvl {skillLevel}</span>
        </span>
      </div>

      <input
        id="engine-strength-slider"
        type="range"
        className="strength-card__slider"
        min={0}
        max={20}
        step={1}
        value={skillLevel}
        disabled={disabled}
        aria-valuetext={`Skill Level ${skillLevel}, ${tier}`}
        onChange={(event) => onChange(Number(event.target.value))}
      />

      <div className="strength-card__scale" aria-hidden="true">
        <span>0 · Beginner</span>
        <span>10 · Club</span>
        <span>20 · Max</span>
      </div>
    </section>
  );
}
