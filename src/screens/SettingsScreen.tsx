import { useCallback, useState } from 'react';
import { useGeminiStatus } from '../ai/useGeminiStatus';
import {
  loadCoachSettings,
  saveCoachSettings,
  type CoachSettings as CoachSettingsType,
} from '../coach/types';
import CoachSettings from '../components/CoachSettings';
import { ScreenHeader } from '../components/ScreenHeader';
import { loadOpponentLevel, saveOpponentLevel } from '../game/opponentLevel';
import type { BoardTheme, UiTheme } from '../hooks/useAppearance';
import { useGameHistory } from '../hooks/useGameHistory';
import { useLessonPlayer } from '../hooks/useLessonPlayer';
import { useSoundSettings } from '../hooks/useSoundSettings';
import { getVoiceChannel } from '../voice/voiceStore';
import type { WatchCommentarySettings } from '../watch/commentary';
import type { WatchDrawRulesSettings } from '../watch/drawRules';
import { SETTINGS_SECTIONS } from './settingsSections';

interface SettingsScreenProps {
  theme: UiTheme;
  boardTheme: BoardTheme;
  onToggleTheme: () => void;
  onUpdateAppearance: (patch: { theme?: UiTheme; boardTheme?: BoardTheme }) => void;
  watchAnalysisDepth: number;
  onWatchAnalysisDepthChange: (depth: number) => void;
  watchDrawRules: WatchDrawRulesSettings;
  onWatchDrawRulesChange: (next: WatchDrawRulesSettings) => void;
  watchCommentarySettings: WatchCommentarySettings;
  onUpdateWatchCommentarySettings: (patch: Partial<WatchCommentarySettings>) => void;
  onGoHome: () => void;
  onOpenShortcuts: () => void;
  onShowWelcome: () => void;
  onGamesChanged: () => void;
}

/**
 * The one Settings screen (Batch 3 P6). Every setting in the app lives in
 * these sections; Play's game menu only keeps the few quick toggles.
 */
export function SettingsScreen({
  theme,
  boardTheme,
  onToggleTheme,
  onUpdateAppearance,
  watchAnalysisDepth,
  onWatchAnalysisDepthChange,
  watchDrawRules,
  onWatchDrawRulesChange,
  watchCommentarySettings,
  onUpdateWatchCommentarySettings,
  onGoHome,
  onOpenShortcuts,
  onShowWelcome,
  onGamesChanged,
}: SettingsScreenProps) {
  const [coachSettings, setCoachSettings] = useState<CoachSettingsType>(() =>
    loadCoachSettings(),
  );
  const [opponentLevel, setOpponentLevel] = useState(loadOpponentLevel);
  const { soundSettings, updateSoundSettings, toggleRankSound } = useSoundSettings();
  const gameHistory = useGameHistory();
  const gemini = useGeminiStatus();
  const lesson = useLessonPlayer(coachSettings, getVoiceChannel('play'));

  const updateCoachSettings = useCallback((patch: Partial<CoachSettingsType>) => {
    setCoachSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCoachSettings(next);
      return next;
    });
  }, []);

  const changeOpponentLevel = useCallback((level: number) => {
    const clamped = Math.max(0, Math.min(20, Math.round(level)));
    setOpponentLevel(clamped);
    saveOpponentLevel(clamped);
  }, []);

  const jumpTo = (id: string) => {
    const el = document.getElementById(`settings-sec-${id}`);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Scroll only the settings list; scrollIntoView would also scroll the
    // page frame and push the header out of view.
    const stage = el.closest<HTMLElement>('.settings-stage');
    if (stage) {
      const top =
        el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop - 16;
      stage.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
    }
    const heading = el.querySelector<HTMLElement>('.settings-section__title');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
  };

  return (
    <div className="app-shell settings-screen">
      <ScreenHeader
        onGoHome={onGoHome}
        statusMessage="Settings"
        isGameOver
        theme={theme}
        onToggleTheme={onToggleTheme}
        onOpenShortcuts={onOpenShortcuts}
      />
      <main className="settings-stage" aria-label="Settings">
        <nav className="settings-index" aria-label="Settings sections">
          <h1 className="settings-index__title">Settings</h1>
          <ul>
            {SETTINGS_SECTIONS.map((section) => (
              <li key={section.id}>
                <button type="button" onClick={() => jumpTo(section.id)}>
                  {section.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="settings-stage__body">
          <CoachSettings
            settings={coachSettings}
            speechSupported={lesson.speechSupported}
            voices={lesson.voices}
            measuredWpm={lesson.measuredWpm}
            isTestingSpeed={lesson.isTestingSpeed}
            skillLevel={opponentLevel}
            engineDisabled={false}
            onSkillChange={changeOpponentLevel}
            theme={theme}
            boardTheme={boardTheme}
            onThemeChange={(nextTheme) => onUpdateAppearance({ theme: nextTheme })}
            onBoardThemeChange={(nextBoardTheme) =>
              onUpdateAppearance({ boardTheme: nextBoardTheme })
            }
            isMasterMuted={soundSettings.muted}
            onToggleMasterMute={() => updateSoundSettings({ muted: !soundSettings.muted })}
            soundSettings={soundSettings}
            onUpdateSoundSettings={updateSoundSettings}
            onToggleRankSound={toggleRankSound}
            onUpdate={updateCoachSettings}
            onTestVoice={lesson.testVoice}
            gemini={gemini}
            games={gameHistory.games}
            storageUsage={gameHistory.storageUsage}
            offlineReady={gameHistory.offlineReady}
            watchAnalysisDepth={watchAnalysisDepth}
            onWatchAnalysisDepthChange={onWatchAnalysisDepthChange}
            watchDrawRules={watchDrawRules}
            onWatchDrawRulesChange={onWatchDrawRulesChange}
            watchCommentarySettings={watchCommentarySettings}
            onUpdateWatchCommentarySettings={onUpdateWatchCommentarySettings}
            onAfterImport={(mode) => {
              gameHistory.refreshFromStorage();
              onGamesChanged();
              if (mode === 'replace') window.location.reload();
            }}
            onAfterResetSettings={() => window.location.reload()}
            onShowIntroAgain={onShowWelcome}
          />
        </div>
      </main>
    </div>
  );
}

export default SettingsScreen;
