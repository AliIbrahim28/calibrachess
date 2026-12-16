import type { Color } from 'chess.js';
import type { EvalBarStyle } from '../coach/types';
import type { EngineEvaluation } from '../engine/types';
import type { BoardOrientation } from '../game/types';

interface EvalBarProps {
  evaluation: EngineEvaluation;
  checkmateWinner: Color | null;
  boardOrientation: BoardOrientation;
  playerColor: Color;
  evalBarStyle: EvalBarStyle;
  heightPx?: number;
}

function cpToPercent(cp: number): number {
  const raw = 100 / (1 + Math.exp(-0.00368208 * cp));
  return Math.max(2, Math.min(98, raw));
}

function formatScore(cp: number, mate: number | null): string {
  if (mate !== null) {
    const absMate = Math.abs(mate);
    return mate > 0 ? `M${absMate}` : `-M${absMate}`;
  }

  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) {
    return '0.0';
  }
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

export function EvalBar({
  evaluation,
  checkmateWinner,
  boardOrientation,
  playerColor,
  evalBarStyle,
  heightPx,
}: EvalBarProps) {
  const sizeStyle =
    heightPx && heightPx > 0 ? { height: `${heightPx}px` } : undefined;

  if (evalBarStyle === 'green-red') {
    const sign = playerColor === 'w' ? 1 : -1;
    const myMate =
      evaluation.mate !== null ? evaluation.mate * sign : null;
    const myCp = (evaluation.cp ?? 0) * sign;

    let myPercent: number;
    let label: string;

    if (checkmateWinner === playerColor) {
      myPercent = 100;
      label = playerColor === 'w' ? '1-0' : '0-1';
    } else if (checkmateWinner !== null) {
      myPercent = 0;
      label = checkmateWinner === 'w' ? '1-0' : '0-1';
    } else if (myMate !== null) {
      if (myMate > 0) {
        myPercent = 100;
        label = `M${myMate}`;
      } else if (myMate < 0) {
        myPercent = 0;
        label = `-M${Math.abs(myMate)}`;
      } else {
        myPercent = 50;
        label = '0.0';
      }
    } else {
      myPercent = cpToPercent(myCp);
      label = formatScore(myCp, null);
    }

    const playerAhead = myPercent >= 50;

    return (
      <div
        className="eval-bar eval-bar--green-red"
        data-eval-style="green-red"
        role="meter"
        aria-label="Position evaluation from your perspective"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(myPercent)}
        aria-valuetext={label}
        title={`Your evaluation: ${label}`}
        style={sizeStyle}
      >
        <div
          className="eval-bar__green-fill"
          style={{ height: `${myPercent}%` }}
        />
        <span className="eval-bar__center-line" aria-hidden="true" />
        <span
          className={`eval-bar__label ${
            playerAhead
              ? 'eval-bar__label--bottom eval-bar__label--on-green'
              : 'eval-bar__label--top eval-bar__label--on-red'
          }`}
        >
          {label}
        </span>
      </div>
    );
  }

  let whitePercent: number;
  let label: string;

  if (checkmateWinner === 'w') {
    whitePercent = 100;
    label = '1-0';
  } else if (checkmateWinner === 'b') {
    whitePercent = 0;
    label = '0-1';
  } else if (evaluation.mate !== null) {
    if (evaluation.mate > 0) {
      whitePercent = 100;
      label = `M${evaluation.mate}`;
    } else if (evaluation.mate < 0) {
      whitePercent = 0;
      label = `-M${Math.abs(evaluation.mate)}`;
    } else {
      whitePercent = 50;
      label = '0.0';
    }
  } else {
    whitePercent = cpToPercent(evaluation.cp ?? 0);
    label = formatScore(evaluation.cp ?? 0, null);
  }

  const isFlipped = boardOrientation === 'black';
  const whiteAdvantage = whitePercent >= 50;
  const labelAtBottom = isFlipped ? !whiteAdvantage : whiteAdvantage;
  const labelTone = whiteAdvantage
    ? 'eval-bar__label--on-white'
    : 'eval-bar__label--on-black';

  return (
    <div
      className={`eval-bar ${isFlipped ? 'eval-bar--flipped' : ''}`}
      data-eval-style="white-black"
      role="meter"
      aria-label="Position evaluation"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whitePercent)}
      aria-valuetext={label}
      title={`Evaluation: ${label}`}
      style={sizeStyle}
    >
      <div
        className="eval-bar__white-fill"
        style={{ height: `${whitePercent}%` }}
      />
      <span className="eval-bar__center-line" aria-hidden="true" />
      <span
        className={`eval-bar__label ${labelTone} ${
          labelAtBottom ? 'eval-bar__label--bottom' : 'eval-bar__label--top'
        }`}
      >
        {label}
      </span>
    </div>
  );
}
