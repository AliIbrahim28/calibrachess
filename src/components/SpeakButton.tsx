import { Icon } from './Icons';

interface SpeakButtonProps {
  id?: string;
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}

export function SpeakButton({
  id,
  label,
  title,
  disabled = false,
  onClick,
}: SpeakButtonProps) {
  return (
    <button
      id={id}
      type="button"
      className="speak-btn"
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="volumeOn" size={14} />
    </button>
  );
}
