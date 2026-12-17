import type { AutoSpeakMode, CoachSettings } from '../coach/types';
import {
  formatVoiceRate,
  sharedSpeaker,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
} from '../voice/speech';
import { useVoiceChannels } from '../voice/voiceStore';
import { Select } from './ui/Select';

const SLOW_VOICE_WPM_THRESHOLD = 130;

interface VoiceSettingsProps {
  settings: CoachSettings;
  speechSupported: boolean;
  voices: SpeechSynthesisVoice[];
  measuredWpm: number | null;
  isTestingSpeed: boolean;
  onUpdate: (patch: Partial<CoachSettings>) => void;
  onTestVoice: () => void;
}

export function VoiceSettings({
  settings,
  speechSupported,
  voices,
  measuredWpm,
  isTestingSpeed,
  onUpdate,
  onTestVoice,
}: VoiceSettingsProps) {
  const {
    playVoiceEnabled,
    watchVoiceEnabled,
    reviewVoiceEnabled,
    puzzleVoiceEnabled,
    setPlayVoiceEnabled,
    setWatchVoiceEnabled,
    setReviewVoiceEnabled,
    setPuzzleVoiceEnabled,
  } = useVoiceChannels();

  const channelToggles = (
    <>
      <div className="setting-row">
        <label
          htmlFor="settings-play-voice-switch"
          className="setting-row__label"
        >
          Coach voice (Play)
        </label>
        <button
          id="settings-play-voice-switch"
          type="button"
          role="switch"
          aria-checked={playVoiceEnabled}
          className={`toggle-switch ${
            playVoiceEnabled ? 'toggle-switch--on' : ''
          }`}
          onClick={() => setPlayVoiceEnabled(!playVoiceEnabled)}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor="settings-commentary-voice-switch"
          className="setting-row__label"
        >
          Commentary voice (Watch)
        </label>
        <button
          id="settings-commentary-voice-switch"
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
        <label
          htmlFor="settings-review-voice-switch"
          className="setting-row__label"
        >
          Coach voice (Review)
        </label>
        <button
          id="settings-review-voice-switch"
          type="button"
          role="switch"
          aria-checked={reviewVoiceEnabled}
          className={`toggle-switch ${
            reviewVoiceEnabled ? 'toggle-switch--on' : ''
          }`}
          onClick={() => setReviewVoiceEnabled(!reviewVoiceEnabled)}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row">
        <label
          htmlFor="settings-puzzle-voice-switch"
          className="setting-row__label"
        >
          Coach voice (Puzzles)
        </label>
        <button
          id="settings-puzzle-voice-switch"
          type="button"
          role="switch"
          aria-checked={puzzleVoiceEnabled}
          className={`toggle-switch ${
            puzzleVoiceEnabled ? 'toggle-switch--on' : ''
          }`}
          onClick={() => setPuzzleVoiceEnabled(!puzzleVoiceEnabled)}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>
    </>
  );

  if (!speechSupported) {
    return (
      <div className="voice-settings">
        <p className="settings-notice" id="voice-unavailable-note" role="note">
          Voice isn't available in this browser, so the coach shows its words
          on screen instead.
        </p>
        {channelToggles}
        <div className="setting-row">
          <span className="setting-row__label">Auto-advance bubbles</span>
          <div className="segmented">
            <button
              type="button"
              className={`segmented__btn ${
                settings.autoAdvanceSilent ? 'segmented__btn--active' : ''
              }`}
              aria-pressed={settings.autoAdvanceSilent}
              onClick={() => onUpdate({ autoAdvanceSilent: true })}
            >
              ON
            </button>
            <button
              type="button"
              className={`segmented__btn ${
                !settings.autoAdvanceSilent ? 'segmented__btn--active' : ''
              }`}
              aria-pressed={!settings.autoAdvanceSilent}
              onClick={() => onUpdate({ autoAdvanceSilent: false })}
            >
              OFF
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleRateChange = (nextRate: number) => {
    // Apply immediately to sharedSpeaker so the very next utterance uses it
    sharedSpeaker.configure({ rate: nextRate });
    onUpdate({ voiceRate: nextRate, voiceRateCustomized: true });
  };

  const handleVoiceChange = (nextVoiceName: string | null) => {
    sharedSpeaker.configure({ voiceName: nextVoiceName });
    onUpdate({ voiceName: nextVoiceName });
  };

  const isSlowVoice =
    measuredWpm !== null && measuredWpm < SLOW_VOICE_WPM_THRESHOLD;

  return (
    <div className="voice-settings" aria-label="Voice narration settings">
      {channelToggles}

      {voices.length === 0 ? (
        <p className="voice-settings__notice">
          No voice available on this device. Bubbles will still work silently.
        </p>
      ) : (
        <div className="setting-row setting-row--stack">
          <label htmlFor="voice-picker" className="setting-row__label">
            Voice picker
          </label>
          <Select
            id="voice-picker"
            className="voice-select"
            value={settings.voiceName ?? ''}
            onChange={(event) =>
              handleVoiceChange(event.target.value ? event.target.value : null)
            }
          >
            <option value="">Auto (local English voice)</option>
            {voices.map((voice) => (
              <option key={`${voice.name}-${voice.lang}`} value={voice.name}>
                {voice.name} ({voice.lang})
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="setting-row setting-row--stack">
        <div className="setting-row__slider-head">
          <label htmlFor="voice-rate-slider" className="setting-row__label">
            Speed
          </label>
          <span id="voice-rate-value" className="setting-row__val">
            {formatVoiceRate(settings.voiceRate)}
          </span>
        </div>
        <input
          id="voice-rate-slider"
          type="range"
          className="range-input"
          min={VOICE_RATE_MIN}
          max={VOICE_RATE_MAX}
          step={0.05}
          value={settings.voiceRate}
          aria-valuetext={`${formatVoiceRate(settings.voiceRate)} speed`}
          onChange={(event) => handleRateChange(Number(event.target.value))}
        />
        <div className="range-scale" aria-hidden="true">
          <span>0.8x</span>
          <span>1.15x</span>
          <span>1.8x</span>
        </div>
      </div>

      <div className="voice-speed-test" role="status">
        <span className="voice-speed-test__metric">
          <strong>Speed test:</strong>{' '}
          {isTestingSpeed
            ? 'Measuring…'
            : measuredWpm !== null
              ? `${measuredWpm} wpm at ${formatVoiceRate(settings.voiceRate)}`
              : 'Press Test voice to measure wpm'}
        </span>
        {isSlowVoice && (
          <span className="voice-speed-test__hint">
            Increase speed or try another voice
          </span>
        )}
      </div>

      <div className="setting-row setting-row--stack">
        <div className="setting-row__slider-head">
          <label htmlFor="voice-volume-slider" className="setting-row__label">
            Volume
          </label>
          <span className="setting-row__val">
            {Math.round(settings.voiceVolume * 100)}%
          </span>
        </div>
        <input
          id="voice-volume-slider"
          type="range"
          className="range-input"
          min={0}
          max={1}
          step={0.1}
          value={settings.voiceVolume}
          onChange={(event) =>
            onUpdate({ voiceVolume: Number(event.target.value) })
          }
        />
      </div>

      <div className="setting-row setting-row--stack">
        <label htmlFor="auto-speak-select" className="setting-row__label">
          Auto-speak
        </label>
        <Select
          id="auto-speak-select"
          className="voice-select"
          value={settings.autoSpeak}
          onChange={(event) =>
            onUpdate({ autoSpeak: event.target.value as AutoSpeakMode })
          }
        >
          <option value="warnings">Warnings only</option>
          <option value="warnings-best">Warnings and best move</option>
          <option value="everything">Everything</option>
          <option value="manual">Manual only</option>
        </Select>
      </div>

      <div className="setting-row">
        <span className="setting-row__label">Auto-advance (silent)</span>
        <div className="segmented">
          <button
            type="button"
            className={`segmented__btn ${
              settings.autoAdvanceSilent ? 'segmented__btn--active' : ''
            }`}
            aria-pressed={settings.autoAdvanceSilent}
            onClick={() => onUpdate({ autoAdvanceSilent: true })}
          >
            ON
          </button>
          <button
            type="button"
            className={`segmented__btn ${
              !settings.autoAdvanceSilent ? 'segmented__btn--active' : ''
            }`}
            aria-pressed={!settings.autoAdvanceSilent}
            onClick={() => onUpdate({ autoAdvanceSilent: false })}
          >
            OFF
          </button>
        </div>
      </div>

      <div className="voice-settings__actions">
        <button
          id="voice-test-btn"
          type="button"
          className="btn btn--sm"
          disabled={voices.length === 0}
          onClick={onTestVoice}
        >
          Test voice
        </button>
      </div>
    </div>
  );
}
