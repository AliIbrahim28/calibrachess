import { Icon } from '../Icons';

interface SoundButtonProps {
  muted: boolean;
  onToggle: () => void;
}

/** Mute switch for board and coach sounds; the choice is saved. */
export function SoundButton({ muted, onToggle }: SoundButtonProps) {
  return (
    <button
      type="button"
      className="tool"
      aria-pressed={muted}
      aria-label={muted ? 'Sound off, turn sound on' : 'Sound on, mute sounds'}
      title={muted ? 'Sound off' : 'Sound on'}
      onClick={onToggle}
    >
      <Icon name={muted ? 'volumeOff' : 'volumeOn'} size={18} />
    </button>
  );
}
