import { Icon } from './Icons';

interface RushTimerProps {
  remainingSec: number;
  isPaused: boolean;
  score: number;
  lastPenaltyNonce: number;
}

function formatCountdown(totalSec: number): string {
  const clamped = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function RushTimer({
  remainingSec,
  isPaused,
  score,
  lastPenaltyNonce,
}: RushTimerProps) {
  const isLow = remainingSec <= 20;

  return (
    <div
      id="puzzle-rush-timer"
      className={`rush-timer ${isLow ? 'rush-timer--low' : ''}`}
      role="timer"
      aria-live="off"
      aria-label={`Time remaining ${formatCountdown(remainingSec)}, score ${score}`}
    >
      <div className="rush-timer__clock">
        <Icon name="history" size={14} />
        <span className="rush-timer__digits">
          {formatCountdown(remainingSec)}
        </span>
        {isPaused && <span className="rush-timer__paused">Paused</span>}
        {lastPenaltyNonce > 0 && (
          <span
            key={lastPenaltyNonce}
            className="rush-timer__penalty"
            aria-live="polite"
          >
            -10s
          </span>
        )}
      </div>

      <div className="rush-timer__score">
        <span className="rush-timer__score-label">Solved</span>
        <span id="puzzle-rush-score" className="rush-timer__score-val">
          {score}
        </span>
      </div>
    </div>
  );
}
