import type { MoveClass } from '../analysis/types';

export type BoardSoundEvent = 'move' | 'capture' | 'castle';
export type GameEventSound = 'check' | 'win' | 'loss' | 'draw';
export type AnySoundEvent = BoardSoundEvent | GameEventSound | MoveClass;

export type RankSoundSettings = Record<MoveClass, boolean>;

export interface SoundSettings {
  moveAndCapture: boolean;
  check: boolean;
  gameOver: boolean;
  moveRanks: boolean;
  ranks: RankSoundSettings;
  /** Master volume, 0..1. */
  volume: number;
  /** Master mute, saved across visits (Batch 3 P5). */
  muted: boolean;
}

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  moveAndCapture: true,
  check: true,
  gameOver: true,
  moveRanks: true,
  // Chimes only for coach moments: brilliant, great, mistake, blunder.
  ranks: {
    brilliant: true,
    great: true,
    best: false,
    excellent: false,
    good: false,
    inaccuracy: false,
    mistake: true,
    blunder: true,
  },
  volume: 0.6,
  muted: false,
};

let masterGain: GainNode | null = null;
let masterGainCtx: AudioContext | null = null;
let currentVolume = DEFAULT_SOUND_SETTINGS.volume;

/** All sounds go through one gain node so the saved volume applies to every sound. */
function output(ctx: AudioContext): AudioNode {
  try {
    if (!masterGain || masterGainCtx !== ctx) {
      masterGain = ctx.createGain();
      masterGain.connect(ctx.destination);
      masterGainCtx = ctx;
    }
    masterGain.gain.setValueAtTime(currentVolume, ctx.currentTime);
    return masterGain;
  } catch {
    return ctx.destination;
  }
}

export const RANK_SOUND_DELAY_MS = 120;

let audioContext: AudioContext | null = null;
let unlockBound = false;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

export function bindAudioUnlockGesture(): void {
  if (typeof window === 'undefined' || unlockBound) {
    return;
  }
  unlockBound = true;

  const unlock = () => {
    try {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          // Ignore blocked resume attempts
        });
      }
    } catch {
      // Never throw if AudioContext is unavailable
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function getAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    return null;
  }

  try {
    if (!audioContext) {
      audioContext = new AudioCtx();
    }
    if (audioContext.state === 'suspended') {
      void audioContext.resume().catch(() => {
        // Ignore autoplay resume rejection outside a user gesture
      });
    }
    return audioContext;
  } catch {
    return null;
  }
}

export function isSoundEnabledForEvent(
  event: AnySoundEvent,
  settings: SoundSettings,
  masterMuted: boolean,
): boolean {
  if (masterMuted || settings.muted) {
    return false;
  }

  if (event === 'move' || event === 'capture' || event === 'castle') {
    return settings.moveAndCapture;
  }

  if (event === 'check') {
    return settings.check;
  }

  if (event === 'win' || event === 'loss' || event === 'draw') {
    return settings.gameOver;
  }

  // Move classification rank sound
  if (!settings.moveRanks) {
    return false;
  }
  return settings.ranks[event];
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (frameCount * 0.35));
  }
  return buffer;
}

function playWoodClick(
  ctx: AudioContext,
  startAt: number,
  options: {
    baseFreq: number;
    endFreq: number;
    filterFreq: number;
    gain: number;
    duration: number;
  },
): void {
  const osc = ctx.createOscillator();
  const oscGain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(options.baseFreq, startAt);
  osc.frequency.exponentialRampToValueAtTime(
    options.endFreq,
    startAt + options.duration,
  );

  oscGain.gain.setValueAtTime(options.gain, startAt);
  oscGain.gain.exponentialRampToValueAtTime(0.001, startAt + options.duration);

  osc.connect(oscGain);
  oscGain.connect(output(ctx));
  osc.start(startAt);
  osc.stop(startAt + options.duration + 0.01);

  const noise = ctx.createBufferSource();
  noise.buffer = createNoiseBuffer(ctx, options.duration * 0.7);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(options.filterFreq, startAt);
  filter.Q.setValueAtTime(1.8, startAt);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(options.gain * 0.72, startAt);
  noiseGain.gain.exponentialRampToValueAtTime(
    0.001,
    startAt + options.duration * 0.7,
  );

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(output(ctx));
  noise.start(startAt);
  noise.stop(startAt + options.duration * 0.75);
}

function playTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    freq: number;
    endFreq?: number;
    startAt: number;
    duration: number;
    gain: number;
    attack?: number;
    lowpassFreq?: number;
  },
): void {
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  osc.type = options.type;
  osc.frequency.setValueAtTime(options.freq, options.startAt);
  if (options.endFreq && options.endFreq !== options.freq) {
    osc.frequency.exponentialRampToValueAtTime(
      options.endFreq,
      options.startAt + options.duration,
    );
  }

  const attack = options.attack ?? 0.012;
  gainNode.gain.setValueAtTime(0.0008, options.startAt);
  gainNode.gain.linearRampToValueAtTime(
    options.gain,
    options.startAt + attack,
  );
  gainNode.gain.exponentialRampToValueAtTime(
    0.0008,
    options.startAt + options.duration,
  );

  if (options.lowpassFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(options.lowpassFreq, options.startAt);
    osc.connect(filter);
    filter.connect(gainNode);
  } else {
    osc.connect(gainNode);
  }

  gainNode.connect(output(ctx));
  osc.start(options.startAt);
  osc.stop(options.startAt + options.duration + 0.02);
}

function synthesizeEvent(ctx: AudioContext, event: AnySoundEvent): void {
  const now = ctx.currentTime;

  switch (event) {
    case 'move':
      playWoodClick(ctx, now, {
        baseFreq: 185,
        endFreq: 85,
        filterFreq: 950,
        gain: 0.2,
        duration: 0.065,
      });
      return;

    case 'capture':
      // Lower and heavier than a move: two thuds close together.
      playWoodClick(ctx, now, {
        baseFreq: 130,
        endFreq: 58,
        filterFreq: 720,
        gain: 0.26,
        duration: 0.09,
      });
      playWoodClick(ctx, now + 0.026, {
        baseFreq: 96,
        endFreq: 48,
        filterFreq: 560,
        gain: 0.18,
        duration: 0.08,
      });
      return;

    case 'castle':
      // King then rook: two light clicks a beat apart.
      playWoodClick(ctx, now, {
        baseFreq: 185,
        endFreq: 85,
        filterFreq: 950,
        gain: 0.18,
        duration: 0.06,
      });
      playWoodClick(ctx, now + 0.09, {
        baseFreq: 165,
        endFreq: 78,
        filterFreq: 880,
        gain: 0.16,
        duration: 0.06,
      });
      return;

    case 'check':
      // Sharp, urgent two-tone alert ping
      playTone(ctx, {
        type: 'triangle',
        freq: 880,
        startAt: now,
        duration: 0.1,
        gain: 0.14,
        attack: 0.006,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 1318.5,
        startAt: now + 0.075,
        duration: 0.19,
        gain: 0.14,
        attack: 0.006,
      });
      return;

    case 'win':
      // Warm, resolved ascending major chord (C5 - E5 - G5 - C6)
      playTone(ctx, {
        type: 'triangle',
        freq: 523.25,
        startAt: now,
        duration: 0.42,
        gain: 0.11,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 659.25,
        startAt: now + 0.085,
        duration: 0.46,
        gain: 0.11,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 783.99,
        startAt: now + 0.17,
        duration: 0.5,
        gain: 0.11,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 1046.5,
        startAt: now + 0.26,
        duration: 0.55,
        gain: 0.1,
      });
      return;

    case 'loss':
      // Solemn descending minor cadence resolving into low A-minor triad
      playTone(ctx, {
        type: 'triangle',
        freq: 329.63,
        startAt: now,
        duration: 0.22,
        gain: 0.12,
        lowpassFreq: 950,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 293.66,
        startAt: now + 0.16,
        duration: 0.24,
        gain: 0.12,
        lowpassFreq: 880,
      });
      // Final minor chord (A2 + C3 + E3)
      playTone(ctx, {
        type: 'triangle',
        freq: 110.0,
        startAt: now + 0.34,
        duration: 0.65,
        gain: 0.12,
        lowpassFreq: 680,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 130.81,
        startAt: now + 0.34,
        duration: 0.62,
        gain: 0.09,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 164.81,
        startAt: now + 0.34,
        duration: 0.6,
        gain: 0.09,
        lowpassFreq: 720,
      });
      return;

    case 'draw':
      // Neutral, soft two-note settle tone (G4 -> D4)
      playTone(ctx, {
        type: 'sine',
        freq: 392.0,
        startAt: now,
        duration: 0.22,
        gain: 0.11,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 293.66,
        startAt: now + 0.15,
        duration: 0.34,
        gain: 0.1,
      });
      return;

    case 'brilliant':
      // The great chime, taken up to a held high note
      [783.99, 987.77, 1174.66, 1567.98].forEach((freq, i) => {
        playTone(ctx, {
          type: i === 3 ? 'triangle' : 'sine',
          freq,
          startAt: now + i * 0.07,
          duration: i === 3 ? 0.42 : 0.14,
          gain: 0.1,
          attack: 0.006,
        });
      });
      return;

    case 'great':
      // Bright sparkling three-note ascending chime
      playTone(ctx, {
        type: 'sine',
        freq: 783.99,
        startAt: now,
        duration: 0.13,
        gain: 0.1,
        attack: 0.006,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 987.77,
        startAt: now + 0.065,
        duration: 0.15,
        gain: 0.11,
        attack: 0.006,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 1174.66,
        startAt: now + 0.13,
        duration: 0.26,
        gain: 0.1,
        attack: 0.006,
      });
      return;

    case 'best':
    case 'excellent':
      // Bright, crisp two-note ascending chime
      playTone(ctx, {
        type: 'sine',
        freq: 659.25,
        startAt: now,
        duration: 0.13,
        gain: 0.11,
        attack: 0.006,
      });
      playTone(ctx, {
        type: 'sine',
        freq: 880.0,
        startAt: now + 0.075,
        duration: 0.22,
        gain: 0.11,
        attack: 0.006,
      });
      return;

    case 'good':
      // Soft, warm single-note confirmation
      playTone(ctx, {
        type: 'sine',
        freq: 587.33,
        startAt: now,
        duration: 0.17,
        gain: 0.1,
        attack: 0.01,
      });
      return;

    case 'inaccuracy':
      // Subtle, muted flat nudge tone
      playTone(ctx, {
        type: 'triangle',
        freq: 293.66,
        endFreq: 277.18,
        startAt: now,
        duration: 0.19,
        gain: 0.1,
        lowpassFreq: 750,
      });
      return;

    case 'mistake':
      // Low, dull two-note downward thud
      playTone(ctx, {
        type: 'triangle',
        freq: 220.0,
        endFreq: 196.0,
        startAt: now,
        duration: 0.13,
        gain: 0.13,
        lowpassFreq: 620,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 174.61,
        endFreq: 146.83,
        startAt: now + 0.1,
        duration: 0.2,
        gain: 0.14,
        lowpassFreq: 540,
      });
      return;

    case 'blunder':
      // Low dissonant double-drop buzz (clear, not harsh)
      playTone(ctx, {
        type: 'sawtooth',
        freq: 174.61,
        endFreq: 155.56,
        startAt: now,
        duration: 0.14,
        gain: 0.075,
        lowpassFreq: 480,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 123.47,
        startAt: now,
        duration: 0.14,
        gain: 0.09,
        lowpassFreq: 450,
      });
      playTone(ctx, {
        type: 'sawtooth',
        freq: 146.83,
        endFreq: 116.54,
        startAt: now + 0.13,
        duration: 0.24,
        gain: 0.085,
        lowpassFreq: 440,
      });
      playTone(ctx, {
        type: 'triangle',
        freq: 103.83,
        endFreq: 92.5,
        startAt: now + 0.13,
        duration: 0.25,
        gain: 0.1,
        lowpassFreq: 420,
      });
      return;
  }
}

export function playSound(
  event: AnySoundEvent,
  settings: SoundSettings,
  masterMuted: boolean,
): boolean {
  if (!isSoundEnabledForEvent(event, settings, masterMuted)) {
    return false;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    return false;
  }

  currentVolume = Math.min(1, Math.max(0, settings.volume ?? DEFAULT_SOUND_SETTINGS.volume));
  try {
    synthesizeEvent(ctx, event);
    return true;
  } catch {
    return false;
  }
}
