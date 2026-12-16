import type { Color } from 'chess.js';
import {
  MOVE_CLASS_META,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import { formatEvalNumber } from '../coach/explain';
import type { LinePreviewState } from '../coach/useCoach';
import type { MoveRecord as GameMove } from '../game/types';
import type { BestMoveHereResult } from '../review/bestMoveHere';
import { isReviewMistakeClass } from '../review/walkthrough';
import type { ReviewBoardViewFilter } from '../review/walkthroughState';
import { Icon } from './Icons';
import { LinePreview } from './LinePreview';
import { MoveClassGlyph } from './MoveBadge';
import { SpeakButton } from './SpeakButton';

function SolidArrowRowIcon() {
  return (
    <svg
      width={16}
      height={11}
      viewBox="0 0 20 12"
      fill="none"
      aria-hidden="true"
      className="move-compare-row__icon"
    >
      <line
        x1="2"
        y1="6"
        x2="13"
        y2="6"
        stroke="var(--played-outline)"
        strokeWidth="4.2"
        strokeLinecap="round"
      />
      <line
        x1="2"
        y1="6"
        x2="13"
        y2="6"
        stroke="var(--played)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <polygon
        points="18.5,6 12,2.2 12,9.8"
        fill="var(--played)"
        stroke="var(--played-outline)"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DashedArrowRowIcon() {
  return (
    <svg
      width={16}
      height={11}
      viewBox="0 0 20 12"
      fill="none"
      aria-hidden="true"
      className="move-compare-row__icon"
    >
      <line
        x1="2"
        y1="6"
        x2="13"
        y2="6"
        stroke="var(--class-best)"
        strokeWidth="2.4"
        strokeDasharray="3.5 2"
      />
      <polygon points="18.5,6 12,2.2 12,9.8" fill="var(--class-best)" />
    </svg>
  );
}

interface MoveCardProps {
  move: GameMove | null;
  record: ClassifiedMoveRecord | null;
  playerColor: Color;
  isStudyBothSides: boolean;
  boardViewFilter: ReviewBoardViewFilter;
  isWalkthroughShowingBoth: boolean;
  onChangeBoardViewFilter: (next: ReviewBoardViewFilter) => void;
  isTurningPoint: boolean;
  mistakeIndex: number; // 1-based or 0 if not a mistake
  totalMistakes: number;
  movesAhead: number;
  displayLineSan: string[];
  lineSummary: string;
  isExtendingLine: boolean;
  preview: LinePreviewState | null;
  isTryBetterActive: boolean;
  isSolvedInReview: boolean;
  clockSecondsLeft?: number | null;
  // Best move here feature props
  canSuggestBestMoveHere: boolean;
  bestMoveHereLabel: string;
  canSuggestBestInstead: boolean;
  alwaysShowBestMove: boolean;
  isFindingBestMove: boolean;
  bestMoveResult: BestMoveHereResult | null;
  bestMoveError: string | null;
  isExtendingBestMoveLine: boolean;
  bestMovePreview: LinePreviewState | null;
  onRequestBestMoveHere: () => void;
  onRequestBestInstead: () => void;
  onClearBestMoveHere: () => void;
  onToggleAlwaysShowBestMove: () => void;
  onSpeakBestMove: () => void;
  onStartBestMovePreview: () => void;
  onPrevBestMovePreview: () => void;
  onNextBestMovePreview: () => void;
  onSelectBestMovePreviewStep: (step: number) => void;
  onExitBestMovePreview: () => void;
  onReadWholeBestMoveLine: () => void;
  // Existing move-record line preview & Try-better callbacks
  onStartPreview: () => void;
  onPrevPreview: () => void;
  onNextPreview: () => void;
  onSelectPreviewStep: (step: number) => void;
  onExitPreview: () => void;
  onReadWholeLine: () => void;
  onTryBetterMove: () => void;
  onEditPosition?: () => void;
}

export function MoveCard({
  move,
  record,
  playerColor,
  isStudyBothSides,
  boardViewFilter,
  isWalkthroughShowingBoth,
  onChangeBoardViewFilter,
  isTurningPoint,
  mistakeIndex,
  totalMistakes,
  movesAhead,
  displayLineSan,
  lineSummary,
  isExtendingLine,
  preview,
  isTryBetterActive,
  isSolvedInReview,
  clockSecondsLeft = null,
  canSuggestBestMoveHere,
  bestMoveHereLabel,
  canSuggestBestInstead,
  alwaysShowBestMove,
  isFindingBestMove,
  bestMoveResult,
  bestMoveError,
  isExtendingBestMoveLine,
  bestMovePreview,
  onRequestBestMoveHere,
  onRequestBestInstead,
  onClearBestMoveHere,
  onToggleAlwaysShowBestMove,
  onSpeakBestMove,
  onStartBestMovePreview,
  onPrevBestMovePreview,
  onNextBestMovePreview,
  onSelectBestMovePreviewStep,
  onExitBestMovePreview,
  onReadWholeBestMoveLine,
  onStartPreview,
  onPrevPreview,
  onNextPreview,
  onSelectPreviewStep,
  onExitPreview,
  onReadWholeLine,
  onTryBetterMove,
  onEditPosition,
}: MoveCardProps) {
  const isMistake = Boolean(record && isReviewMistakeClass(record));
  const isTimeTrouble =
    isMistake &&
    typeof clockSecondsLeft === 'number' &&
    clockSecondsLeft >= 0 &&
    clockSecondsLeft < 10;
  const formattedClock =
    typeof clockSecondsLeft === 'number' && clockSecondsLeft >= 0
      ? `${Math.floor(clockSecondsLeft / 60)}:${String(Math.floor(clockSecondsLeft % 60)).padStart(2, '0')}`
      : null;
  const meta = record ? MOVE_CLASS_META[record.class] : null;
  const moveLabel = move
    ? `${move.moveNumber}.${move.color === 'b' ? '..' : ''} ${move.san}`
    : 'Starting position';

  const isBestHereActive = bestMoveResult?.mode === 'current';
  const isBestInsteadActive = bestMoveResult?.mode === 'instead';

  // Row 1 label: "Your move" vs "Opponent's move" vs "White's move" / "Black's move"
  const playedRowLabel = !move
    ? 'Position'
    : isStudyBothSides
      ? move.color === 'w'
        ? "White's move"
        : "Black's move"
      : move.color === playerColor
        ? 'Your move'
        : "Opponent's move";

  const playedRowMeta =
    record && meta
      ? record.winPctLoss >= 1
        ? `(${meta.label}, ${Math.round(record.winPctLoss)}% lost)`
        : `(${meta.label})`
      : null;

  // Row 2: Coach suggests (prefer active BestMoveResult if loaded, else MoveRecord bestMove)
  const coachSuggestedSan = bestMoveResult
    ? bestMoveResult.advice.moveSan
    : record
      ? record.bestMoveSan
      : null;
  const coachSuggestedEval = bestMoveResult
    ? bestMoveResult.evalLabel
    : record
      ? formatEvalNumber(record.evalBeforeCp, record.mateBefore)
      : null;

  return (
    <div className="review-move-card-wrap">
      {/* Segmented control above Move card: Game | Coach's idea */}
      {!isTryBetterActive && (
        <div
          id="review-view-filter"
          className="review-view-filter"
          role="group"
          aria-label="Board overlay mode"
        >
          <span className="review-view-filter__label">Show on board</span>
          <div className="segmented">
            <button
              id="review-filter-game-btn"
              type="button"
              className={`segmented__btn ${
                !isWalkthroughShowingBoth && boardViewFilter === 'game'
                  ? 'segmented__btn--active'
                  : ''
              }`}
              aria-pressed={
                !isWalkthroughShowingBoth && boardViewFilter === 'game'
              }
              onClick={() => onChangeBoardViewFilter('game')}
            >
              Game
            </button>
            <button
              id="review-filter-coach-btn"
              type="button"
              className={`segmented__btn ${
                !isWalkthroughShowingBoth && boardViewFilter === 'coach'
                  ? 'segmented__btn--active'
                  : ''
              }`}
              aria-pressed={
                !isWalkthroughShowingBoth && boardViewFilter === 'coach'
              }
              onClick={() => onChangeBoardViewFilter('coach')}
            >
              Coach&rsquo;s idea
            </button>
          </div>
        </div>
      )}

      <section
        id="review-move-card"
        className="review-move-card"
        aria-label="Move details"
      >
        <div className="review-move-card__head">
          <div className="review-move-card__title-group">
            <span className="review-move-card__san">{moveLabel}</span>
            {record && meta ? (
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
            ) : (
              <span className="review-move-card__neutral-tag">
                {move ? 'Played' : 'Start'}
              </span>
            )}
          </div>

          <div className="review-move-card__badges">
            {isTurningPoint && (
              <span id="review-turning-point-badge" className="review-tp-tag">
                Turning point
              </span>
            )}
            {isTimeTrouble && (
              <span
                id="review-time-trouble-badge"
                className="review-time-trouble-tag"
                title="Played with under 10 seconds remaining on the clock"
              >
                Time trouble ({formattedClock})
              </span>
            )}
            {!isTimeTrouble && formattedClock && (
              <span className="review-clock-tag" title="Time remaining on clock">
                {formattedClock}
              </span>
            )}
            {mistakeIndex > 0 && totalMistakes > 0 && (
              <span className="review-mistake-tag">
                Mistake {mistakeIndex} of {totalMistakes}
              </span>
            )}
            {isSolvedInReview && (
              <span className="practice-solved-tag">Solved</span>
            )}
          </div>
        </div>

        {/* Two labeled comparison rows: Played in the game vs Coach suggests */}
        <div
          className="move-compare-rows"
          aria-label="Played move versus coach suggestion"
        >
          <div
            id="review-played-move-row"
            className="move-compare-row move-compare-row--played"
            aria-label={
              move
                ? `Played in the game: ${playedRowLabel} ${move.san}`
                : 'Played in the game: Starting position'
            }
          >
            <SolidArrowRowIcon />
            <span className="move-compare-row__label">{playedRowLabel}:</span>
            <span className="move-compare-row__san">
              {move ? move.san : 'Start'}
            </span>
            {playedRowMeta && (
              <span className="move-compare-row__meta">{playedRowMeta}</span>
            )}
          </div>

          <div
            id="review-coach-suggests-row"
            className="move-compare-row move-compare-row--coach"
            aria-label={
              coachSuggestedSan
                ? `Coach suggestion: ${coachSuggestedSan}`
                : 'Coach suggestion: none loaded'
            }
          >
            <DashedArrowRowIcon />
            <span className="move-compare-row__label">Coach suggests:</span>
            <span className="move-compare-row__san">
              {coachSuggestedSan ?? '—'}
            </span>
            {coachSuggestedEval && (
              <span className="move-compare-row__meta">
                ({coachSuggestedEval})
              </span>
            )}
          </div>
        </div>

        <div className="review-move-card__metrics">
          <div className="watch-metric">
            <span className="watch-metric__label">Eval</span>
            <span className="watch-metric__value">
              {record
                ? `${formatEvalNumber(record.evalBeforeCp, record.mateBefore)} → ${formatEvalNumber(record.evalAfterCp, record.mateAfter)}`
                : '—'}
            </span>
          </div>

          <div className="watch-metric">
            <span className="watch-metric__label">Win% lost</span>
            <span className="watch-metric__value">
              {record ? `${Math.round(Math.max(0, record.winPctLoss))}%` : '—'}
            </span>
          </div>

          <div className="watch-metric">
            <span className="watch-metric__label">Best move</span>
            <span className="watch-metric__value">
              {record ? record.bestMoveSan : '—'}
            </span>
          </div>
        </div>

        {/* Best move here toolbar & Always-show switch */}
        {!isTryBetterActive && (
          <div className="review-best-toolbar">
            <div className="review-best-toolbar__actions">
              {canSuggestBestMoveHere ? (
                <button
                  id="review-best-move-here-btn"
                  type="button"
                  className={`btn btn--xs ${
                    isBestHereActive ? 'btn--accent' : ''
                  }`}
                  onClick={onRequestBestMoveHere}
                  title={`${bestMoveHereLabel} (B)`}
                >
                  <Icon name="lightbulb" size={12} />
                  <span>Best move here</span>
                </button>
              ) : (
                <span
                  id="review-no-move-to-suggest"
                  className="review-best-toolbar__none"
                >
                  No move to suggest
                </span>
              )}

              {canSuggestBestInstead && move && (
                <button
                  id="review-best-instead-btn"
                  type="button"
                  className={`btn btn--xs ${
                    isBestInsteadActive ? 'btn--accent' : ''
                  }`}
                  onClick={onRequestBestInstead}
                  title={`Show the best move instead of ${move.san}`}
                >
                  <Icon name="compass" size={12} />
                  <span>Best instead of {move.san}</span>
                </button>
              )}

              {isMistake && (
                <button
                  id="review-try-better-btn"
                  type="button"
                  className="btn btn--accent btn--sm"
                  onClick={onTryBetterMove}
                >
                  <Icon name="target" size={13} />
                  <span>Try a better move</span>
                </button>
              )}

              {onEditPosition && (
                <button
                  id="review-edit-position-btn"
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={onEditPosition}
                  title="Open this board position in the Board Editor"
                >
                  <Icon name="edit" size={12} />
                  <span>Edit this position</span>
                </button>
              )}
            </div>

            <div className="review-best-always-row">
              <label
                htmlFor="review-always-best-switch"
                className="review-best-always-row__label"
              >
                Always show the best move
              </label>
              <button
                id="review-always-best-switch"
                type="button"
                role="switch"
                aria-checked={alwaysShowBestMove}
                className={`toggle-switch toggle-switch--sm ${
                  alwaysShowBestMove ? 'toggle-switch--on' : ''
                }`}
                onClick={onToggleAlwaysShowBestMove}
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Best Move Here Result Box */}
        {!isTryBetterActive &&
          (isFindingBestMove || bestMoveResult || bestMoveError) && (
            <div
              id="review-best-move-panel"
              className="review-best-panel"
              aria-live="polite"
            >
              {isFindingBestMove && !bestMoveResult && (
                <div className="review-best-panel__loading" role="status">
                  <span className="spinner" aria-hidden="true" />
                  <span>Finding the best move…</span>
                </div>
              )}

              {bestMoveError && !isFindingBestMove && !bestMoveResult && (
                <p className="review-best-panel__error">{bestMoveError}</p>
              )}

              {bestMoveResult && (
                <>
                  <div className="review-best-panel__head">
                    <div className="review-best-panel__title-row">
                      <span
                        id="review-best-move-side-label"
                        className="review-best-panel__side"
                      >
                        {bestMoveResult.sideLabel}
                      </span>
                      <span
                        id="review-best-move-san"
                        className="best-move__san"
                      >
                        {bestMoveResult.advice.moveSan}
                      </span>
                      <span
                        id="review-best-move-eval"
                        className="best-move__eval"
                      >
                        {bestMoveResult.evalLabel}
                      </span>
                    </div>

                    <div className="review-best-panel__actions">
                      <SpeakButton
                        id="review-best-move-speak-btn"
                        label="Read best move explanation aloud"
                        onClick={onSpeakBestMove}
                      />
                      {!alwaysShowBestMove && (
                        <button
                          id="review-best-move-close-btn"
                          type="button"
                          className="icon-close-btn"
                          aria-label="Hide best move"
                          title="Hide best move arrow"
                          onClick={onClearBestMoveHere}
                        >
                          <Icon name="x" size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {bestMoveResult.mode === 'instead' &&
                    bestMoveResult.replacedMoveSan && (
                      <p className="review-best-panel__context">
                        Showing the position before{' '}
                        {bestMoveResult.replacedMoveSan}.
                      </p>
                    )}

                  <p
                    id="review-best-move-reason"
                    className="best-move__explanation"
                  >
                    {bestMoveResult.advice.explanation}
                  </p>

                  {bestMoveResult.advice.alternatives.length > 0 && (
                    <div
                      id="review-best-move-alternatives"
                      className="best-move__alternatives"
                    >
                      <span className="best-move__alt-label">
                        Other options:
                      </span>
                      {bestMoveResult.advice.alternatives.map((alt) => (
                        <span key={alt.moveUci} className="best-move__alt-chip">
                          {alt.moveSan}{' '}
                          <em>({formatEvalNumber(alt.evalCp, alt.mate)})</em>
                        </span>
                      ))}
                    </div>
                  )}

                  {bestMoveResult.lineSan.length > 0 && (
                    <LinePreview
                      baseFen={bestMoveResult.targetFen}
                      lineSan={bestMoveResult.lineSan}
                      lineSummary={bestMoveResult.lineSummary}
                      movesAhead={movesAhead}
                      isExtending={isExtendingBestMoveLine}
                      coachIdeaStyle
                      preview={bestMovePreview}
                      onStartPreview={onStartBestMovePreview}
                      onPrevStep={onPrevBestMovePreview}
                      onNextStep={onNextBestMovePreview}
                      onSelectStep={onSelectBestMovePreviewStep}
                      onExitPreview={onExitBestMovePreview}
                      onReadWholeLine={onReadWholeBestMoveLine}
                    />
                  )}
                </>
              )}
            </div>
          )}

        {/* Move record's default Coach's line preview */}
        {!bestMoveResult && record && displayLineSan.length > 0 && (
          <LinePreview
            baseFen={record.fenBefore}
            lineSan={displayLineSan}
            lineSummary={lineSummary}
            movesAhead={movesAhead}
            isExtending={isExtendingLine}
            coachIdeaStyle
            preview={preview}
            onStartPreview={onStartPreview}
            onPrevStep={onPrevPreview}
            onNextStep={onNextPreview}
            onSelectStep={onSelectPreviewStep}
            onExitPreview={onExitPreview}
            onReadWholeLine={onReadWholeLine}
          />
        )}
      </section>
    </div>
  );
}
