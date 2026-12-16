import { useEffect, useRef, useState } from 'react';
import type { CoachSettings } from '../coach/types';
import { getStrengthLabel } from '../engine/types';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import { useVoiceChannels } from '../voice/voiceStore';
import { Icon } from './Icons';

interface HeaderProps {
  statusMessage: string;
  statusTone: 'default' | 'check' | 'gameover' | 'checkmate';
  turn: 'w' | 'b';
  isGameOver: boolean;
  engineLoading: boolean;
  isEngineThinking: boolean;
  skillLevel: number;
  engineDisabled: boolean;
  onSkillChange: (level: number) => void;
  coachSettings: CoachSettings;
  onUpdateCoachSettings: (patch: Partial<CoachSettings>) => void;
  speechSupported: boolean;
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onBoardThemeChange: (boardTheme: BoardTheme) => void;
  onOpenShortcuts: () => void;
  onGoHome?: () => void;
  onOpenPuzzles?: () => void;
  onOpenEditor?: () => void;
}

export function Header({
  statusMessage,
  statusTone,
  turn,
  isGameOver,
  engineLoading,
  isEngineThinking,
  skillLevel,
  engineDisabled,
  onSkillChange,
  coachSettings,
  onUpdateCoachSettings,
  speechSupported,
  theme,
  boardTheme,
  onToggleTheme,
  onBoardThemeChange,
  onOpenShortcuts,
  onGoHome,
  onOpenPuzzles,
  onOpenEditor,
}: HeaderProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setPopoverOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPopoverOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [popoverOpen]);

  const strengthLabel = getStrengthLabel(skillLevel);
  const { playVoiceEnabled, setPlayVoiceEnabled, togglePlayVoice } =
    useVoiceChannels();

  const handleToggleVoice = () => {
    togglePlayVoice();
  };

  return (
    <header className="app-header">
      <div className="app-header__left">
        {onGoHome && (
          <button
            id="header-home-btn"
            type="button"
            className="header-btn header-btn--home"
            onClick={onGoHome}
            title="Return to Home screen"
          >
            <Icon name="home" size={14} />
            <span className="header-btn__label">Home</span>
          </button>
        )}
        {onOpenPuzzles && (
          <button
            id="header-puzzles-btn"
            type="button"
            className="header-btn"
            onClick={onOpenPuzzles}
            title="Practice tactical puzzles"
          >
            <Icon name="target" size={14} />
            <span className="header-btn__label">Puzzles</span>
          </button>
        )}
        {onOpenEditor && (
          <button
            id="header-editor-btn"
            type="button"
            className="header-btn"
            onClick={onOpenEditor}
            title="Set up a position (Board Editor)"
          >
            <Icon name="edit" size={14} />
            <span className="header-btn__label">Editor</span>
          </button>
        )}
        <h1 className="app-title">Chess Coach</h1>

        <div
          className={`status-chip status-chip--${statusTone}`}
          role="status"
          aria-live="polite"
        >
          {!isGameOver && (
            <span
              className={`turn-dot turn-dot--${turn}`}
              aria-hidden="true"
            />
          )}
          <span className="status-chip__text">{statusMessage}</span>
        </div>

        {engineLoading && (
          <span className="header-meta-pill" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>Loading engine</span>
          </span>
        )}

        {isEngineThinking && (
          <span className="header-meta-pill header-meta-pill--warn" role="status">
            <span className="thinking-dot" aria-hidden="true" />
            <span>Thinking</span>
          </span>
        )}
      </div>

      <div className="app-header__right">
        <button
          type="button"
          className={`header-btn ${
            coachSettings.enabled ? 'header-btn--active' : ''
          }`}
          aria-pressed={coachSettings.enabled}
          onClick={() =>
            onUpdateCoachSettings({ enabled: !coachSettings.enabled })
          }
          title={coachSettings.enabled ? 'Turn Coach OFF' : 'Turn Coach ON'}
        >
          <Icon name="coach" size={14} />
          <span className="header-btn__label">
            {coachSettings.enabled ? 'Coach ON' : 'Coach OFF'}
          </span>
        </button>

        <button
          type="button"
          className="header-btn header-btn--strength"
          aria-expanded={popoverOpen}
          onClick={() => setPopoverOpen((prev) => !prev)}
          title={`Engine strength: Level ${skillLevel} (${strengthLabel})`}
        >
          <Icon name="sliders" size={14} />
          <span className="header-btn__mono">Lvl {skillLevel}</span>
        </button>

        {speechSupported && (
          <button
            id="header-play-voice-btn"
            type="button"
            className={`header-icon-btn ${
              !playVoiceEnabled ? 'header-icon-btn--muted' : ''
            }`}
            aria-pressed={!playVoiceEnabled}
            aria-label={
              playVoiceEnabled
                ? 'Mute coach voice (Play)'
                : 'Unmute coach voice (Play)'
            }
            title={
              playVoiceEnabled
                ? 'Mute coach voice (M)'
                : 'Unmute coach voice (M)'
            }
            onClick={handleToggleVoice}
          >
            <Icon
              name={playVoiceEnabled ? 'volumeOn' : 'volumeOff'}
              size={15}
            />
          </button>
        )}

        <button
          id="header-shortcuts-btn"
          type="button"
          className="header-icon-btn"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          onClick={onOpenShortcuts}
        >
          <Icon name="help" size={15} />
        </button>

        <button
          type="button"
          className="header-icon-btn"
          aria-label={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          title={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          onClick={onToggleTheme}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
        </button>

        <div className="popover-anchor">
          <button
            ref={triggerRef}
            type="button"
            className={`header-icon-btn ${
              popoverOpen ? 'header-icon-btn--active' : ''
            }`}
            aria-label="Quick settings"
            aria-expanded={popoverOpen}
            aria-haspopup="dialog"
            title="Quick settings"
            onClick={() => setPopoverOpen((prev) => !prev)}
          >
            <Icon name="settings" size={15} />
          </button>

          {popoverOpen && (
            <div
              ref={popoverRef}
              className="quick-popover"
              role="dialog"
              aria-label="Quick settings"
            >
              <div className="quick-popover__head">
                <span className="quick-popover__title">Quick Settings</span>
                <button
                  type="button"
                  className="icon-close-btn"
                  aria-label="Close quick settings"
                  onClick={() => setPopoverOpen(false)}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>

              <div className="quick-popover__group">
                <div className="setting-row__slider-head">
                  <label
                    htmlFor="header-strength-slider"
                    className="setting-row__label"
                  >
                    Engine strength
                  </label>
                  <span className="setting-row__val">
                    {strengthLabel} · Lvl {skillLevel}
                  </span>
                </div>
                <input
                  id="header-strength-slider"
                  type="range"
                  className="range-input"
                  min={0}
                  max={20}
                  step={1}
                  value={skillLevel}
                  disabled={engineDisabled}
                  aria-valuetext={`Skill Level ${skillLevel}, ${strengthLabel}`}
                  onChange={(e) => onSkillChange(Number(e.target.value))}
                />
              </div>

              <div className="quick-popover__group">
                <div className="setting-row">
                  <span className="setting-row__label">Style</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.style === 'simple'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={coachSettings.style === 'simple'}
                      onClick={() => onUpdateCoachSettings({ style: 'simple' })}
                    >
                      Simple
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.style === 'detailed'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={coachSettings.style === 'detailed'}
                      onClick={() =>
                        onUpdateCoachSettings({ style: 'detailed' })
                      }
                    >
                      Detailed
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span className="setting-row__label">Reveal</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.revealMode === 'ask'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={coachSettings.revealMode === 'ask'}
                      onClick={() =>
                        onUpdateCoachSettings({ revealMode: 'ask' })
                      }
                    >
                      Ask first
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.revealMode === 'always'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={coachSettings.revealMode === 'always'}
                      onClick={() =>
                        onUpdateCoachSettings({ revealMode: 'always' })
                      }
                    >
                      Always
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span className="setting-row__label">Eval bar</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.evalBarStyle === 'green-red'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={coachSettings.evalBarStyle === 'green-red'}
                      onClick={() =>
                        onUpdateCoachSettings({ evalBarStyle: 'green-red' })
                      }
                    >
                      Green / Red
                    </button>
                    <button
                      type="button"
                      className={`segmented__btn ${
                        coachSettings.evalBarStyle === 'white-black'
                          ? 'segmented__btn--active'
                          : ''
                      }`}
                      aria-pressed={
                        coachSettings.evalBarStyle === 'white-black'
                      }
                      onClick={() =>
                        onUpdateCoachSettings({ evalBarStyle: 'white-black' })
                      }
                    >
                      W / B
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <span className="setting-row__label">Board</span>
                  <div className="segmented segmented--three">
                    {(['wood', 'green', 'slate'] as BoardTheme[]).map((bt) => (
                      <button
                        key={bt}
                        type="button"
                        className={`segmented__btn ${
                          boardTheme === bt ? 'segmented__btn--active' : ''
                        }`}
                        aria-pressed={boardTheme === bt}
                        onClick={() => onBoardThemeChange(bt)}
                      >
                        {bt[0].toUpperCase() + bt.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <label
                    htmlFor="popover-play-voice-switch"
                    className="setting-row__label"
                  >
                    Coach voice (Play)
                  </label>
                  <button
                    id="popover-play-voice-switch"
                    type="button"
                    role="switch"
                    aria-checked={playVoiceEnabled}
                    className={`toggle-switch ${
                      playVoiceEnabled ? 'toggle-switch--on' : ''
                    }`}
                    onClick={() => setPlayVoiceEnabled(!playVoiceEnabled)}
                  >
                    <span
                      className="toggle-switch__thumb"
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="setting-row">
                  <label
                    htmlFor="popover-board-bubble-switch"
                    className="setting-row__label"
                  >
                    Board speech bubble
                  </label>
                  <button
                    id="popover-board-bubble-switch"
                    type="button"
                    role="switch"
                    aria-checked={coachSettings.showBoardBubble}
                    className={`toggle-switch ${
                      coachSettings.showBoardBubble ? 'toggle-switch--on' : ''
                    }`}
                    onClick={() =>
                      onUpdateCoachSettings({
                        showBoardBubble: !coachSettings.showBoardBubble,
                      })
                    }
                  >
                    <span
                      className="toggle-switch__thumb"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
