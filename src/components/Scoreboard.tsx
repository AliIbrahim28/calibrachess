import { useMemo } from 'react';
import { isStandout, type MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { computeAverageAccuracy, formatEvalNumber } from '../coach/explain';
import type { EngineEvaluation } from '../engine/types';
import type { GoingNowhereStatus } from '../watch/drawRules';

interface ScoreboardProps {
  whiteBotName: string;
  blackBotName: string;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  evaluationWhite: EngineEvaluation;
  goingNowhereStatus: GoingNowhereStatus;
}

interface SideBarStats {
  accuracy: number | null;
  best: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
  total: number;
}

function summarizeSide(records: ClassifiedMoveRecord[]): SideBarStats {
  let best = 0;
  let good = 0;
  let inaccuracy = 0;
  let mistake = 0;
  let blunder = 0;
  for (const rec of records) {
    if (isStandout(rec.class) || rec.class === 'best') best += 1;
    else if (rec.class === 'excellent' || rec.class === 'good') good += 1;
    else if (rec.class === 'inaccuracy') inaccuracy += 1;
    else if (rec.class === 'mistake') mistake += 1;
    else if (rec.class === 'blunder') blunder += 1;
  }
  return {
    accuracy: computeAverageAccuracy(records),
    best,
    good,
    inaccuracy,
    mistake,
    blunder,
    total: records.length,
  };
}

function describeWhoIsBetter(
  evalWhite: EngineEvaluation,
  whiteBotName: string,
  blackBotName: string,
): string {
  const formatted = formatEvalNumber(evalWhite.cp ?? 0, evalWhite.mate);
  if (evalWhite.mate !== null) {
    if (evalWhite.mate > 0) {
      return `White (${whiteBotName}) has forced mate in ${evalWhite.mate} (${formatted}).`;
    }
    if (evalWhite.mate < 0) {
      return `Black (${blackBotName}) has forced mate in ${Math.abs(evalWhite.mate)} (${formatted}).`;
    }
  }
  const cp = evalWhite.cp ?? 0;
  if (cp >= 300) return `White (${whiteBotName}) is winning (${formatted}).`;
  if (cp >= 120) return `White (${whiteBotName}) is clearly better (${formatted}).`;
  if (cp >= 40) return `White (${whiteBotName}) is slightly better (${formatted}).`;
  if (cp <= -300) return `Black (${blackBotName}) is winning (${formatted}).`;
  if (cp <= -120) return `Black (${blackBotName}) is clearly better (${formatted}).`;
  if (cp <= -40) return `Black (${blackBotName}) is slightly better (${formatted}).`;
  return `The position is balanced (${formatted}).`;
}

function SideScoreRow({
  side,
  botName,
  stats,
}: {
  side: 'w' | 'b';
  botName: string;
  stats: SideBarStats;
}) {
  const denom = Math.max(1, stats.total);
  const segments = [
    { key: 'best', count: stats.best, color: 'var(--class-best)', label: 'Best+' },
    { key: 'good', count: stats.good, color: 'var(--class-good)', label: 'Good' },
    {
      key: 'inaccuracy',
      count: stats.inaccuracy,
      color: 'var(--class-inaccuracy)',
      label: 'Inacc.',
    },
    {
      key: 'mistake',
      count: stats.mistake,
      color: 'var(--class-mistake)',
      label: 'Mist.',
    },
    {
      key: 'blunder',
      count: stats.blunder,
      color: 'var(--class-blunder)',
      label: 'Blund.',
    },
  ];

  return (
    <div className="scoreboard-side">
      <div className="scoreboard-side__head">
        <span className="scoreboard-side__id">
          <span
            className={`player-strip__dot player-strip__dot--${side}`}
            aria-hidden="true"
          />
          <span className="scoreboard-side__name">{botName}</span>
        </span>
        <span className="scoreboard-side__acc">
          {stats.accuracy !== null ? `${Math.round(stats.accuracy)}%` : '–'}
        </span>
      </div>

      <div className="scoreboard-bar" aria-hidden="true">
        {stats.total > 0 ? (
          segments.map((seg) =>
            seg.count > 0 ? (
              <span
                key={seg.key}
                className="scoreboard-bar__seg"
                style={{
                  width: `${(seg.count / denom) * 100}%`,
                  backgroundColor: seg.color,
                }}
                title={`${seg.label}: ${seg.count}`}
              />
            ) : null,
          )
        ) : (
          <span className="scoreboard-bar__empty" />
        )}
      </div>

      <div className="scoreboard-counts">
        <span title="Best & Great" style={{ color: 'var(--class-best)' }}>
          B {stats.best}
        </span>
        <span title="Good" style={{ color: 'var(--class-good)' }}>
          G {stats.good}
        </span>
        <span title="Inaccuracies" style={{ color: 'var(--class-inaccuracy)' }}>
          I {stats.inaccuracy}
        </span>
        <span title="Mistakes" style={{ color: 'var(--class-mistake)' }}>
          M {stats.mistake}
        </span>
        <span title="Blunders" style={{ color: 'var(--class-blunder)' }}>
          BL {stats.blunder}
        </span>
      </div>
    </div>
  );
}

export function Scoreboard({
  whiteBotName,
  blackBotName,
  recordsByPly,
  evaluationWhite,
  goingNowhereStatus,
}: ScoreboardProps) {
  const { whiteStats, blackStats } = useMemo(() => {
    const all = Object.values(recordsByPly);
    return {
      whiteStats: summarizeSide(all.filter((r) => r.color === 'w')),
      blackStats: summarizeSide(all.filter((r) => r.color === 'b')),
    };
  }, [recordsByPly]);

  const evalSentence = describeWhoIsBetter(
    evaluationWhite,
    whiteBotName,
    blackBotName,
  );

  return (
    <section className="scoreboard-card" aria-label="Match scoreboard">
      <div className="scoreboard-card__head">
        <h3 className="watch-card-title">Scoreboard</h3>
      </div>

      <div className="scoreboard-sides">
        <SideScoreRow side="w" botName={whiteBotName} stats={whiteStats} />
        <SideScoreRow side="b" botName={blackBotName} stats={blackStats} />
      </div>

      <p className="scoreboard-eval-line">{evalSentence}</p>

      {goingNowhereStatus.isBuilding && (
        <div
          id="watch-draw-progress"
          className="scoreboard-draw-progress"
          role="status"
        >
          <span>
            Level position for{' '}
            <strong>
              {goingNowhereStatus.levelFullMoves} of{' '}
              {goingNowhereStatus.targetFullMoves}
            </strong>{' '}
            moves
          </span>
        </div>
      )}
    </section>
  );
}
