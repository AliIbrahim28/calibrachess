import { MOVE_CLASS_META } from '../analysis/types';
import { formatEvalNumber, type WarningExplanationText } from '../coach/explain';
import type {
  BestMoveAdvice,
  CoachSettings as CoachSettingsType,
  CoachStats,
  CoachWarning,
  DetectedThreat,
  StrategyPlan,
} from '../coach/types';
import type {
  BatchExplainProgress,
  CarriedHint,
  LinePreviewState,
  ReviewMoveDetails,
  ReviewSummaryView,
} from '../coach/useCoach';
import type { PracticeSessionState } from '../game/useChessGame';
import type { SavedGame } from '../history/storage';
import type { UseLessonPlayerResult } from '../hooks/useLessonPlayer';
import { useVoiceChannels } from '../voice/voiceStore';
import { BestMoveCard } from './BestMoveCard';
import { Icon } from './Icons';
import { MoveClassGlyph } from './MoveBadge';
import { SpeakButton } from './SpeakButton';
import { StrategyCard } from './StrategyCard';
import { WarningActions, WarningMessage } from './WarningBanner';
import { CoachFeed } from './coachFeed/CoachFeed';
import type { FeedEntry } from './coachFeed/feedModel';

interface CoachPanelProps {
  settings: CoachSettingsType;
  isPlayerTurn: boolean;
  isLive: boolean;
  isGameOver: boolean;
  gameOverMessage: string;
  isCoachThinking: boolean;
  coachTimedOut: boolean;
  evalPlainSummary: string;
  evalFormatted: string;
  threat: DetectedThreat | null;
  isThreatGemini: boolean;
  bestMoveAdvice: BestMoveAdvice | null;
  isBestMoveGemini: boolean;
  isBestMoveVisible: boolean;
  isExtendingBestLine?: boolean;
  liveFen?: string;
  onUpdateSettings?: (patch: Partial<CoachSettingsType>) => void;
  onRevealBestMove: () => void;
  onSpeakBestMove: () => void;
  onReadWholeBestLine?: () => void;
  onSpeakThreat: () => void;
  onSpeakStrategy: () => void;
  onSpeakWarning: () => void;
  strategyPlan: StrategyPlan;
  isStrategyGemini: boolean;
  linePreview: LinePreviewState | null;
  onStartPreview: () => void;
  onPrevPreviewStep: () => void;
  onNextPreviewStep: () => void;
  onExitPreview: () => void;
  activeWarning: CoachWarning | null;
  warningExplanation: (WarningExplanationText & { isGemini?: boolean }) | null;
  warningHintExplanation: string | null;
  carriedHint: CarriedHint | null;
  onTakeBack: () => void;
  onShowHint: () => void;
  onContinueWarning: () => void;
  praiseToast: { ply: number; text: string; isGemini?: boolean } | null;
  stats: CoachStats;
  lesson: UseLessonPlayerResult;
  geminiCooldownNotice: string | null;
  reviewSummary: ReviewSummaryView | null;
  selectedReviewMove: ReviewMoveDetails | null;
  onSpeakReviewMove: () => void;
  reviewableMistakeCount: number;
  batchExplain: BatchExplainProgress;
  onExplainAllMistakes: () => void;
  onCancelExplainAllMistakes: () => void;
  activeSavedGame: SavedGame | null;
  onAnalyzeSavedGame: (game: SavedGame) => void;
  practiceSession: PracticeSessionState | null;
  onRetryPractice: () => void;
  onNextPractice: () => void;
  onPrevPractice: () => void;
  onRevealPracticeAnswer: () => void;
  onExitPractice: () => void;
  /** Live coach feed (Play screen). When given, coach text shows as chat messages. */
  feedEntries?: FeedEntry[];
}

const PHASE_LABELS: Record<StrategyPlan['phase'], string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

export function CoachPanel({
  settings,
  isPlayerTurn,
  isLive,
  isGameOver,
  gameOverMessage,
  isCoachThinking,
  coachTimedOut,
  evalPlainSummary,
  evalFormatted,
  threat,
  isThreatGemini,
  bestMoveAdvice,
  isBestMoveGemini,
  isBestMoveVisible,
  isExtendingBestLine = false,
  liveFen,
  onUpdateSettings,
  onRevealBestMove,
  onSpeakBestMove,
  onReadWholeBestLine,
  onSpeakThreat,
  onSpeakStrategy,
  onSpeakWarning,
  strategyPlan,
  isStrategyGemini,
  linePreview,
  onStartPreview,
  onPrevPreviewStep,
  onNextPreviewStep,
  onExitPreview,
  activeWarning,
  warningExplanation,
  warningHintExplanation,
  carriedHint,
  onTakeBack,
  onShowHint,
  onContinueWarning,
  praiseToast,
  stats,
  lesson,
  geminiCooldownNotice,
  reviewSummary,
  selectedReviewMove,
  onSpeakReviewMove,
  reviewableMistakeCount,
  batchExplain,
  onExplainAllMistakes,
  onCancelExplainAllMistakes,
  activeSavedGame,
  onAnalyzeSavedGame,
  practiceSession,
  onRetryPractice,
  onNextPractice,
  onPrevPractice,
  onRevealPracticeAnswer,
  onExitPractice,
  feedEntries,
}: CoachPanelProps) {
  const { playVoiceEnabled } = useVoiceChannels();
  const isReviewingSaved = activeSavedGame !== null;
  const showReviewMode = isGameOver || isReviewingSaved || !isLive;
  const batchPercent =
    batchExplain.total > 0
      ? Math.round((batchExplain.completed / batchExplain.total) * 100)
      : 0;

  if (practiceSession) {
    const currentPos = practiceSession.positions[practiceSession.index];
    const total = practiceSession.positions.length;
    const solvedTotal = practiceSession.positions.filter((p) => p.solved).length;

    return (
      <div className="coach-body" aria-label="Practice mistakes">
        <div className="coach-section practice-card" aria-live="polite">
          <div className="coach-section__header">
            <div className="coach-section__title-row">
              <Icon name="target" size={14} />
              <h3 className="coach-section__title">Practice My Mistakes</h3>
            </div>
            <span className="stats-mono-badge">
              Position {practiceSession.index + 1} of {total}
            </span>
          </div>

          {currentPos && (
            <>
              <div className="practice-card__meta">
                <span>{currentPos.opening}</span>
                <span>
                  {currentPos.playerColor === 'w' ? 'White' : 'Black'} to move
                </span>
                {currentPos.solved && (
                  <span className="practice-solved-tag">Solved</span>
                )}
              </div>

              <p className="practice-card__prompt">
                In your game you played{' '}
                <strong className="practice-move-code">
                  {currentPos.playedSan}
                </strong>{' '}
                ({MOVE_CLASS_META[currentPos.playedClass].label}). Find a Best
                or Good move on the board.
              </p>

              {practiceSession.status === 'analyzing' && (
                <div className="review-move-card__loading" role="status">
                  <span className="spinner" aria-hidden="true" />
                  <span>
                    Checking {practiceSession.lastAttemptSan ?? 'your move'}…
                  </span>
                </div>
              )}

              {practiceSession.status === 'solved' && (
                <div
                  className="practice-feedback practice-feedback--solved"
                  role="status"
                >
                  <Icon name="check" size={14} />
                  <span>
                    Solved! <strong>{practiceSession.lastAttemptSan}</strong> is{' '}
                    {practiceSession.lastAttemptClass
                      ? MOVE_CLASS_META[practiceSession.lastAttemptClass].label
                      : 'strong'}
                    .
                  </span>
                </div>
              )}

              {practiceSession.status === 'retry' && (
                <div
                  className="practice-feedback practice-feedback--retry"
                  role="status"
                >
                  <Icon name="alert" size={14} />
                  <span>
                    <strong>{practiceSession.lastAttemptSan}</strong> was a{' '}
                    {practiceSession.lastAttemptClass
                      ? MOVE_CLASS_META[practiceSession.lastAttemptClass].label
                      : 'mistake'}
                    . Try another move.
                  </span>
                </div>
              )}

              {practiceSession.showAnswer && (
                <p className="practice-answer-note">
                  Engine best move:{' '}
                  <strong className="practice-move-code">
                    {currentPos.bestMoveSan}
                  </strong>
                </p>
              )}

              <div className="practice-card__actions">
                {practiceSession.status !== 'prompt' && (
                  <button
                    type="button"
                    className="btn btn--accent btn--xs"
                    onClick={onRetryPractice}
                  >
                    <Icon name="replay" size={12} />
                    <span>Try again</span>
                  </button>
                )}

                {!practiceSession.showAnswer &&
                  practiceSession.status !== 'solved' && (
                    <button
                      type="button"
                      className="btn btn--xs"
                      onClick={onRevealPracticeAnswer}
                    >
                      <Icon name="lightbulb" size={12} />
                      <span>Show best move</span>
                    </button>
                  )}
              </div>

              <div className="practice-nav-row">
                <button
                  type="button"
                  className="btn btn--xs"
                  disabled={practiceSession.index === 0}
                  onClick={onPrevPractice}
                >
                  <Icon name="chevronLeft" size={12} />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="btn btn--xs"
                  disabled={practiceSession.index >= total - 1}
                  onClick={onNextPractice}
                >
                  <span>Next</span>
                  <Icon name="chevronRight" size={12} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--xs"
                  onClick={onExitPractice}
                >
                  Exit
                </button>
              </div>

              <p className="practice-progress-foot">
                {solvedTotal} of {total} solved in this queue
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const topNotices = (
    <>
        {/* Live metrics bar (accuracy / clean streak / speaking / voice off) */}
        {(stats.accuracy !== null ||
          stats.cleanStreak >= 2 ||
          lesson.isSpeaking ||
          !playVoiceEnabled) && (
          <div className="coach-stats-bar">
            {stats.accuracy !== null && (
              <span
                className="coach-stat-chip"
                title="Average move accuracy this game"
              >
                Accuracy <strong>{Math.round(stats.accuracy)}%</strong>
              </span>
            )}
            {stats.cleanStreak >= 2 && (
              <span
                className="coach-stat-chip coach-stat-chip--streak"
                title="Consecutive Good or better moves"
              >
                <Icon name="flame" size={12} />
                <span>{stats.cleanStreak} clean</span>
              </span>
            )}
            {lesson.isSpeaking && (
              <span className="coach-stat-chip coach-stat-chip--speaking">
                <Icon name="volumeOn" size={12} />
                <span>Speaking</span>
              </span>
            )}
            {!playVoiceEnabled && (
              <span
                id="play-voice-off-indicator"
                className="coach-stat-chip voice-off-chip"
                role="status"
                title="Coach voice (Play) is muted — press M or click the speaker icon to unmute"
              >
                <Icon name="volumeOff" size={12} />
                <span>Voice off</span>
              </span>
            )}
          </div>
        )}

        {geminiCooldownNotice && (
          <div className="gemini-cooldown-notice" role="status">
            <Icon name="alert" size={13} />
            <span>{geminiCooldownNotice}</span>
          </div>
        )}

        {lesson.speechBlocked && playVoiceEnabled && (
          <button
            type="button"
            className="voice-hint-banner"
            onClick={() => {
              lesson.dismissSpeechBlocked();
              lesson.replay();
            }}
          >
            <Icon name="volumeOn" size={14} />
            <span>Click to enable voice</span>
          </button>
        )}

        {lesson.speechSupported &&
          !lesson.hasVoices &&
          playVoiceEnabled &&
          settings.enabled && (
            <p className="voice-unavailable-note" role="status">
              No voice available on this device. Coach messages continue silently.
            </p>
          )}

    </>
  );

  const reviewCards = (
    <>
        {(isGameOver || isReviewingSaved) && (
          <div
            className="coach-section game-summary-card"
            aria-label="Game summary"
          >
            <div className="coach-section__header">
              <div className="game-summary-card__title">
                {activeSavedGame
                  ? activeSavedGame.title || activeSavedGame.opening
                  : 'Game Summary'}
              </div>
              {activeSavedGame && activeSavedGame.moveRecords.length === 0 && (
                <button
                  type="button"
                  className="btn btn--accent btn--xs"
                  onClick={() => onAnalyzeSavedGame(activeSavedGame)}
                >
                  Analyze now
                </button>
              )}
            </div>
            <p className="game-summary-card__result">
              {activeSavedGame ? activeSavedGame.resultMessage : gameOverMessage}
            </p>
            <div className="game-summary-card__grid">
              <div className="summary-stat">
                <span className="summary-stat__label">Accuracy</span>
                <span className="summary-stat__value">
                  {stats.accuracy !== null
                    ? `${Math.round(stats.accuracy)}%`
                    : '—'}
                </span>
              </div>
              <div className="summary-stat">
                <span className="summary-stat__label">Blunders</span>
                <span className="summary-stat__value">{stats.blunders}</span>
              </div>
              <div className="summary-stat">
                <span className="summary-stat__label">Mistakes</span>
                <span className="summary-stat__value">{stats.mistakes}</span>
              </div>
              <div className="summary-stat">
                <span className="summary-stat__label">Best streak</span>
                <span className="summary-stat__value">
                  {stats.longestCleanStreak}
                </span>
              </div>
              <div className="summary-stat">
                <span className="summary-stat__label">Take-backs</span>
                <span className="summary-stat__value">{stats.takeBacks}</span>
              </div>
            </div>

            {reviewSummary && (
              <div
                key={`rev-summary-${reviewSummary.isGeminiEnhanced ? 'g' : 't'}`}
                className={`review-summary-text ${
                  reviewSummary.isGeminiEnhanced ? 'gemini-text-fade' : ''
                }`}
                data-gemini={reviewSummary.isGeminiEnhanced ? 'true' : 'false'}
              >
                <p className="review-summary-text__overview">
                  {reviewSummary.overview}
                </p>
                <p className="review-summary-text__habits">
                  <strong>Focus next:</strong> {reviewSummary.mainHabits}
                </p>
              </div>
            )}

            {reviewableMistakeCount > 0 && (
              <div className="review-batch-bar">
                {batchExplain.running ? (
                  <>
                    <div className="review-batch-bar__row">
                      <span className="review-batch-bar__status" role="status">
                        Explaining {batchExplain.completed + 1} of{' '}
                        {batchExplain.total}
                        {batchExplain.currentMoveSan
                          ? ` (${batchExplain.currentMoveSan})`
                          : ''}
                        …
                      </span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--xs"
                        onClick={onCancelExplainAllMistakes}
                      >
                        Stop
                      </button>
                    </div>
                    <div
                      className="review-batch-progress"
                      role="progressbar"
                      aria-valuenow={batchExplain.completed}
                      aria-valuemin={0}
                      aria-valuemax={batchExplain.total}
                    >
                      <div
                        className="review-batch-progress__fill"
                        style={{ width: `${batchPercent}%` }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="review-batch-bar__row">
                    <button
                      id="explain-all-mistakes-btn"
                      type="button"
                      className="btn btn--accent btn--xs"
                      onClick={onExplainAllMistakes}
                    >
                      Explain all mistakes ({reviewableMistakeCount})
                    </button>
                    {batchExplain.finished && batchExplain.total > 0 && (
                      <span className="review-batch-bar__done" role="status">
                        <Icon name="check" size={12} />
                        <span>
                          {batchExplain.completed}/{batchExplain.total} ready
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Move Review detail card (shown when reviewing a selected player move) */}
        {showReviewMode && selectedReviewMove && (
          <div
            className="coach-section review-move-card"
            aria-label="Selected move review"
            data-review-ply={selectedReviewMove.record.ply}
            data-gemini={selectedReviewMove.isGeminiEnhanced ? 'true' : 'false'}
          >
            <div className="coach-section__header">
              <div className="coach-section__title-row">
                <span
                  className="analysis-chip"
                  style={{
                    color: `var(--class-${selectedReviewMove.record.class})`,
                    borderColor: `var(--class-${selectedReviewMove.record.class})`,
                    backgroundColor: `var(--class-${selectedReviewMove.record.class}-tint)`,
                  }}
                >
                  <MoveClassGlyph
                    moveClass={selectedReviewMove.record.class}
                    size={11}
                  />
                  <span>
                    {MOVE_CLASS_META[selectedReviewMove.record.class].label}
                  </span>
                </span>
                <strong className="review-move-card__san">
                  {selectedReviewMove.moveLabel}
                </strong>
                <span className="review-move-card__eval">
                  {formatEvalNumber(
                    selectedReviewMove.record.evalBeforeCp,
                    selectedReviewMove.record.mateBefore,
                  )}{' '}
                  →{' '}
                  {formatEvalNumber(
                    selectedReviewMove.record.evalAfterCp,
                    selectedReviewMove.record.mateAfter,
                  )}
                </span>
              </div>

              {selectedReviewMove.canSpeakLesson && (
                <SpeakButton
                  label="Replay move review explanation"
                  onClick={onSpeakReviewMove}
                />
              )}
            </div>

            <div
              key={`rev-move-${selectedReviewMove.record.ply}-${selectedReviewMove.isGeminiEnhanced ? 'g' : 't'}`}
              className={`review-move-card__body ${
                selectedReviewMove.isGeminiEnhanced ? 'gemini-text-fade' : ''
              }`}
            >
              <p className="review-move-card__text">
                {selectedReviewMove.whatWentWrong}
              </p>

              {selectedReviewMove.whyBestMoveIsBetter && (
                <p className="review-move-card__text">
                  <strong>Best ({selectedReviewMove.record.bestMoveSan}):</strong>{' '}
                  {selectedReviewMove.whyBestMoveIsBetter}
                </p>
              )}

              {selectedReviewMove.whereTheLineLeads && (
                <p className="review-move-card__muted">
                  {selectedReviewMove.whereTheLineLeads}
                </p>
              )}

              {selectedReviewMove.patternLabel && (
                <div className="warning-banner__detail">
                  <span className="warning-banner__pattern-tag">
                    Pattern: {selectedReviewMove.patternLabel}
                  </span>
                </div>
              )}

              {selectedReviewMove.lookForNextTime && (
                <p className="review-move-card__next">
                  <strong>Next time:</strong> {selectedReviewMove.lookForNextTime}
                </p>
              )}

              {selectedReviewMove.strategyTip && (
                <p className="review-move-card__muted">
                  <strong>Plan:</strong> {selectedReviewMove.strategyTip}
                </p>
              )}

              {selectedReviewMove.isLoadingGemini && (
                <div className="review-move-card__loading" role="status">
                  <span className="spinner" aria-hidden="true" />
                  <span>Refining explanation…</span>
                </div>
              )}
            </div>
          </div>
        )}

        {isGameOver && !selectedReviewMove && reviewableMistakeCount > 0 && (
          <p className="review-select-hint">
            Select any of your moves in the Moves list below to review its
            explanation.
          </p>
        )}

        {!settings.enabled && !isGameOver && (
          <p className="coach-panel__off-note">
            Coach is OFF. Turn Coach ON in the header or Settings tab for live
            threats, hints, and strategy guidance.
          </p>
        )}

    </>
  );

  const liveGuidance = (
    <>
        {settings.enabled && carriedHint && !activeWarning && !isGameOver && (
          <div className="carried-hint-banner" role="status">
            <Icon name="lightbulb" size={14} />
            <span>
              <strong>Hint:</strong>{' '}
              {carriedHint.level === 1
                ? `Try moving your piece on ${carriedHint.from}.`
                : carriedHint.level === 2
                  ? `Consider ${carriedHint.moveSan} (${carriedHint.from} → ${carriedHint.to}).`
                  : carriedHint.explanation}
            </span>
          </div>
        )}

        {settings.enabled && !isGameOver && !activeWarning && (
          <>
            {/* A) What is happening */}
            <div className="coach-section">
              <div className="coach-section__header">
                <div className="coach-section__title-row">
                  <Icon name="shield" size={14} />
                  <h3 className="coach-section__title">Position</h3>
                </div>
                <span className="phase-pill">
                  {PHASE_LABELS[strategyPlan.phase]}
                </span>
              </div>

              <div className="happening__eval">
                <span>{evalPlainSummary}</span>
                <span className="happening__eval-num">{evalFormatted}</span>
              </div>

              {isPlayerTurn && bestMoveAdvice?.hasOpportunity && (
                <div className="opportunity-badge">
                  <Icon name="star" size={12} />
                  <span>Opportunity on the board</span>
                </div>
              )}

              <div
                className={`threat-box ${
                  threat?.hasThreat ? 'threat-box--active' : ''
                }`}
              >
                <div className="threat-box__row">
                  <span
                    key={`threat-text-${isThreatGemini ? 'g' : 't'}`}
                    className={isThreatGemini ? 'gemini-text-fade' : undefined}
                  >
                    {isPlayerTurn ? (
                      coachTimedOut || isCoachThinking ? (
                        'Coach is still thinking…'
                      ) : threat ? (
                        threat.summary
                      ) : (
                        'No immediate threat from your opponent'
                      )
                    ) : (
                      'Waiting for your opponent’s move…'
                    )}
                  </span>
                  {isPlayerTurn && threat?.hasThreat && (
                    <SpeakButton
                      label="Speak opponent threat"
                      onClick={onSpeakThreat}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* B) Best move */}
            {isPlayerTurn && (
              <BestMoveCard
                baseFen={liveFen}
                advice={bestMoveAdvice}
                isVisible={isBestMoveVisible}
                isThinking={isCoachThinking || coachTimedOut}
                isGeminiEnhanced={isBestMoveGemini}
                movesAhead={settings.movesAhead}
                lessonLength={settings.lessonLength}
                isExtendingLine={isExtendingBestLine}
                onMovesAheadChange={
                  onUpdateSettings
                    ? (movesAhead) => onUpdateSettings({ movesAhead })
                    : undefined
                }
                onLessonLengthChange={
                  onUpdateSettings
                    ? (lessonLength) => onUpdateSettings({ lessonLength })
                    : undefined
                }
                onReveal={onRevealBestMove}
                onSpeak={onSpeakBestMove}
                onReadWholeLine={onReadWholeBestLine}
                preview={linePreview}
                onStartPreview={onStartPreview}
                onPrevStep={onPrevPreviewStep}
                onNextStep={onNextPreviewStep}
                onExitPreview={onExitPreview}
              />
            )}

            {/* C) Strategy */}
            <StrategyCard
              plan={strategyPlan}
              isGeminiTip={isStrategyGemini}
              onExplainPlan={onSpeakStrategy}
            />
          </>
        )}

    </>
  );

  const warningMessage =
    settings.enabled && activeWarning && warningExplanation ? (
      <WarningMessage
        warning={activeWarning}
        explanation={warningExplanation}
        hintExplanation={warningHintExplanation}
        onSpeak={onSpeakWarning}
      />
    ) : null;

  const warningActions =
    settings.enabled && activeWarning ? (
      <WarningActions
        warning={activeWarning}
        onTakeBack={onTakeBack}
        onShowHint={onShowHint}
        onContinue={onContinueWarning}
      />
    ) : null;

  // Live game: chat-style coach feed on top, actions docked below it.
  if (feedEntries && settings.enabled && !isReviewingSaved) {
    const warningMoveId =
      activeWarning && warningMessage
        ? `move-${activeWarning.ply}-${activeWarning.moveRecord.san}`
        : null;
    return (
      <div className="coach-body coach-body--live" aria-label="Chess Coach">
        {topNotices}
        <CoachFeed
          entries={feedEntries}
          slot={
            warningMoveId && warningMessage
              ? { moveId: warningMoveId, content: warningMessage }
              : null
          }
          emptyText="Make your move. I’ll comment on each one here."
        />
        <div className="coach-dock">
          {reviewCards}
          {warningActions && (
            <div className="coach-section coach-dock__warning">
              {warningActions}
            </div>
          )}
          {liveGuidance}
        </div>
      </div>
    );
  }

  return (
    <div className="coach-body" aria-label="Chess Coach">
      {topNotices}
      {praiseToast && settings.enabled && !activeWarning && (
        <div
          key={`praise-${praiseToast.ply}-${praiseToast.isGemini ? 'g' : 't'}`}
          className={`praise-toast ${
            praiseToast.isGemini ? 'gemini-text-fade' : ''
          }`}
          role="status"
        >
          <Icon name="check" size={14} />
          <span>{praiseToast.text}</span>
          {stats.cleanStreak >= 2 && (
            <span className="praise-toast__streak">
              · {stats.cleanStreak} clean in a row
            </span>
          )}
        </div>
      )}

      {reviewCards}
      {warningMessage && (
        <div className="coach-section" aria-live="polite">
          {warningMessage}
          {warningActions}
        </div>
      )}
      {liveGuidance}
      {/* Coach narration transcript */}
      {settings.enabled && lesson.transcript.length > 0 && (
        <div
          className="coach-section coach-transcript"
          aria-label="Coach transcript"
        >
          <div className="coach-section__header">
            <h3 className="coach-section__title">Transcript</h3>
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={lesson.replay}
            >
              <Icon name="replay" size={12} />
              <span>Replay</span>
            </button>
          </div>
          <ol className="coach-transcript__list">
            {lesson.transcript.map((item, idx) => {
              const isCurrent =
                lesson.currentStep !== null && lesson.stepIndex === idx;
              return (
                <li
                  key={item.id}
                  className={`coach-transcript__item ${
                    isCurrent ? 'coach-transcript__item--active' : ''
                  }`}
                >
                  {item.text}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
