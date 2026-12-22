import { useState } from 'react';
import { useVoiceChannels } from '../../voice/voiceStore';
import type { CommentaryMode, WatchCommentarySettings } from '../../watch/commentary';
import type { SayNamesMode } from '../../watch/names';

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

interface WatchCommentaryHeaderProps {
  settings: WatchCommentarySettings;
  onUpdateSettings: (patch: Partial<WatchCommentarySettings>) => void;
}

/**
 * Watch commentary settings folded into one header row: the current mode
 * and voice state, and a button that opens the full controls in place.
 */
export function WatchCommentaryHeader({ settings, onUpdateSettings }: WatchCommentaryHeaderProps) {
  const { watchVoiceEnabled, setWatchVoiceEnabled } = useVoiceChannels();
  const [open, setOpen] = useState(false);
  const modeLabel = COMMENTARY_MODES.find((m) => m.value === settings.mode)?.label ?? 'Key moments';
  const summary =
    settings.mode === 'silent'
      ? 'Silent'
      : `${modeLabel} · Voice ${watchVoiceEnabled ? 'on' : 'off'}${settings.waitForCoach ? ' · Waits for coach' : ''}`;

  return (
    <section className="wcomm" aria-label="Commentary settings">
      <button
        id="watch-commentary-settings-toggle"
        type="button"
        className="wcomm__head"
        aria-expanded={open}
        aria-controls="watch-commentary-settings"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="wcomm__title">Commentary</span>
        <span className="wcomm__summary">{summary}</span>
        <svg className="wcomm__chev" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <div id="watch-commentary-settings" className="watch-commentary-controls wcomm__body" hidden={!open}>
          <div className="setting-row">
            <span className="setting-row__label">Commentary</span>
            <div className="segmented segmented--three">
              {COMMENTARY_MODES.map((opt) => (
                <button
                  key={opt.value}
                  id={`watch-commentary-${opt.value}`}
                  type="button"
                  className={`segmented__btn ${
                    settings.mode === opt.value
                      ? 'segmented__btn--active'
                      : ''
                  }`}
                  aria-pressed={settings.mode === opt.value}
                  onClick={() => onUpdateSettings({ mode: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {settings.mode !== 'silent' && (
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
                        settings.sayNamesMode === opt.value
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={settings.sayNamesMode === opt.value}
                      onClick={() =>
                        onUpdateSettings({ sayNamesMode: opt.value })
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
                  aria-checked={settings.waitForCoach}
                  className={`toggle-switch ${
                    settings.waitForCoach ? 'toggle-switch--on' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings({
                      waitForCoach: !settings.waitForCoach,
                    })
                  }
                >
                  <span className="toggle-switch__thumb" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
      </div>
    </section>
  );
}
