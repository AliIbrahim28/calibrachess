import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Speaker } from './speech';
import {
  getVoiceChannel,
  getVoiceChannelEnabled,
  isVoiceChannelAudible,
  LEGACY_VOICE_ENABLED_KEY,
  LEGACY_VOICE_MUTED_KEY,
  PLAY_VOICE_STORAGE_KEY,
  resetVoiceStoreForTests,
  setVoiceChannelEnabled,
  setVoiceChannelInBackground,
  subscribeVoiceChannels,
  toggleVoiceChannel,
  WATCH_VOICE_STORAGE_KEY,
} from './voiceStore';

class FakeUtterance {
  text: string;
  rate = 1;
  volume = 1;
  lang = '';
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onboundary: ((ev: unknown) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Independent voice channels store and Speaker per-channel mute', () => {
  let storage: Storage;
  let synthMock: {
    cancel: ReturnType<typeof vi.fn>;
    speak: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    getVoices: ReturnType<typeof vi.fn>;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };
  let prevWindow: unknown;
  let prevUtt: unknown;

  beforeEach(() => {
    storage = createMemoryStorage();
    const fakeVoices = [
      { name: 'Local English', lang: 'en-US', localService: true },
    ];
    synthMock = {
      cancel: vi.fn(),
      speak: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: vi.fn(() => fakeVoices),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    prevWindow = globalThis.window;
    prevUtt = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: storage,
        speechSynthesis: synthMock,
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      value: FakeUtterance,
      configurable: true,
      writable: true,
    });

    resetVoiceStoreForTests();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: prevWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      value: prevUtt,
      configurable: true,
      writable: true,
    });
  });

  it('defaults both play and watch channels to ON and keeps them strictly independent', () => {
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(true);

    // Muting play does not affect watch
    setVoiceChannelEnabled('play', false);
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(true);
    expect(storage.getItem(PLAY_VOICE_STORAGE_KEY)).toBe('false');
    expect(storage.getItem(WATCH_VOICE_STORAGE_KEY)).toBeNull();

    // Toggling watch mutes watch without touching play
    toggleVoiceChannel('watch');
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    expect(storage.getItem(WATCH_VOICE_STORAGE_KEY)).toBe('false');

    // Unmuting watch leaves play muted
    setVoiceChannelEnabled('watch', true);
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(true);

    // Unmuting play and muting watch verifies the symmetric direction
    setVoiceChannelEnabled('play', true);
    setVoiceChannelEnabled('watch', false);
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(false);

    // Both persist independently across reload
    resetVoiceStoreForTests();
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
  });

  it('notifies subscribers whenever either channel changes', () => {
    const listener = vi.fn();
    const unsub = subscribeVoiceChannels(listener);

    setVoiceChannelEnabled('play', false);
    expect(listener).toHaveBeenCalledTimes(1);

    setVoiceChannelEnabled('watch', false);
    expect(listener).toHaveBeenCalledTimes(2);

    // Setting same value does not spuriously emit
    setVoiceChannelEnabled('watch', false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsub();
    setVoiceChannelEnabled('play', true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('maps screen and review modes to their exact voice channel via getVoiceChannel()', () => {
    expect(getVoiceChannel('play')).toBe('play');
    expect(getVoiceChannel('coach')).toBe('play');
    expect(getVoiceChannel('review')).toBe('review');
    expect(getVoiceChannel('imported', 'w')).toBe('review');
    expect(getVoiceChannel('imported', 'neither')).toBe('review');
    expect(getVoiceChannel('watch')).toBe('watch');
  });

  it('Speaker.speak({ channel }) respects only the requested channel mute state', () => {
    const speaker = new Speaker();
    speaker.setChannelEnabledChecker(getVoiceChannelEnabled);

    // Only play is muted -> watch STILL speaks, play does NOTHING
    setVoiceChannelEnabled('play', false);
    setVoiceChannelEnabled('watch', true);

    const onPlayEnd = vi.fn();
    speaker.speak('Play warning text.', { channel: 'play', onEnd: onPlayEnd });
    expect(synthMock.speak).not.toHaveBeenCalled();
    expect(onPlayEnd).toHaveBeenCalledTimes(1);

    speaker.speak('Watch commentary text.', { channel: 'watch' });
    expect(synthMock.speak).toHaveBeenCalledTimes(1);
    expect(speaker.getActiveChannel()).toBe('watch');

    // Only watch is muted -> watch does NOTHING, play STILL speaks
    synthMock.speak.mockClear();
    setVoiceChannelEnabled('play', true);
    setVoiceChannelEnabled('watch', false);

    const onWatchEnd = vi.fn();
    speaker.speak('Watch commentary muted.', {
      channel: 'watch',
      onEnd: onWatchEnd,
    });
    expect(synthMock.speak).not.toHaveBeenCalled();
    expect(onWatchEnd).toHaveBeenCalledTimes(1);

    speaker.speak('Play coach speaks.', { channel: 'play' });
    expect(synthMock.speak).toHaveBeenCalledTimes(1);
    expect(speaker.getActiveChannel()).toBe('play');
  });

  it('leaving a screen calls stop(channel) which stops only that channel without changing settings', () => {
    const speaker = new Speaker();
    speaker.setChannelEnabledChecker(getVoiceChannelEnabled);

    // Start speaking on watch channel
    speaker.speak('White pushes e4.', { channel: 'watch' });
    expect(speaker.getActiveChannel()).toBe('watch');
    synthMock.cancel.mockClear();

    // Stopping 'play' must NOT cancel active 'watch' speech
    speaker.stop('play');
    expect(synthMock.cancel).not.toHaveBeenCalled();
    expect(speaker.getActiveChannel()).toBe('watch');
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(true);

    // Stopping 'watch' (e.g., leaving Watch screen) cancels 'watch' speech
    // and leaves both voice settings completely unchanged
    speaker.stop('watch');
    expect(synthMock.cancel).toHaveBeenCalledTimes(1);
    expect(speaker.getActiveChannel()).toBeNull();
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(getVoiceChannelEnabled('watch')).toBe(true);
  });

  it('migrates a standalone legacy single voice key into both new keys once and removes the old key', () => {
    storage.setItem(LEGACY_VOICE_ENABLED_KEY, 'false');
    resetVoiceStoreForTests();

    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    expect(storage.getItem(PLAY_VOICE_STORAGE_KEY)).toBe('false');
    expect(storage.getItem(WATCH_VOICE_STORAGE_KEY)).toBe('false');
    expect(storage.getItem(LEGACY_VOICE_ENABLED_KEY)).toBeNull();

    // Afterward, toggling watch back ON does not re-read or touch play
    setVoiceChannelEnabled('watch', true);
    resetVoiceStoreForTests();
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(true);
  });

  it('migrates legacy muted key and legacy coach-settings voiceEnabled field cleanly and strips old keys', () => {
    // Test legacy muted boolean key
    storage.setItem(LEGACY_VOICE_MUTED_KEY, 'true');
    resetVoiceStoreForTests();
    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    expect(storage.getItem(LEGACY_VOICE_MUTED_KEY)).toBeNull();

    // Test legacy chess-coach-settings-v1.voiceEnabled migration
    storage.clear();
    storage.setItem(
      'chess-coach-settings-v1',
      JSON.stringify({ enabled: true, voiceEnabled: false, style: 'simple' }),
    );
    resetVoiceStoreForTests();

    expect(getVoiceChannelEnabled('play')).toBe(false);
    expect(getVoiceChannelEnabled('watch')).toBe(false);
    expect(storage.getItem(PLAY_VOICE_STORAGE_KEY)).toBe('false');
    expect(storage.getItem(WATCH_VOICE_STORAGE_KEY)).toBe('false');

    const cleanedCoach = JSON.parse(
      storage.getItem('chess-coach-settings-v1') ?? '{}',
    ) as Record<string, unknown>;
    expect('voiceEnabled' in cleanedCoach).toBe(false);
    expect(cleanedCoach.style).toBe('simple');
  });
});

describe('background channels (Batch 4 bug 11)', () => {
  it('silences a channel kept behind another screen without changing its setting', () => {
    resetVoiceStoreForTests();
    expect(isVoiceChannelAudible('play')).toBe(true);
    setVoiceChannelInBackground('play', true);
    expect(isVoiceChannelAudible('play')).toBe(false);
    expect(getVoiceChannelEnabled('play')).toBe(true);
    expect(isVoiceChannelAudible('review')).toBe(true);
    setVoiceChannelInBackground('play', false);
    expect(isVoiceChannelAudible('play')).toBe(true);
  });
});
