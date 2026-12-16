import { useState } from 'react';
import { MOVE_CLASS_META, type MoveRecord } from '../analysis/types';
import type { MoveRecord as GameMove } from '../game/types';
import { Icon } from './Icons';
import { MoveClassGlyph } from './MoveBadge';

interface LastMoveCardProps {
  move: GameMove | null;
  record: MoveRecord | null;
  isAnalyzing: boolean;
  isUnclassified: boolean;
  showDebug: boolean;
}

function formatEvalPawns(cp: number, mate: number | null): string {
  if (mate !== null) {
    if (mate === 0) return 'Mate';
    const abs = Math.abs(mate);
    return mate > 0 ? `+M${abs}` : `-M${abs}`;
  }
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) {
    return '0.0';
  }
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

function formatRawLineScore(cp: number | null, mate: number | null): string {
  if (mate !== null) {
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  if (cp === null) return '0 cp';
  return `${cp >= 0 ? '+' : ''}${cp} cp`;
}

export function LastMoveCard({
  move,
  record,
  isAnalyzing,
  isUnclassified,
  showDebug,
}: LastMoveCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (!move) {
    return (
      <section className="analysis-strip" aria-label="Last move analysis">
        <span className="analysis-strip__muted">
          Last move analysis appears here after your move.
        </span>
      </section>
    );
  }

  const moveLabel = `${move.moveNumber}.${move.color === 'b' ? '..' : ''} ${move.san}`;

  if (isAnalyzing && !record) {
    return (
      <section className="analysis-strip" aria-label="Last move analysis">
        <span className="analysis-strip__san">{moveLabel}</span>
        <span className="analysis-strip__analyzing">
          <span className="spinner" aria-hidden="true" />
          Analyzing…
        </span>
      </section>
    );
  }

  if (!record) {
    return (
      <section className="analysis-strip" aria-label="Last move analysis">
        <span className="analysis-strip__san">{moveLabel}</span>
        <span className="analysis-strip__muted">
          {isUnclassified ? 'Unclassified' : 'Waiting for analysis…'}
        </span>
      </section>
    );
  }

  const meta = MOVE_CLASS_META[record.class];
  const evalBeforeStr = formatEvalPawns(record.evalBeforeCp, record.mateBefore);
  const evalAfterStr = formatEvalPawns(record.evalAfterCp, record.mateAfter);

  const flagTags: string[] = [];
  if (record.flags.missedMate) flagTags.push('Missed mate');
  if (record.flags.allowedMate) flagTags.push('Allowed mate');
  if (record.flags.hungPiece) flagTags.push('Hung piece');
  if (record.flags.missedOpportunity) flagTags.push('Missed opportunity');

  return (
    <section
      className="analysis-strip-wrap"
      aria-label="Last move analysis"
      data-move-class={record.class}
    >
      <button
        type="button"
        className="analysis-strip analysis-strip--interactive"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span
          className="analysis-chip"
          style={{
            color: `var(--class-${record.class})`,
            borderColor: `var(--class-${record.class})`,
            backgroundColor: `var(--class-${record.class}-tint)`,
          }}
        >
          <MoveClassGlyph moveClass={record.class} size={11} />
          <span>{meta.label}</span>
        </span>

        <span className="analysis-strip__san">{moveLabel}</span>

        <span className="analysis-strip__eval">
          {evalBeforeStr} → {evalAfterStr}
        </span>

        <span className="analysis-strip__best">
          Best <strong>{record.bestMoveSan}</strong>
        </span>

        <span className="analysis-strip__chevron">
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} />
        </span>
      </button>

      {expanded && (
        <div className="analysis-strip__details">
          <div className="analysis-strip__meta-row">
            <span>
              Win% lost: <strong>{record.winPctLoss.toFixed(1)}%</strong>
            </span>
            {record.bestLineSan.length > 0 && (
              <span className="analysis-strip__line">
                Line: <code>{record.bestLineSan.join(' ')}</code>
              </span>
            )}
          </div>

          {flagTags.length > 0 && (
            <div className="analysis-strip__flags">
              {flagTags.map((tag) => (
                <span key={tag} className="analysis-flag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {showDebug && (
            <div className="analysis-debug" aria-label="Debug analysis metrics">
              <div className="analysis-debug__grid">
                <span>evalBefore: {record.evalBeforeCp} cp</span>
                <span>evalAfter: {record.evalAfterCp} cp</span>
                <span>win% before: {record.winPctBefore.toFixed(2)}%</span>
                <span>win% after: {record.winPctAfter.toFixed(2)}%</span>
                <span>cpLoss: {record.cpLoss} cp</span>
                <span>win% loss: {record.winPctLoss.toFixed(2)}%</span>
              </div>

              {record.topLines.length > 0 && (
                <div className="analysis-debug__lines">
                  <div className="analysis-debug__heading">Top 3 lines (UCI)</div>
                  <ol className="analysis-debug__list">
                    {record.topLines.map((line, index) => (
                      <li key={`${line.move}-${index}`}>
                        <strong>{line.move}</strong> (
                        {formatRawLineScore(line.cp, line.mate)}):{' '}
                        {line.pv.slice(0, 6).join(' ')}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
