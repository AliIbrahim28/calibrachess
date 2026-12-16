import {
  MOVE_CLASS_META,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import { formatEvalNumber } from '../coach/explain';
import type { EngineEvaluation } from '../engine/types';
import type { MoveRecord as GameMove } from '../game/types';
import { useVoiceChannels } from '../voice/voiceStore';
import type {
  CommentaryMode,
  WatchCommentaryItem,
  WatchCommentarySettings,
} from '../watch/commentary';
import type { GoingNowhereStatus, WatchDrawReason } from '../watch/drawRules';
import type { SayNamesMode } from '../watch/names';
import type { WatchMatchReport } from '../watch/report';
import { DrawResultCard } from './DrawResultCard';
import { Icon } from './Icons';
import { MatchReport } from './MatchReport';
import { MoveClassGlyph } from './MoveBadge';
import { Scoreboard } from './Scoreboard';

interface WatchCoachTabProps {
  whiteBotName: string;
  whiteRating: number;
  blackBotName: string;
  blackRating: number;
  openingName: string;
  matchState: 'idle' | 'running' | 'paused' | 'finished';
  statusMessage: string;
  drawReason: WatchDrawReason | null;
  showReportView: boolean;
  onToggleReportView: (show: boolean) => void;
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  evaluationWhite: EngineEvaluation;
  liveEvaluationWhite: EngineEvaluation;
  goingNowhereStatus: GoingNowhereStatus;
  commentarySettings: WatchCommentarySettings;
  onUpdateCommentarySettings: (patch: Partial<WatchCommentarySettings>) => void;
  latestCommentary: WatchCommentaryItem | null;
  onReplayCommentary: () => void;
  activeMove: GameMove | null;
  activeRecord: ClassifiedMoveRecord | null;
  isActiveAnalyzing: boolean;
  isLive: boolean;
  displayedFen: string;
  report: WatchMatchReport | null;
  isFinishingAnalysis: boolean;
  analyzedCount: number;
  totalPlies: number;
  annotatedPgn: string;
  activeTourIndex: number | null;
  isTourActive: boolean;
  onJumpToPly: (ply: number) => void;
  onWhyThisMove: (ply: number) => void;
  onStartTour: () => void;
  onStopTour: () => void;
  onTourPrev: () => void;
  onTourNext: () => void;
  onEndAndReview: () => void;
  onRematch: () => void;
  onSwapColors: () => void;
  onNewSetup: () => void;
  onGoHome: () => void;
  onPlayFromHere: (fen: string) => void;
  onReviewGame?: () => void;
}

const COMMENTARY_MODES: { value: CommentaryMode; label: string }[] = [
  { value: 'every-move', label: 'Every move' },
  { value: 'key-moments', label: 'Key moments' },
  { value: 'silent', label: 'Silent' },
];

const SAY_NAMES_OPTIONS: { value: SayNamesMode; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'color', label: 'Color only' },
  { value: 'never', label: 'Never' },
];

export function WatchCoachTab({
  whiteBotName,
  whiteRating,
  blackBotName,
  blackRating,
  openingName,
  matchState,
  statusMessage,
  drawReason,
  showReportView,
  onToggleReportView,
  recordsByPly,
  evaluationWhite,
  liveEvaluationWhite,
  goingNowhereStatus,
  commentarySettings,
  onUpdateCommentarySettings,
  latestCommentary,
  onReplayCommentary,
  activeMove,
  activeRecord,
  isActiveAnalyzing,
  isLive,
  displayedFen,
  report,
  isFinishingAnalysis,
  analyzedCount,
  totalPlies,
  annotatedPgn,
  activeTourIndex,
  isTourActive,
  onJumpToPly,
  onWhyThisMove,
  onStartTour,
  onStopTour,
  onTourPrev,
  onTourNext,
  onEndAndReview,
  onRematch,
  onSwapColors,
  onNewSetup,
  onGoHome,
  onPlayFromHere,
  onReviewGame,
}: WatchCoachTabProps) {
  const { watchVoiceEnabled, setWatchVoiceEnabled } = useVoiceChannels();

  // When finished and user is viewing the full Match Report
  if (matchState === 'finished' && report && showReportView) {
    return (
      <div className="watch-coach-panel">
        {(drawReason || !watchVoiceEnabled) && (
          <div className="watch-view-switch">
            {drawReason && (
              <button
                type="button"
                className="btn btn--xs btn--ghost"
                onClick={() => onToggleReportView(false)}
              >
                <Icon name="chevronLeft" size={12} />
                <span>Back to Draw card</span>
              </button>
            )}
            {!watchVoiceEnabled && (
              <span
                id="watch-voice-off-indicator"
                className="coach-stat-chip voice-off-chip"
                role="status"
                title="Commentary voice (Watch) is muted — press M or click Voice to unmute"
              >
                <Icon name="micOff" size={12} />
                <span>Voice off</span>
              </span>
            )}
          </div>
        )}
        <MatchReport
          report={report}
          isFinishingAnalysis={isFinishingAnalysis}
          analyzedCount={analyzedCount}
          totalPlies={totalPlies}
          selectedMove={activeMove}
          displayedFen={displayedFen}
          annotatedPgn={annotatedPgn}
          activeTourIndex={activeTourIndex}
          isTourActive={isTourActive}
          onJumpToPly={onJumpToPly}
          onWhyThisMove={onWhyThisMove}
          onStartTour={onStartTour}
          onStopTour={onStopTour}
          onTourPrev={onTourPrev}
          onTourNext={onTourNext}
          onRematch={onRematch}
          onSwapColors={onSwapColors}
          onNewSetup={onNewSetup}
          onGoHome={onGoHome}
          onPlayFromHere={onPlayFromHere}
          onReviewGame={onReviewGame}
        />
      </div>
    );
  }

  const moveLabel = activeMove
    ? `${activeMove.moveNumber}.${activeMove.color === 'b' ? '..' : ''} ${activeMove.san}`
    : null;
  const moverName = activeMove
    ? activeRecord?.playerLabel ||
      (activeMove.color === 'w' ? whiteBotName : blackBotName)
    : null;
  const moverSide = activeMove
    ? activeMove.color === 'w'
      ? 'White'
      : 'Black'
    : null;
  const meta = activeRecord ? MOVE_CLASS_META[activeRecord.class] : null;
  const finalEvalStr = formatEvalNumber(
    liveEvaluationWhite.cp ?? 0,
    liveEvaluationWhite.mate,
  );

  return (
    <div className="watch-coach-panel" aria-label="Watch coach panel">
      {/* Draw Result Card when match ended in a draw */}
      {matchState === 'finished' && drawReason && (
        <DrawResultCard
          drawReason={drawReason}
          finalEvalFormatted={finalEvalStr}
          moveCount={Math.ceil(totalPlies / 2)}
          whiteBotName={whiteBotName}
          whiteRating={whiteRating}
          blackBotName={blackBotName}
          blackRating={blackRating}
          onRematch={onRematch}
          onSwapColors={onSwapColors}
          onViewReport={() => onToggleReportView(true)}
          onGoHome={onGoHome}
        />
      )}

      {/* Commentary Mode & Wait-for-coach quick controls */}
      <section className="watch-commentary-controls" aria-label="Commentary controls">
        <div className="setting-row">
          <span className="setting-row__label">Commentary</span>
          <div className="segmented segmented--three">
            {COMMENTARY_MODES.map((opt) => (
              <button
                key={opt.value}
                id={`watch-commentary-${opt.value}`}
                type="button"
                className={`segmented__btn ${
                  commentarySettings.mode === opt.value
                    ? 'segmented__btn--active'
                    : ''
                }`}
                aria-pressed={commentarySettings.mode === opt.value}
                onClick={() =>
                  onUpdateCommentarySettings({
                    mode: opt.value,
                    ...(opt.value === 'silent' ? {} : {}),
                  })
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {commentarySettings.mode !== 'silent' && (
          <>
            <div className="setting-row">
              <label
                htmlFor="watch-tab-commentary-voice-switch"
                className="setting-row__label"
              >
                Commentary voice
              </label>
              <button
                id="watch-tab-commentary-voice-switch"
                type="button"
                role="switch"
                aria-checked={watchVoiceEnabled}
                className={`toggle-switch ${
                  watchVoiceEnabled ? 'toggle-switch--on' : ''
                }`}
                onClick={() => setWatchVoiceEnabled(!watchVoiceEnabled)}
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div className="setting-row">
              <span className="setting-row__label">Say names in commentary</span>
              <div className="segmented segmented--three">
                {SAY_NAMES_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    id={`watch-say-names-${opt.value}`}
                    type="button"
                    className={`segmented__btn ${
                      commentarySettings.sayNamesMode === opt.value
                        ? 'segmented__btn--active'
                        : ''
                    }`}
                    aria-pressed={commentarySettings.sayNamesMode === opt.value}
                    onClick={() =>
                      onUpdateCommentarySettings({ sayNamesMode: opt.value })
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="setting-row">
              <label
                htmlFor="watch-wait-for-coach-switch"
                className="setting-row__label"
              >
                Wait for coach before next move
              </label>
              <button
                id="watch-wait-for-coach-switch"
                type="button"
                role="switch"
                aria-checked={commentarySettings.waitForCoach}
                className={`toggle-switch ${
                  commentarySettings.waitForCoach ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateCommentarySettings({
                    waitForCoach: !commentarySettings.waitForCoach,
                  })
                }
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </section>

      {/* Now Playing Card */}
      <section className="watch-now-playing" aria-label="Now playing commentary">
        <div className="watch-now-playing__head">
          <div className="watch-now-playing__title-group">
            <h3 className="watch-card-title">Now playing</h3>
            {!watchVoiceEnabled && (
              <span
                id="watch-voice-off-indicator"
                className="coach-stat-chip voice-off-chip"
                role="status"
                title="Commentary voice (Watch) is muted — press M or click Voice to unmute"
              >
                <Icon name="micOff" size={12} />
                <span>Voice off</span>
              </span>
            )}
          </div>
          <button
            id="watch-replay-commentary-btn"
            type="button"
            className="btn btn--xs"
            disabled={!latestCommentary}
            onClick={onReplayCommentary}
            title="Replay commentary"
          >
            <Icon name="volumeOn" size={12} />
            <span>Replay</span>
          </button>
        </div>
        <p className="watch-now-playing__text">
          {latestCommentary
            ? latestCommentary.text
            : commentarySettings.mode === 'silent'
              ? 'Commentary is set to Silent. Click "Why this move?" on any move for a breakdown.'
              : `Watching ${whiteBotName} vs ${blackBotName} (${openingName}). Live commentary appears on key moments.`}
        </p>
      </section>

      {/* Scoreboard Card */}
      <Scoreboard
        whiteBotName={whiteBotName}
        blackBotName={blackBotName}
        recordsByPly={recordsByPly}
        evaluationWhite={evaluationWhite}
        goingNowhereStatus={goingNowhereStatus}
      />

      {/* Selected / Last Move Card with "Why this move?" */}
      <section
        className="watch-last-move-card"
        aria-label="Last move classification"
        data-move-class={activeRecord?.class ?? ''}
      >
        <div className="watch-last-move-card__head">
          <h3 className="watch-last-move-card__title">
            {isLive ? 'Last move' : 'Selected move'}
          </h3>
          <div className="watch-last-move-card__badge-slot">
            {activeRecord && meta ? (
              <span
                className="analysis-chip"
                style={{
                  color: `var(--class-${activeRecord.class})`,
                  borderColor: `var(--class-${activeRecord.class})`,
                  backgroundColor: `var(--class-${activeRecord.class}-tint)`,
                }}
              >
                <MoveClassGlyph moveClass={activeRecord.class} size={11} />
                <span>{meta.label}</span>
              </span>
            ) : activeMove && isActiveAnalyzing ? (
              <span className="watch-analyzing-pill">
                <span className="spinner" aria-hidden="true" />
                <span>Analyzing</span>
              </span>
            ) : (
              <span className="watch-analyzing-pill watch-analyzing-pill--idle">
                {activeMove ? 'Queued' : 'Waiting'}
              </span>
            )}
          </div>
        </div>

        {!activeMove ? (
          <p className="watch-last-move-card__empty">
            {statusMessage}. Moves from both bots are classified here.
          </p>
        ) : (
          <div className="watch-last-move-card__body">
            <div className="watch-last-move-card__mover">
              <span
                className={`player-strip__dot player-strip__dot--${activeMove.color}`}
                aria-hidden="true"
              />
              <span className="watch-last-move-card__bot">{moverName}</span>
              <span className="watch-last-move-card__side">({moverSide})</span>
              <strong className="watch-last-move-card__san">{moveLabel}</strong>
            </div>

            <div className="watch-last-move-card__metrics">
              <div className="watch-metric">
                <span className="watch-metric__label">Eval (mover)</span>
                <span className="watch-metric__value">
                  {activeRecord
                    ? `${formatEvalNumber(activeRecord.evalBeforeCp, activeRecord.mateBefore)} → ${formatEvalNumber(activeRecord.evalAfterCp, activeRecord.mateAfter)}`
                    : '—'}
                </span>
              </div>

              <div className="watch-metric">
                <span className="watch-metric__label">Best move</span>
                <span className="watch-metric__value">
                  {activeRecord ? activeRecord.bestMoveSan : '—'}
                </span>
              </div>
            </div>

            {activeRecord && (
              <div className="watch-last-move-card__footer">
                <button
                  id="watch-why-this-move-btn"
                  type="button"
                  className="btn btn--xs btn--accent"
                  onClick={() => onWhyThisMove(activeMove.ply)}
                >
                  <Icon name="lightbulb" size={12} />
                  <span>Why this move?</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* End match and review button while live */}
      {matchState !== 'finished' && totalPlies > 0 && (
        <button
          id="watch-end-and-review-btn"
          type="button"
          className="btn btn--sm"
          onClick={onEndAndReview}
        >
          <Icon name="barChart" size={13} />
          <span>End match and review</span>
        </button>
      )}
    </div>
  );
}
