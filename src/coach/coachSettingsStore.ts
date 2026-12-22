import { createSettingStore } from '../utils/settingStore';
import {
  COACH_SETTINGS_STORAGE_KEY,
  loadCoachSettings,
  saveCoachSettings,
  type CoachSettings,
} from './types';

const store = createSettingStore<CoachSettings>({
  key: COACH_SETTINGS_STORAGE_KEY,
  load: () => loadCoachSettings(),
  save: (settings) => saveCoachSettings(settings),
});

function updateCoachSettings(patch: Partial<CoachSettings>): void {
  store.update((current) => ({ ...current, ...patch }));
}

/** The coach settings, shared by Play, Review, Watch and Settings. */
export function useCoachSettings(): [CoachSettings, typeof updateCoachSettings] {
  return [store.use(), updateCoachSettings];
}
