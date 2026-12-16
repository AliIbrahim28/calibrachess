import { Icon } from './Icons';

interface ControlsProps {
  canUndo: boolean;
  canResign: boolean;
  showEvalBar: boolean;
  isMuted: boolean;
  onNewGame: () => void;
  onUndo: () => void;
  onFlipBoard: () => void;
  onResign: () => void;
  onToggleEvalBar: () => void;
  onToggleMute: () => void;
  onEditPosition?: () => void;
}

export function Controls({
  canUndo,
  canResign,
  showEvalBar,
  isMuted,
  onNewGame,
  onUndo,
  onFlipBoard,
  onResign,
  onToggleEvalBar,
  onToggleMute,
  onEditPosition,
}: ControlsProps) {
  return (
    <div className="controls" role="toolbar" aria-label="Game controls">
      <button
        type="button"
        className="ctrl-btn"
        aria-label="New Game"
        title="New Game"
        onClick={onNewGame}
      >
        <Icon name="plus" size={14} />
        <span>New Game</span>
      </button>

      <button
        type="button"
        className="ctrl-btn"
        aria-label="Undo"
        title="Undo"
        onClick={onUndo}
        disabled={!canUndo}
      >
        <Icon name="undo" size={14} />
        <span>Undo</span>
      </button>

      <button
        type="button"
        className="ctrl-btn"
        aria-label="Flip Board"
        title="Flip Board"
        onClick={onFlipBoard}
      >
        <Icon name="flip" size={14} />
        <span>Flip</span>
      </button>

      <button
        type="button"
        className="ctrl-btn ctrl-btn--danger"
        aria-label="Resign"
        title="Resign"
        onClick={onResign}
        disabled={!canResign}
      >
        <Icon name="flag" size={14} />
        <span>Resign</span>
      </button>

      <button
        type="button"
        className={`ctrl-btn ${showEvalBar ? 'ctrl-btn--active' : ''}`}
        aria-label={showEvalBar ? 'Hide evaluation bar' : 'Show evaluation bar'}
        aria-pressed={showEvalBar}
        onClick={onToggleEvalBar}
        title={showEvalBar ? 'Hide evaluation bar' : 'Show evaluation bar'}
      >
        <Icon name="barChart" size={14} />
        <span>Eval</span>
      </button>

      <button
        type="button"
        className={`ctrl-btn ${isMuted ? 'ctrl-btn--muted' : ''}`}
        aria-label={isMuted ? 'Unmute board sounds' : 'Mute board sounds'}
        aria-pressed={isMuted}
        onClick={onToggleMute}
        title={isMuted ? 'Unmute board sounds' : 'Mute board sounds'}
      >
        <Icon name={isMuted ? 'volumeOff' : 'volumeOn'} size={14} />
        <span>{isMuted ? 'Muted' : 'Sound'}</span>
      </button>

      {onEditPosition && (
        <button
          id="play-edit-position-btn"
          type="button"
          className="ctrl-btn"
          aria-label="Edit this position"
          title="Open Board Editor with this position"
          onClick={onEditPosition}
        >
          <Icon name="edit" size={14} />
          <span>Edit</span>
        </button>
      )}
    </div>
  );
}
