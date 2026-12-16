import { formatApproxRating } from '../engine/strength';
import type { BotSideReport } from '../watch/report';

interface BotComparisonProps {
  white: BotSideReport;
  black: BotSideReport;
  onJumpToPly?: (ply: number) => void;
}

function fmtAcc(val: number | null): string {
  return val !== null ? `${Math.round(val)}%` : '—';
}

function SideComparisonCard({
  side,
  onJumpToPly,
}: {
  side: BotSideReport;
  onJumpToPly?: (ply: number) => void;
}) {
  const sideLabel = side.color === 'w' ? 'White' : 'Black';

  return (
    <section
      className="bot-compare-card"
      aria-label={`${sideLabel} bot report`}
    >
      <div className="bot-compare-card__head">
        <div className="bot-compare-card__id">
          <span
            className={`player-strip__dot player-strip__dot--${side.color}`}
            aria-hidden="true"
          />
          <div>
            <div className="bot-compare-card__name">{side.botName}</div>
            <div className="bot-compare-card__sub">
              {sideLabel} · {formatApproxRating(side.approxRating)} approx.
            </div>
          </div>
        </div>
        <div className="bot-compare-card__acc">{fmtAcc(side.accuracy)}</div>
      </div>

      <div className="bot-compare-counts">
        <span style={{ color: 'var(--class-great)' }}>
          Great <strong>{side.counts.great}</strong>
        </span>
        <span style={{ color: 'var(--class-best)' }}>
          Best <strong>{side.counts.best}</strong>
        </span>
        <span style={{ color: 'var(--class-good)' }}>
          Good <strong>{side.counts.good}</strong>
        </span>
        <span style={{ color: 'var(--class-inaccuracy)' }}>
          Inacc <strong>{side.counts.inaccuracy}</strong>
        </span>
        <span style={{ color: 'var(--class-mistake)' }}>
          Mist <strong>{side.counts.mistake}</strong>
        </span>
        <span style={{ color: 'var(--class-blunder)' }}>
          Blund <strong>{side.counts.blunder}</strong>
        </span>
      </div>

      <dl className="bot-compare-stats">
        <div className="bot-compare-stats__row">
          <dt>Avg CP loss</dt>
          <dd>{side.avgCpLoss !== null ? `${side.avgCpLoss} cp` : '—'}</dd>
        </div>

        <div className="bot-compare-stats__row">
          <dt>Biggest mistake</dt>
          <dd>
            {side.biggestMistake ? (
              <button
                type="button"
                className="inline-link-btn"
                onClick={() => onJumpToPly?.(side.biggestMistake!.ply)}
              >
                {side.biggestMistake.moveNumber}.
                {side.color === 'b' ? '..' : ''} {side.biggestMistake.san} (−
                {Math.round(side.biggestMistake.winPctLoss)}%)
              </button>
            ) : (
              'None'
            )}
          </dd>
        </div>

        <div className="bot-compare-stats__row">
          <dt>Best find</dt>
          <dd>
            {side.bestFind ? (
              <button
                type="button"
                className="inline-link-btn"
                onClick={() => onJumpToPly?.(side.bestFind!.ply)}
              >
                {side.bestFind.moveNumber}.{side.color === 'b' ? '..' : ''}{' '}
                {side.bestFind.san}
              </button>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>

      <div className="bot-compare-phases" aria-label="Accuracy by phase">
        <div className="bot-compare-phase">
          <span>Opening</span>
          <strong>{fmtAcc(side.phaseAccuracy.opening)}</strong>
        </div>
        <div className="bot-compare-phase">
          <span>Middle</span>
          <strong>{fmtAcc(side.phaseAccuracy.middlegame)}</strong>
        </div>
        <div className="bot-compare-phase">
          <span>Endgame</span>
          <strong>{fmtAcc(side.phaseAccuracy.endgame)}</strong>
        </div>
      </div>
    </section>
  );
}

export function BotComparison({
  white,
  black,
  onJumpToPly,
}: BotComparisonProps) {
  return (
    <div className="bot-compare-grid">
      <SideComparisonCard side={white} onJumpToPly={onJumpToPly} />
      <SideComparisonCard side={black} onJumpToPly={onJumpToPly} />
    </div>
  );
}
