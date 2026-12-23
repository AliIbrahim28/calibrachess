import { Icon } from '../Icons';
import { Button } from '../ui/Button';
import { BoardActionDock } from './BoardActionDock';

/** Says that the board shows a line, not the game, and leads back to the game. */
export function PreviewBar({ onExit }: { onExit: () => void }) {
  return (
    <div className="preview-bar">
      <span className="preview-bar__label" role="status">
        <Icon name="lightbulb" size={14} />
        <span>Coach&rsquo;s idea, not the real game</span>
      </span>
      <Button size="sm" onClick={onExit}>
        Exit preview
      </Button>
    </div>
  );
}

/** The bar over the lower player strip, so it covers neither the board nor the coach. */
export function PreviewDock({ onExit }: { onExit: () => void }) {
  return (
    <BoardActionDock>
      <PreviewBar onExit={onExit} />
    </BoardActionDock>
  );
}
