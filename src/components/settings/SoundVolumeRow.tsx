interface SoundVolumeRowProps {
  volume: number;
  disabled?: boolean;
  onChange: (volume: number) => void;
}

/** Master volume for every game sound (saved with the sound settings). */
export function SoundVolumeRow({ volume, disabled, onChange }: SoundVolumeRowProps) {
  const percent = Math.round(volume * 100);
  return (
    <div className="setting-row setting-row--stack">
      <div className="setting-row__slider-head">
        <label htmlFor="sound-volume-slider" className="setting-row__label">
          Volume
        </label>
        <span className="setting-row__val">{percent}%</span>
      </div>
      <input
        id="sound-volume-slider"
        type="range"
        className="range-input"
        min={0}
        max={100}
        step={5}
        value={percent}
        disabled={disabled}
        aria-valuetext={`${percent} percent`}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
    </div>
  );
}
