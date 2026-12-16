import { toSpeakable } from './toSpeakable';
import type { VoiceChannel } from './voiceStore';

export const VOICE_RATE_MIN = 0.8;
export const VOICE_RATE_MAX = 1.8;
export const VOICE_RATE_DEFAULT = 1.15;
export const VOICE_CHUNK_MAX_CHARS = 180;

export interface SpeakCallbacks {
  /** Which independent voice channel this speech belongs to. */
  channel?: VoiceChannel;
  onStart?: () => void;
  onEnd?: (metrics?: { wpm: number | null; words: number; elapsedMs: number }) => void;
  onBoundary?: (event: SpeechSynthesisEvent) => void;
  onBlocked?: () => void;
  onError?: (errorCode: string) => void;
}

export interface SpeakerConfig {
  voiceName?: string | null;
  rate?: number;
  volume?: number;
  channel?: VoiceChannel;
}

export type ChannelEnabledChecker = (channel: VoiceChannel) => boolean;

export function clampVoiceRate(rate: number): number {
  if (!Number.isFinite(rate)) return VOICE_RATE_DEFAULT;
  return Math.max(VOICE_RATE_MIN, Math.min(VOICE_RATE_MAX, rate));
}

export function formatVoiceRate(rate: number): string {
  const rounded = Math.round(rate * 100) / 100;
  return Number.isInteger(rounded * 10)
    ? `${rounded.toFixed(1)}x`
    : `${rounded.toFixed(2)}x`;
}

/**
 * Groups sentences into chunks of up to ~180 characters without splitting in
 * the middle of a sentence (unless a single sentence itself exceeds the limit).
 * Joins short sentences cleanly so Web Speech avoids unnatural gaps between them.
 */
export function groupSentencesIntoChunks(
  text: string,
  maxChars: number = VOICE_CHUNK_MAX_CHARS,
): string[] {
  const cleaned = text
    .replace(/\.{2,}|…/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/([.!?])\s*\n{2,}/g, '$1 ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Only split a single oversized sentence (> maxChars) on clause boundaries
  const units: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= maxChars) {
      units.push(sentence);
      continue;
    }
    const parts = sentence
      .split(/(?<=[,;:])\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length <= 1) {
      units.push(sentence);
    } else {
      units.push(...parts);
    }
  }

  // Pack consecutive sentences into chunks up to maxChars
  const chunks: string[] = [];
  let current = '';

  for (const unit of units) {
    if (!current) {
      current = unit;
      continue;
    }
    if (current.length + 1 + unit.length <= maxChars) {
      current = `${current} ${unit}`;
    } else {
      chunks.push(current);
      current = unit;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

export class Speaker {
  private voiceName: string | null = null;
  private rate = VOICE_RATE_DEFAULT;
  private volume = 1.0;
  private speechId = 0;
  private speaking = false;
  private paused = false;
  private activeChannel: VoiceChannel | null = null;
  private channelChecker: ChannelEnabledChecker | null = null;
  private voiceListeners = new Set<() => void>();
  private boundVoicesChanged: (() => void) | null = null;

  constructor(channelChecker?: ChannelEnabledChecker) {
    this.channelChecker = channelChecker ?? null;
    if (this.isSupported()) {
      this.boundVoicesChanged = () => {
        for (const listener of this.voiceListeners) {
          listener();
        }
      };
      window.speechSynthesis.addEventListener(
        'voiceschanged',
        this.boundVoicesChanged,
      );
    }
  }

  public setChannelEnabledChecker(checker: ChannelEnabledChecker): void {
    this.channelChecker = checker;
  }

  public getActiveChannel(): VoiceChannel | null {
    return this.activeChannel;
  }

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.speechSynthesis !== 'undefined' &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  public getVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported()) {
      return [];
    }
    try {
      return window.speechSynthesis.getVoices();
    } catch {
      return [];
    }
  }

  /**
   * Keeps a local English voice as the default so playback works reliably offline
   * and starts without network latency.
   */
  public getDefaultVoice(): SpeechSynthesisVoice | null {
    const voices = this.getVoices();
    if (voices.length === 0) return null;

    const english = voices.filter((v) =>
      v.lang.toLowerCase().startsWith('en'),
    );
    const localEnglish = english.find((v) => v.localService);
    if (localEnglish) return localEnglish;
    if (english.length > 0) return english[0];
    const localAny = voices.find((v) => v.localService);
    return localAny ?? voices[0];
  }

  public onVoicesChanged(listener: () => void): () => void {
    this.voiceListeners.add(listener);
    return () => {
      this.voiceListeners.delete(listener);
    };
  }

  public configure(config: SpeakerConfig): void {
    if (config.voiceName !== undefined) {
      this.voiceName = config.voiceName;
    }
    if (config.rate !== undefined) {
      this.rate = clampVoiceRate(config.rate);
    }
    if (config.volume !== undefined) {
      this.volume = Math.max(0, Math.min(1, config.volume));
    }
  }

  public getRate(): number {
    return this.rate;
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public speak(
    text: string,
    callbacks: SpeakCallbacks = {},
    override?: SpeakerConfig,
  ): void {
    const channel = override?.channel ?? callbacks.channel;
    if (channel && this.channelChecker && !this.channelChecker(channel)) {
      callbacks.onEnd?.();
      return;
    }

    if (!this.isSupported()) {
      callbacks.onEnd?.();
      return;
    }

    if (override) {
      this.configure(override);
    }

    const speakable = toSpeakable(text);
    const chunks = groupSentencesIntoChunks(speakable, VOICE_CHUNK_MAX_CHARS);
    if (chunks.length === 0) {
      callbacks.onEnd?.();
      return;
    }

    const currentId = ++this.speechId;
    this.speaking = true;
    this.paused = false;
    this.activeChannel = channel ?? null;

    // Chrome bug workaround: cancel prior speech before queuing new utterances.
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }

    const voices = this.getVoices();
    const chosenVoice =
      (this.voiceName
        ? voices.find((v) => v.name === this.voiceName)
        : null) ?? this.getDefaultVoice();

    const totalWords = chunks
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;

    let started = false;
    let startedAt = 0;
    let finished = false;

    const finishOnce = (completedNormally: boolean) => {
      if (finished || this.speechId !== currentId) return;
      finished = true;
      this.speaking = false;
      this.paused = false;
      this.activeChannel = null;

      let wpm: number | null = null;
      const elapsedMs = startedAt > 0 ? Math.max(0, performance.now() - startedAt) : 0;
      if (completedNormally && totalWords >= 4 && elapsedMs >= 300) {
        wpm = Math.round((totalWords / (elapsedMs / 1000)) * 60);
      }

      callbacks.onEnd?.({ wpm, words: totalWords, elapsedMs });
    };

    // Queue all chunks with speechSynthesis.speak() at once so the browser
    // speech engine continues seamlessly without JS gaps between sentences.
    // Read this.rate when EVERY utterance is constructed.
    const lastIndex = chunks.length - 1;
    for (let i = 0; i < chunks.length; i += 1) {
      const utterance = new SpeechSynthesisUtterance(chunks[i]);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
      } else {
        utterance.lang = 'en-US';
      }
      utterance.rate = clampVoiceRate(this.rate);
      utterance.volume = this.volume;

      utterance.onstart = () => {
        if (this.speechId !== currentId) return;
        if (!started) {
          started = true;
          startedAt = performance.now();
          callbacks.onStart?.();
        }
      };

      utterance.onboundary = (event) => {
        if (this.speechId !== currentId) return;
        callbacks.onBoundary?.(event);
      };

      utterance.onend = () => {
        if (this.speechId !== currentId) return;
        if (i === lastIndex) {
          finishOnce(true);
        }
      };

      utterance.onerror = (event) => {
        if (this.speechId !== currentId) return;
        const errCode = (event as SpeechSynthesisErrorEvent).error;
        if (errCode === 'interrupted' || errCode === 'canceled') {
          return;
        }
        if (errCode === 'not-allowed') {
          callbacks.onBlocked?.();
        } else {
          callbacks.onError?.(errCode || 'unknown');
        }
        finishOnce(false);
      };

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finishOnce(false);
        return;
      }
    }
  }

  /**
   * Stops speech. When `channel` is passed, only stops speech that belongs
   * to that channel so muting or leaving one mode never interrupts the other.
   */
  public stop(channel?: VoiceChannel): void {
    if (
      channel &&
      this.activeChannel !== null &&
      this.activeChannel !== channel
    ) {
      return;
    }
    this.speechId += 1;
    this.speaking = false;
    this.paused = false;
    this.activeChannel = null;
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }

  public pause(): void {
    if (!this.isSupported() || !this.speaking) return;
    this.paused = true;
    try {
      window.speechSynthesis.pause();
    } catch {
      // Ignore
    }
  }

  public resume(): void {
    if (!this.isSupported() || !this.paused) return;
    this.paused = false;
    try {
      window.speechSynthesis.resume();
    } catch {
      // Ignore
    }
  }

  public destroy(): void {
    this.stop();
    if (this.isSupported() && this.boundVoicesChanged) {
      window.speechSynthesis.removeEventListener(
        'voiceschanged',
        this.boundVoicesChanged,
      );
      this.boundVoicesChanged = null;
    }
    this.voiceListeners.clear();
  }
}

export const sharedSpeaker = new Speaker();
