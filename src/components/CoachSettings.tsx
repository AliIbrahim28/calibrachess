import type { UseGeminiStatusResult } from '../ai/useGeminiStatus';
import type { MoveClass } from '../analysis/types';
import {
  ANALYSIS_DEPTH_MAX,
  ANALYSIS_DEPTH_MIN,
  type CoachSettings as CoachSettingsType,
  type EvalBarStyle,
  type ExplanationStyle,
  type RevealMode,
  type WarnThreshold,
} from '../coach/types';
import { BOT_RATING_MAX, BOT_RATING_MIN } from '../engine/strength';
import { describeOpponent, OPPONENT_RATING_STEP } from '../game/opponentRating';
import type { SavedGame, StorageUsageInfo } from '../history/storage';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import type { SoundSettings } from '../utils/sounds';
import { useVoiceChannels } from '../voice/voiceStore';
import { ClassLegend } from './ClassLegend';
import { CoachExplanationSettings } from './CoachExplanationSettings';
import { DataSettingsSection } from './DataSettingsSection';
import { DrawRulesSettings } from './DrawRulesSettings';
import { Icon } from './Icons';
import { MovesAheadSetting } from './MovesAheadSetting';
import { PuzzleSettingsSection } from './PuzzleSettingsSection';
import { VoiceSettings } from './VoiceSettings';
import type { WatchCommentarySettings } from '../watch/commentary';
import type { WatchDrawRulesSettings } from '../watch/drawRules';
import type { SayNamesMode } from '../watch/names';
import {
  DEFAULT_WATCH_ANALYSIS_DEPTH,
  MAX_WATCH_ANALYSIS_DEPTH,
  MIN_WATCH_ANALYSIS_DEPTH,
} from '../watch/openings';
import { BoardPicker } from './settings/BoardPicker';
import { SoundVolumeRow } from './settings/SoundVolumeRow';
import { DesignPicker } from './settings/DesignPicker';
import { PieceCredits } from './settings/PieceCredits';

const RANK_SOUND_ITEMS: { rank: MoveClass; label: string }[] = [
  { rank: 'great', label: 'Great' },
  { rank: 'best', label: 'Best' },
  { rank: 'good', label: 'Good' },
  { rank: 'inaccuracy', label: 'Inaccuracy' },
  { rank: 'mistake', label: 'Mistake' },
  { rank: 'blunder', label: 'Blunder' },
];

interface CoachSettingsProps {
  settings: CoachSettingsType;
  speechSupported: boolean;
  voices: SpeechSynthesisVoice[];
  measuredWpm: number | null;
  isTestingSpeed: boolean;
  botRating: number;
  engineDisabled: boolean;
  onBotRatingChange: (rating: number) => void;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onThemeChange: (theme: UiTheme) => void;
  onBoardThemeChange: (boardTheme: BoardTheme) => void;
  isMasterMuted: boolean;
  onToggleMasterMute: () => void;
  soundSettings: SoundSettings;
  onUpdateSoundSettings: (
    patch: Partial<Omit<SoundSettings, 'ranks'>>,
  ) => void;
  onToggleRankSound: (rank: MoveClass) => void;
  onUpdate: (patch: Partial<CoachSettingsType>) => void;
  onTestVoice: () => void;
  gemini: UseGeminiStatusResult;
  games: SavedGame[];
  storageUsage: StorageUsageInfo;
  offlineReady: boolean;
  onAfterImport: (mode: 'merge' | 'replace') => void;
  onAfterResetSettings: () => void;
  onShowIntroAgain: () => void;
  watchAnalysisDepth?: number;
  onWatchAnalysisDepthChange?: (depth: number) => void;
  watchDrawRules?: WatchDrawRulesSettings;
  onWatchDrawRulesChange?: (next: WatchDrawRulesSettings) => void;
  watchCommentarySettings?: WatchCommentarySettings;
  onUpdateWatchCommentarySettings?: (
    patch: Partial<WatchCommentarySettings>,
  ) => void;
  hideOpponentStrength?: boolean;
}

export function CoachSettings({
  settings,
  speechSupported,
  voices,
  measuredWpm,
  isTestingSpeed,
  botRating,
  engineDisabled,
  onBotRatingChange,
  theme,
  boardTheme,
  onThemeChange,
  onBoardThemeChange,
  isMasterMuted,
  onToggleMasterMute,
  soundSettings,
  onUpdateSoundSettings,
  onToggleRankSound,
  onUpdate,
  onTestVoice,
  gemini,
  games,
  storageUsage,
  offlineReady,
  onAfterImport,
  onAfterResetSettings,
  onShowIntroAgain,
  watchAnalysisDepth = DEFAULT_WATCH_ANALYSIS_DEPTH,
  onWatchAnalysisDepthChange,
  watchDrawRules,
  onWatchDrawRulesChange,
  watchCommentarySettings,
  onUpdateWatchCommentarySettings,
  hideOpponentStrength = false,
}: CoachSettingsProps) {
  const { watchVoiceEnabled, setWatchVoiceEnabled } = useVoiceChannels();

  return (
    <div className="settings-panel" aria-label="Settings">
      <div id="settings-sec-appearance" className="settings-anchor">
        {/* Appearance & Board Themes */}
        <div className="settings-section">
          <h3 className="settings-section__title">Appearance</h3>

          <DesignPicker />

          <div className="setting-row">
            <span className="setting-row__label">Mode</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__btn ${
                  theme === 'dark' ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={theme === 'dark'}
                onClick={() => onThemeChange('dark')}
              >
                Dark
              </button>
              <button
                type="button"
                className={`segmented__btn ${
                  theme === 'light' ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={theme === 'light'}
                onClick={() => onThemeChange('light')}
              >
                Light
              </button>
            </div>
          </div>

          <BoardPicker
            boardTheme={boardTheme}
            onBoardThemeChange={onBoardThemeChange}
          />

          <div className="setting-row">
            <span className="setting-row__label">Eval bar style</span>
            <div className="segmented">
              {(
                [
                  ['green-red', 'Green / Red'],
                  ['white-black', 'White / Black'],
                ] as [EvalBarStyle, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`segmented__btn ${
                    settings.evalBarStyle === value
                      ? 'segmented__btn--active'
                      : ''
                  }`}
                  aria-pressed={settings.evalBarStyle === value}
                  onClick={() => onUpdate({ evalBarStyle: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div id="settings-sec-sound" className="settings-anchor">
        {/* Sound Effects */}
        <div className="settings-section" aria-label="Sound Effects settings">
          <h3 className="settings-section__title">Sound</h3>

          {isMasterMuted && (
            <div className="sound-muted-notice" role="status">
              <Icon name="volumeOff" size={14} />
              <span>
                Master sound is muted. Your per-sound preferences are saved.
              </span>
              <button
                type="button"
                className="btn btn--xs"
                onClick={onToggleMasterMute}
              >
                Unmute
              </button>
            </div>
          )}

          <div
            className={`sound-toggles-group ${
              isMasterMuted ? 'sound-toggles-group--muted' : ''
            }`}
          >
            <SoundVolumeRow
              volume={soundSettings.volume}
              disabled={isMasterMuted}
              onChange={(volume) => onUpdateSoundSettings({ volume })}
            />
            <div className="setting-row">
              <label htmlFor="sound-switch-moves" className="setting-row__label">
                Move &amp; capture sounds
              </label>
              <button
                id="sound-switch-moves"
                type="button"
                role="switch"
                aria-checked={soundSettings.moveAndCapture}
                className={`toggle-switch ${
                  soundSettings.moveAndCapture ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSoundSettings({
                    moveAndCapture: !soundSettings.moveAndCapture,
                  })
                }
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div className="setting-row">
              <label htmlFor="sound-switch-check" className="setting-row__label">
                Check alert sound
              </label>
              <button
                id="sound-switch-check"
                type="button"
                role="switch"
                aria-checked={soundSettings.check}
                className={`toggle-switch ${
                  soundSettings.check ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSoundSettings({ check: !soundSettings.check })
                }
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div className="setting-row">
              <label
                htmlFor="sound-switch-gameover"
                className="setting-row__label"
              >
                Game-over sounds
              </label>
              <button
                id="sound-switch-gameover"
                type="button"
                role="switch"
                aria-checked={soundSettings.gameOver}
                className={`toggle-switch ${
                  soundSettings.gameOver ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSoundSettings({ gameOver: !soundSettings.gameOver })
                }
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div className="setting-row">
              <label htmlFor="sound-switch-ranks" className="setting-row__label">
                Move-rank sounds
              </label>
              <button
                id="sound-switch-ranks"
                type="button"
                role="switch"
                aria-checked={soundSettings.moveRanks}
                className={`toggle-switch ${
                  soundSettings.moveRanks ? 'toggle-switch--on' : ''
                }`}
                onClick={() =>
                  onUpdateSoundSettings({ moveRanks: !soundSettings.moveRanks })
                }
              >
                <span className="toggle-switch__thumb" aria-hidden="true" />
              </button>
            </div>

            <div
              className={`rank-sound-grid ${
                !soundSettings.moveRanks ? 'rank-sound-grid--disabled' : ''
              }`}
              aria-label="Individual move-rank sound toggles"
            >
              {RANK_SOUND_ITEMS.map(({ rank, label }) => {
                const checked = soundSettings.ranks[rank];
                return (
                  <button
                    key={rank}
                    id={`sound-rank-${rank}`}
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={`${label} move sound`}
                    className={`rank-sound-chip ${
                      checked ? 'rank-sound-chip--on' : ''
                    }`}
                    onClick={() => onToggleRankSound(rank)}
                  >
                    <span
                      className="rank-sound-chip__dot"
                      style={{ backgroundColor: `var(--class-${rank})` }}
                      aria-hidden="true"
                    />
                    <span className="rank-sound-chip__label">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div id="settings-sec-coach" className="settings-anchor">
        {/* Coach Behavior */}
        <div className="settings-section">
          <h3 className="settings-section__title">Coach</h3>

          <div className="setting-row">
            <span className="setting-row__label">Coach</span>
            <div className="segmented">
              <button
                type="button"
                className={`segmented__btn ${
                  settings.enabled ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={settings.enabled}
                onClick={() => onUpdate({ enabled: true })}
              >
                ON
              </button>
              <button
                type="button"
                className={`segmented__btn ${
                  !settings.enabled ? 'segmented__btn--active' : ''
                }`}
                aria-pressed={!settings.enabled}
                onClick={() => onUpdate({ enabled: false })}
              >
                OFF
              </button>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">Explanation style</span>
            <div className="segmented">
              {(
                [
                  ['simple', 'Simple'],
                  ['detailed', 'Detailed'],
                ] as [ExplanationStyle, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`segmented__btn ${
                    settings.style === value ? 'segmented__btn--active' : ''
                  }`}
                  aria-pressed={settings.style === value}
                  onClick={() => onUpdate({ style: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">Warn me for</span>
            <div className="segmented segmented--three">
              {(
                [
                  ['blunders', 'Blunders'],
                  ['mistakes', 'Mistakes+'],
                  ['everything', 'Everything'],
                ] as [WarnThreshold, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`segmented__btn ${
                    settings.warnFor === value ? 'segmented__btn--active' : ''
                  }`}
                  aria-pressed={settings.warnFor === value}
                  onClick={() => onUpdate({ warnFor: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-row__label">Reveal mode</span>
            <div className="segmented">
              {(
                [
                  ['ask', 'Ask first'],
                  ['always', 'Always show'],
                ] as [RevealMode, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`segmented__btn ${
                    settings.revealMode === value ? 'segmented__btn--active' : ''
                  }`}
                  aria-pressed={settings.revealMode === value}
                  onClick={() => onUpdate({ revealMode: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <label
              htmlFor="settings-always-best-review-switch"
              className="setting-row__label"
            >
              Always show the best move (Review)
            </label>
            <button
              id="settings-always-best-review-switch"
              type="button"
              role="switch"
              aria-checked={settings.alwaysShowBestMoveInReview}
              className={`toggle-switch ${
                settings.alwaysShowBestMoveInReview ? 'toggle-switch--on' : ''
              }`}
              onClick={() =>
                onUpdate({
                  alwaysShowBestMoveInReview:
                    !settings.alwaysShowBestMoveInReview,
                })
              }
            >
              <span className="toggle-switch__thumb" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row">
            <label
              htmlFor="settings-show-played-review-switch"
              className="setting-row__label"
            >
              Show what I played (Review)
            </label>
            <button
              id="settings-show-played-review-switch"
              type="button"
              role="switch"
              aria-checked={settings.showPlayedMoveInReview}
              className={`toggle-switch ${
                settings.showPlayedMoveInReview ? 'toggle-switch--on' : ''
              }`}
              onClick={() =>
                onUpdate({
                  showPlayedMoveInReview: !settings.showPlayedMoveInReview,
                })
              }
            >
              <span className="toggle-switch__thumb" aria-hidden="true" />
            </button>
          </div>

          <MovesAheadSetting
            movesAhead={settings.movesAhead}
            onMovesAheadChange={(movesAhead) => onUpdate({ movesAhead })}
            lessonLength={settings.lessonLength}
            onLessonLengthChange={(lessonLength) => onUpdate({ lessonLength })}
            reviewPacing={settings.reviewPacing}
            onReviewPacingChange={(reviewPacing) => onUpdate({ reviewPacing })}
            reviewCommentOn={settings.reviewCommentOn}
            onReviewCommentOnChange={(reviewCommentOn) =>
              onUpdate({ reviewCommentOn })
            }
            reviewExplainOpponent={settings.reviewExplainOpponent}
            onReviewExplainOpponentChange={(reviewExplainOpponent) =>
              onUpdate({ reviewExplainOpponent })
            }
            idPrefix="settings"
          />

          <div className="setting-row setting-row--stack">
            <div className="setting-row__slider-head">
              <label htmlFor="settings-analysis-depth-slider" className="setting-row__label">
                Full-game analysis depth
              </label>
              <span className="setting-row__val">Depth {settings.analysisDepth}</span>
            </div>
            <input
              id="settings-analysis-depth-slider"
              type="range"
              className="range-input"
              min={ANALYSIS_DEPTH_MIN}
              max={ANALYSIS_DEPTH_MAX}
              step={1}
              value={settings.analysisDepth}
              aria-valuetext={`Analysis depth ${settings.analysisDepth}`}
              onChange={(e) =>
                onUpdate({ analysisDepth: Number(e.target.value) })
              }
            />
            <div className="range-scale" aria-hidden="true">
              <span>{ANALYSIS_DEPTH_MIN} Fast</span>
              <span>14 Default</span>
              <span>{ANALYSIS_DEPTH_MAX} Deep</span>
            </div>
          </div>
        </div>
      </div>

      <div id="settings-sec-coach-explanations" className="settings-anchor">
        {/* Coach Explanations (Gemini) */}
        <CoachExplanationSettings gemini={gemini} />
      </div>

      <div id="settings-sec-voice" className="settings-anchor">
        {/* Voice Settings */}
        <div className="settings-section">
          <h3 className="settings-section__title">Voice</h3>
          {speechSupported && voices.length === 0 && (
            <p className="settings-notice" role="note">
              No voice is available on this device, so the coach speaks in text
              only.
            </p>
          )}
          <VoiceSettings
            settings={settings}
            speechSupported={speechSupported}
            voices={voices}
            measuredWpm={measuredWpm}
            isTestingSpeed={isTestingSpeed}
            onUpdate={onUpdate}
            onTestVoice={onTestVoice}
          />
        </div>
      </div>

      <div id="settings-sec-opponent" className="settings-anchor">
        {/* Opponent Engine Strength */}
        {!hideOpponentStrength && (
          <div className="settings-section">
            <h3 className="settings-section__title">Opponent</h3>
            <div className="setting-row setting-row--stack">
              <div className="setting-row__slider-head">
                <label htmlFor="engine-strength-slider" className="setting-row__label">
                  Bot strength
                </label>
                <span className="setting-row__val">
                  {describeOpponent(botRating)}
                </span>
              </div>
              <input
                id="engine-strength-slider"
                type="range"
                className="range-input"
                min={BOT_RATING_MIN}
                max={BOT_RATING_MAX}
                step={OPPONENT_RATING_STEP}
                value={botRating}
                disabled={engineDisabled}
                aria-valuetext={describeOpponent(botRating)}
                onChange={(event) => onBotRatingChange(Number(event.target.value))}
              />
              <div className="range-scale" aria-hidden="true">
                <span>Beginner</span>
                <span>Strong</span>
                <span>Maximum</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div id="settings-sec-watch" className="settings-anchor">
        {/* Watch Mode Analysis Depth */}
        {onWatchAnalysisDepthChange && (
          <div className="settings-section">
            <h3 className="settings-section__title">Watch mode</h3>
            <div className="setting-row setting-row--stack">
              <div className="setting-row__slider-head">
                <label htmlFor="watch-depth-slider" className="setting-row__label">
                  Analysis depth
                </label>
                <span className="setting-row__val">Depth {watchAnalysisDepth}</span>
              </div>
              <input
                id="watch-depth-slider"
                type="range"
                className="range-input"
                min={MIN_WATCH_ANALYSIS_DEPTH}
                max={MAX_WATCH_ANALYSIS_DEPTH}
                step={1}
                value={watchAnalysisDepth}
                aria-valuetext={`Watch analysis depth ${watchAnalysisDepth}`}
                onChange={(event) =>
                  onWatchAnalysisDepthChange(Number(event.target.value))
                }
              />
              <div className="range-scale" aria-hidden="true">
                <span>{MIN_WATCH_ANALYSIS_DEPTH} Fast</span>
                <span>12 Default</span>
                <span>{MAX_WATCH_ANALYSIS_DEPTH} Deep</span>
              </div>
            </div>

            {watchCommentarySettings && onUpdateWatchCommentarySettings && (
              <>
                <div className="setting-row">
                  <label
                    htmlFor="settings-watch-commentary-voice-switch"
                    className="setting-row__label"
                  >
                    Commentary voice (Watch)
                  </label>
                  <button
                    id="settings-watch-commentary-voice-switch"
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
                  <span className="setting-row__label">
                    Say names in commentary
                  </span>
                  <div className="segmented segmented--three">
                    {(
                      [
                        ['name', 'Name'],
                        ['color', 'Color only'],
                        ['never', 'Never'],
                      ] as [SayNamesMode, string][]
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        id={`settings-say-names-${val}`}
                        type="button"
                        className={`segmented__btn ${
                          watchCommentarySettings.sayNamesMode === val
                            ? 'segmented__btn--active'
                            : ''
                        }`}
                        aria-pressed={
                          watchCommentarySettings.sayNamesMode === val
                        }
                        onClick={() =>
                          onUpdateWatchCommentarySettings({ sayNamesMode: val })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div id="settings-sec-draw-rules" className="settings-anchor">
        {/* Draw rules (Watch matches) */}
        {watchDrawRules && onWatchDrawRulesChange && (
          <div className="settings-section">
            <DrawRulesSettings
              settings={watchDrawRules}
              onChange={onWatchDrawRulesChange}
              idPrefix="settings-draw-rules"
            />
          </div>
        )}
      </div>

      <div id="settings-sec-puzzles" className="settings-anchor">
        {/* Puzzles Settings */}
        <PuzzleSettingsSection idPrefix="settings-puzzles" />
      </div>

      <div id="settings-sec-data" className="settings-anchor">
        {/* Data Export / Import */}
        <DataSettingsSection
          games={games}
          storageUsage={storageUsage}
          cacheCount={gemini.cacheCount}
          offlineReady={offlineReady}
          onClearCache={gemini.clearCache}
          onAfterImport={onAfterImport}
          onAfterResetSettings={onAfterResetSettings}
          onShowIntroAgain={onShowIntroAgain}
        />
      </div>

      <div id="settings-sec-diagnostics" className="settings-anchor">
        {/* Debug & Legend */}
        <div className="settings-section">
          <h3 className="settings-section__title">Diagnostics</h3>

          <ClassLegend />
        </div>
      </div>

      <div id="settings-sec-about" className="settings-anchor">
        {/* About & Attribution */}
        <div className="settings-section" aria-label="About calibrachess">
          <h3 className="settings-section__title">About</h3>
          <p className="puzzle-settings-info">
            Tactical puzzles are sourced from the{' '}
            <a
              href="https://database.lichess.org/#puzzles"
              target="_blank"
              rel="noreferrer"
              className="text-link"
            >
              Lichess Puzzle Database
            </a>
            , released under the Creative Commons CC0 1.0 Universal public domain
            dedication. Chess engine analysis runs locally in your browser using
            Stockfish WASM.
          </p>
          <PieceCredits />
        </div>
      </div>
    </div>
  );
}

export default CoachSettings;
