import type { SoundEffect } from './types';
import {
  DEFAULT_SOUND_SETTINGS,
  playSound,
  type SoundSettings,
} from '../utils/sounds';

export function playChessSound(
  effect: SoundEffect,
  muted: boolean,
  settings: SoundSettings = DEFAULT_SOUND_SETTINGS,
): void {
  playSound(effect, settings, muted);
}
