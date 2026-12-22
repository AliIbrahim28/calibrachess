import { dismissSaveFailure, useSaveFailure } from '../../history/saveFailure';
import { Icon } from '../Icons';

/** Floats over the page, so it can turn up mid-game without moving the board. */
export function SaveFailureNotice() {
  const message = useSaveFailure();
  if (!message) return null;
  return (
    <div className="save-failure" role="alert">
      <Icon name="alert" size={16} />
      <span>{message}</span>
      <button
        type="button"
        className="icon-close-btn"
        aria-label="Dismiss"
        onClick={dismissSaveFailure}
      >
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}
