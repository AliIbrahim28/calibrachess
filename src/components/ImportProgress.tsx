import { sharedImportQueue, useImportQueue } from '../import/queue';
import { Icon } from './Icons';

interface ImportProgressProps {
  compact?: boolean;
}

export function ImportProgress({ compact = false }: ImportProgressProps) {
  const state = useImportQueue();

  if (state.status === 'idle' && !state.errorMessage) {
    return null;
  }

  const pct =
    state.totalMoves > 0
      ? Math.min(100, Math.round((state.doneMoves / state.totalMoves) * 100))
      : 0;

  return (
    <div
      id="import-progress-banner"
      className={`import-progress ${compact ? 'import-progress--compact' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="import-progress__row">
        <div className="import-progress__info">
          {state.status === 'analyzing' && (
            <span className="spinner" aria-hidden="true" />
          )}
          {state.status === 'waiting-for-game' && (
            <Icon name="pause" size={13} />
          )}
          <span className="import-progress__text">
            {state.status === 'waiting-for-game' ? (
              <>
                Waiting for your game to end ({state.queuedGames} imported{' '}
                {state.queuedGames === 1 ? 'game' : 'games'} queued)
              </>
            ) : state.status === 'analyzing' ? (
              <>
                Analyzing move {state.doneMoves} of {state.totalMoves}
                {state.currentGameTitle ? ` · ${state.currentGameTitle}` : ''}
                {state.totalGamesInBatch > 1
                  ? ` (Game ${Math.min(state.completedGamesInBatch + 1, state.totalGamesInBatch)} of ${state.totalGamesInBatch})`
                  : ''}
              </>
            ) : (
              state.errorMessage
            )}
          </span>
        </div>

        <button
          id="import-progress-cancel-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          onClick={() => sharedImportQueue.cancelAll()}
        >
          <Icon name="x" size={12} />
          <span>Cancel</span>
        </button>
      </div>

      {state.status === 'analyzing' && state.totalMoves > 0 && (
        <div className="review-progress-bar" aria-hidden="true">
          <div
            className="review-progress-bar__fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
