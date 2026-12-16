import { Icon } from './Icons';

interface StartPlayingPanelProps {
  isPlayable: boolean;
  isLegal: boolean;
  playBlockedReason: string | null;
  isAnalyzeOpen: boolean;
  onPlayBothSides: () => void;
  onPlayAgainstBot: () => void;
  onWatchEnginesFromHere: () => void;
  onToggleAnalyze: () => void;
  onCopyFen: () => void;
  onSavePosition: () => void;
}

export function StartPlayingPanel({
  isPlayable,
  isLegal,
  playBlockedReason,
  isAnalyzeOpen,
  onPlayBothSides,
  onPlayAgainstBot,
  onWatchEnginesFromHere,
  onToggleAnalyze,
  onCopyFen,
  onSavePosition,
}: StartPlayingPanelProps) {
  return (
    <section
      id="editor-start-playing-panel"
      className="start-playing-panel"
      aria-label="Start playing from this setup"
    >
      <div className="start-playing-panel__head">
        <span className="start-playing-panel__title">Start playing</span>
        {!isPlayable && playBlockedReason && (
          <span
            id="editor-play-blocked-reason"
            className="start-playing-panel__reason"
            role="status"
          >
            {playBlockedReason}
          </span>
        )}
      </div>

      <div className="start-playing-panel__primary">
        <button
          id="editor-play-sandbox-btn"
          type="button"
          className="btn btn--accent btn--sm"
          disabled={!isPlayable}
          title={isPlayable ? 'Move both sides yourself' : (playBlockedReason ?? undefined)}
          onClick={onPlayBothSides}
        >
          <Icon name="play" size={13} />
          <span>Play both sides myself</span>
        </button>

        <button
          id="editor-play-bot-btn"
          type="button"
          className="btn btn--accent btn--sm"
          disabled={!isPlayable}
          title={isPlayable ? 'Play this position against Stockfish' : (playBlockedReason ?? undefined)}
          onClick={onPlayAgainstBot}
        >
          <Icon name="coach" size={13} />
          <span>Play against a bot</span>
        </button>

        <button
          id="editor-watch-engines-btn"
          type="button"
          className="btn btn--sm"
          disabled={!isPlayable}
          title={isPlayable ? 'Open Watch two engines with this FEN' : (playBlockedReason ?? undefined)}
          onClick={onWatchEnginesFromHere}
        >
          <Icon name="cpu" size={13} />
          <span>Watch two engines</span>
        </button>
      </div>

      <div className="start-playing-panel__secondary">
        <button
          id="editor-analyze-pos-btn"
          type="button"
          className={`btn btn--ghost btn--xs ${
            isAnalyzeOpen ? 'btn--active' : ''
          }`}
          disabled={!isLegal}
          onClick={onToggleAnalyze}
        >
          <Icon name="lightbulb" size={12} />
          <span>{isAnalyzeOpen ? 'Hide analysis' : 'Analyze this position'}</span>
        </button>

        <button
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onCopyFen}
        >
          <Icon name="link" size={12} />
          <span>Copy FEN</span>
        </button>

        <button
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={onSavePosition}
        >
          <Icon name="star" size={12} />
          <span>Save position</span>
        </button>
      </div>
    </section>
  );
}
