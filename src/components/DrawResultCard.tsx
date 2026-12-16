import { formatApproxRating } from '../engine/strength';
import { getDrawReasonMeta, type WatchDrawReason } from '../watch/drawRules';
import { Icon } from './Icons';

interface DrawResultCardProps {
  drawReason: WatchDrawReason;
  finalEvalFormatted: string;
  moveCount: number;
  whiteBotName: string;
  whiteRating: number;
  blackBotName: string;
  blackRating: number;
  onRematch: () => void;
  onSwapColors: () => void;
  onViewReport: () => void;
  onGoHome: () => void;
}

export function DrawResultCard({
  drawReason,
  finalEvalFormatted,
  moveCount,
  whiteBotName,
  whiteRating,
  blackBotName,
  blackRating,
  onRematch,
  onSwapColors,
  onViewReport,
  onGoHome,
}: DrawResultCardProps) {
  const meta = getDrawReasonMeta(drawReason);

  return (
    <section
      id="watch-draw-result-card"
      className="draw-result-card"
      role="status"
      aria-label={`Draw: ${meta.shortLabel}`}
    >
      <div className="draw-result-card__head">
        <div className="draw-result-card__title-group">
          <Icon name="scale" size={16} />
          <h3 className="draw-result-card__title">Draw</h3>
        </div>
        <span className="draw-result-card__reason-pill">{meta.shortLabel}</span>
      </div>

      <p className="draw-result-card__detail">{meta.detailText}</p>

      <div className="draw-result-card__meta">
        <div className="draw-result-card__stat">
          <span className="draw-result-card__label">Final eval</span>
          <span className="draw-result-card__val">{finalEvalFormatted}</span>
        </div>
        <div className="draw-result-card__stat">
          <span className="draw-result-card__label">Moves</span>
          <span className="draw-result-card__val">{moveCount}</span>
        </div>
      </div>

      <div className="draw-result-card__bots">
        <div className="draw-result-card__bot-row">
          <span className="player-strip__dot player-strip__dot--w" aria-hidden="true" />
          <span className="draw-result-card__bot-name">{whiteBotName}</span>
          <span className="draw-result-card__bot-rating">
            {formatApproxRating(whiteRating)} approx.
          </span>
        </div>
        <div className="draw-result-card__bot-row">
          <span className="player-strip__dot player-strip__dot--b" aria-hidden="true" />
          <span className="draw-result-card__bot-name">{blackBotName}</span>
          <span className="draw-result-card__bot-rating">
            {formatApproxRating(blackRating)} approx.
          </span>
        </div>
      </div>

      <div className="draw-result-card__actions">
        <button
          id="draw-card-rematch-btn"
          type="button"
          className="btn btn--sm btn--accent"
          onClick={onRematch}
        >
          <Icon name="replay" size={13} />
          <span>Rematch</span>
        </button>
        <button
          id="draw-card-swap-btn"
          type="button"
          className="btn btn--sm"
          onClick={onSwapColors}
        >
          <Icon name="flip" size={13} />
          <span>Swap colors</span>
        </button>
        <button
          id="draw-card-report-btn"
          type="button"
          className="btn btn--sm"
          onClick={onViewReport}
        >
          <Icon name="barChart" size={13} />
          <span>View report</span>
        </button>
        <button
          id="draw-card-home-btn"
          type="button"
          className="btn btn--sm btn--ghost"
          onClick={onGoHome}
        >
          <Icon name="home" size={13} />
          <span>Home</span>
        </button>
      </div>
    </section>
  );
}
