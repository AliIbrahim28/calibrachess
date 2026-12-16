import { useCallback, useEffect, useRef, useState } from 'react';
import type { LessonStep } from '../coach/lessons';
import type { CoachSettings } from '../coach/types';
import { sharedSpeaker } from '../voice/speech';
import {
  getVoiceChannelEnabled,
  useVoiceChannels,
  type VoiceChannel,
} from '../voice/voiceStore';

export type LessonPlayerStatus = 'idle' | 'playing' | 'paused' | 'finished';

const POST_SPEECH_DELAY_MS = 200;
const SILENT_MS_PER_WORD = 250;
const SILENT_BASE_MS = 800;

function estimateReadingMs(step: LessonStep): number {
  const words = step.text.trim().split(/\s+/).filter(Boolean).length;
  const maxSilentMs = words * SILENT_MS_PER_WORD + SILENT_BASE_MS;
  if (step.duration && step.duration > 0) {
    return Math.min(step.duration, maxSilentMs);
  }
  return maxSilentMs;
}

export interface UseLessonPlayerResult {
  status: LessonPlayerStatus;
  steps: LessonStep[];
  stepIndex: number;
  currentStep: LessonStep | null;
  transcript: LessonStep[];
  isSpeaking: boolean;
  speechSupported: boolean;
  voices: SpeechSynthesisVoice[];
  hasVoices: boolean;
  speechBlocked: boolean;
  measuredWpm: number | null;
  isTestingSpeed: boolean;
  dismissSpeechBlocked: () => void;
  play: (
    nextSteps: LessonStep[],
    options?: { speak?: boolean; channel?: VoiceChannel },
  ) => void;
  updateStepsText: (nextSteps: LessonStep[]) => void;
  pause: () => void;
  resume: () => void;
  togglePlayPause: () => void;
  next: () => void;
  prev: () => void;
  goToStep: (index: number) => void;
  replay: () => void;
  skip: () => void;
  stopSpeech: () => void;
  testVoice: () => void;
}

export function useLessonPlayer(
  settings: CoachSettings,
  channel: VoiceChannel = 'play',
): UseLessonPlayerResult {
  const {
    playVoiceEnabled,
    watchVoiceEnabled,
    reviewVoiceEnabled,
    puzzleVoiceEnabled,
  } = useVoiceChannels();
  const channelVoiceEnabled =
    channel === 'puzzle'
      ? puzzleVoiceEnabled
      : channel === 'review'
        ? reviewVoiceEnabled
        : channel === 'watch'
          ? watchVoiceEnabled
          : playVoiceEnabled;
  const speechSupported = sharedSpeaker.isSupported();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    sharedSpeaker.getVoices(),
  );
  const [status, setStatus] = useState<LessonPlayerStatus>('idle');
  const [steps, setSteps] = useState<LessonStep[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [transcript, setTranscript] = useState<LessonStep[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechBlocked, setSpeechBlocked] = useState(false);
  const [measuredWpm, setMeasuredWpm] = useState<number | null>(null);
  const [isTestingSpeed, setIsTestingSpeed] = useState(false);
  const [speakCurrentRun, setSpeakCurrentRun] = useState(true);
  const [sessionVersion, setSessionVersion] = useState(0);

  const timerRef = useRef<number | null>(null);
  const runIdRef = useRef(0);
  const stepsRef = useRef(steps);
  const settingsRef = useRef(settings);
  const channelRef = useRef(channel);
  const runChannelRef = useRef<VoiceChannel>(channel);

  useEffect(() => {
    channelRef.current = channel;
    runChannelRef.current = channel;
  }, [channel]);

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  useEffect(() => {
    settingsRef.current = settings;
    sharedSpeaker.configure({
      voiceName: settings.voiceName,
      rate: settings.voiceRate,
      volume: settings.voiceVolume,
    });
  }, [settings]);

  // Listen for asynchronous Web Speech voiceschanged event
  useEffect(() => {
    if (!speechSupported) return;
    const unsubscribe = sharedSpeaker.onVoicesChanged(() => {
      setVoices(sharedSpeaker.getVoices());
    });
    return unsubscribe;
  }, [speechSupported]);

  const clearAdvanceTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopSpeech = useCallback(() => {
    sharedSpeaker.stop(channelRef.current);
    setIsSpeaking(false);
  }, []);

  // Immediately stop this channel's speech if muted mid-sentence (keep bubbles working!).
  // Never changes any setting and never stops the other channel.
  useEffect(() => {
    if (!channelVoiceEnabled) {
      sharedSpeaker.stop(channel);
    }
  }, [channel, channelVoiceEnabled]);

  // Cleanup on unmount (leaving screen): cancel ONLY this channel's speech, never alter settings.
  useEffect(() => {
    return () => {
      clearAdvanceTimer();
      sharedSpeaker.stop(channelRef.current);
    };
  }, [clearAdvanceTimer]);

  const hasVoices = voices.length > 0;
  const activeStep =
    (status === 'playing' || status === 'paused') &&
    stepIndex >= 0 &&
    stepIndex < steps.length
      ? steps[stepIndex]
      : null;

  // Drive step narration / auto-advance when playing
  useEffect(() => {
    clearAdvanceTimer();

    if (status !== 'playing') {
      return;
    }

    const step = stepsRef.current[stepIndex];
    if (!step) {
      return;
    }

    const currentRunId = ++runIdRef.current;

    const advanceToNext = () => {
      if (runIdRef.current !== currentRunId) return;
      if (stepIndex + 1 < stepsRef.current.length) {
        setStepIndex((idx) => idx + 1);
      } else {
        setStatus('finished');
        setIsSpeaking(false);
      }
    };

    const activeChannel = runChannelRef.current;
    const canSpeak =
      speakCurrentRun &&
      getVoiceChannelEnabled(activeChannel) &&
      speechSupported &&
      voices.length > 0;

    if (canSpeak) {
      sharedSpeaker.speak(
        step.text,
        {
          channel: activeChannel,
          onStart: () => {
            if (runIdRef.current !== currentRunId) return;
            setIsSpeaking(true);
            setSpeechBlocked(false);
          },
          onBlocked: () => {
            if (runIdRef.current !== currentRunId) return;
            setSpeechBlocked(true);
            setIsSpeaking(false);
          },
          onEnd: (metrics) => {
            if (runIdRef.current !== currentRunId) return;
            setIsSpeaking(false);
            if (metrics?.wpm) {
              setMeasuredWpm(metrics.wpm);
            }
            clearAdvanceTimer();
            timerRef.current = window.setTimeout(
              advanceToNext,
              POST_SPEECH_DELAY_MS,
            );
          },
        },
        {
          channel: activeChannel,
          voiceName: settingsRef.current.voiceName,
          rate: settingsRef.current.voiceRate,
          volume: settingsRef.current.voiceVolume,
        },
      );

      // Fallback timer in case a browser silently drops speechSynthesis onend
      const maxSpeechMs = Math.max(8000, estimateReadingMs(step) * 2.5);
      timerRef.current = window.setTimeout(() => {
        if (runIdRef.current !== currentRunId) return;
        sharedSpeaker.stop(activeChannel);
        setIsSpeaking(false);
        advanceToNext();
      }, maxSpeechMs);

      return () => {
        runIdRef.current += 1;
        clearAdvanceTimer();
        sharedSpeaker.stop(activeChannel);
      };
    }

    // Silent mode (Channel voice OFF, unsupported, no voices, or visual-only run)
    if (settings.autoAdvanceSilent) {
      const waitMs = estimateReadingMs(step);
      timerRef.current = window.setTimeout(advanceToNext, waitMs);
    }

    return () => {
      runIdRef.current += 1;
      clearAdvanceTimer();
    };
  }, [
    clearAdvanceTimer,
    sessionVersion,
    settings.autoAdvanceSilent,
    speakCurrentRun,
    speechSupported,
    status,
    stepIndex,
    voices.length,
  ]);

  const play = useCallback(
    (
      nextSteps: LessonStep[],
      options?: { speak?: boolean; channel?: VoiceChannel },
    ) => {
      clearAdvanceTimer();
      sharedSpeaker.stop(runChannelRef.current);
      setIsSpeaking(false);

      const nextChannel = options?.channel ?? channelRef.current;
      runChannelRef.current = nextChannel;

      if (nextSteps.length === 0) {
        stepsRef.current = [];
        setSteps([]);
        setStatus('idle');
        setStepIndex(0);
        return;
      }

      stepsRef.current = nextSteps;
      setSpeakCurrentRun(
        options?.speak ?? getVoiceChannelEnabled(nextChannel),
      );
      setSteps(nextSteps);
      setTranscript(nextSteps);
      setStepIndex(0);
      setStatus('playing');
      setSessionVersion((v) => v + 1);
    },
    [clearAdvanceTimer],
  );

  const updateStepsText = useCallback((nextSteps: LessonStep[]) => {
    if (nextSteps.length === 0) return;
    stepsRef.current = nextSteps;
    setSteps(nextSteps);
    setTranscript(nextSteps);
  }, []);

  const pause = useCallback(() => {
    if (status !== 'playing') return;
    clearAdvanceTimer();
    sharedSpeaker.pause();
    setStatus('paused');
  }, [clearAdvanceTimer, status]);

  const resume = useCallback(() => {
    if (status !== 'paused') return;
    setStatus('playing');
    if (getVoiceChannelEnabled(channelRef.current) && sharedSpeaker.isPaused()) {
      sharedSpeaker.resume();
    }
  }, [status]);

  const togglePlayPause = useCallback(() => {
    if (status === 'playing') {
      pause();
    } else if (status === 'paused') {
      resume();
    } else if (status === 'finished' && steps.length > 0) {
      setStepIndex(0);
      setStatus('playing');
    }
  }, [pause, resume, status, steps.length]);

  const next = useCallback(() => {
    clearAdvanceTimer();
    sharedSpeaker.stop(channelRef.current);
    setIsSpeaking(false);
    if (steps.length === 0) return;

    if (stepIndex + 1 < steps.length) {
      setStepIndex(stepIndex + 1);
      if (status !== 'paused') {
        setStatus('playing');
      }
    } else {
      setStatus('finished');
    }
  }, [clearAdvanceTimer, status, stepIndex, steps.length]);

  const prev = useCallback(() => {
    clearAdvanceTimer();
    sharedSpeaker.stop(channelRef.current);
    setIsSpeaking(false);
    if (steps.length === 0) return;

    if (status === 'finished') {
      setStepIndex(Math.max(0, steps.length - 1));
      setStatus('playing');
      return;
    }

    setStepIndex(Math.max(0, stepIndex - 1));
    if (status !== 'paused') {
      setStatus('playing');
    }
  }, [clearAdvanceTimer, status, stepIndex, steps.length]);

  const goToStep = useCallback(
    (index: number) => {
      if (index < 0 || index >= steps.length) return;
      clearAdvanceTimer();
      sharedSpeaker.stop(channelRef.current);
      setIsSpeaking(false);
      setStepIndex(index);
      setStatus('playing');
    },
    [clearAdvanceTimer, steps.length],
  );

  const replay = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    clearAdvanceTimer();
    sharedSpeaker.stop(channelRef.current);
    setIsSpeaking(false);
    setSpeakCurrentRun(getVoiceChannelEnabled(channelRef.current));
    setStepIndex(0);
    setStatus('playing');
    setSessionVersion((v) => v + 1);
  }, [clearAdvanceTimer]);

  const skip = useCallback(() => {
    runIdRef.current += 1;
    clearAdvanceTimer();
    sharedSpeaker.stop(channelRef.current);
    setIsSpeaking(false);
    setStatus('idle');
  }, [clearAdvanceTimer]);

  const dismissSpeechBlocked = useCallback(() => {
    setSpeechBlocked(false);
  }, []);

  const testVoice = useCallback(() => {
    if (!speechSupported) return;
    setSpeechBlocked(false);
    setIsTestingSpeed(true);
    const currentConfig = {
      voiceName: settingsRef.current.voiceName,
      rate: settingsRef.current.voiceRate,
      volume: settingsRef.current.voiceVolume,
    };
    sharedSpeaker.configure(currentConfig);
    sharedSpeaker.speak(
      'Try Nf3 to control e4 and prepare O-O. Your position stays balanced around +0.4.',
      {
        onStart: () => setIsSpeaking(true),
        onBlocked: () => {
          setSpeechBlocked(true);
          setIsSpeaking(false);
          setIsTestingSpeed(false);
        },
        onEnd: (metrics) => {
          setIsSpeaking(false);
          setIsTestingSpeed(false);
          if (metrics?.wpm) {
            setMeasuredWpm(metrics.wpm);
          }
        },
      },
      currentConfig,
    );
  }, [speechSupported]);

  return {
    status,
    steps,
    stepIndex,
    currentStep: activeStep,
    transcript,
    isSpeaking: channelVoiceEnabled && isSpeaking,
    speechSupported,
    voices,
    hasVoices,
    speechBlocked,
    measuredWpm,
    isTestingSpeed,
    dismissSpeechBlocked,
    play,
    updateStepsText,
    pause,
    resume,
    togglePlayPause,
    next,
    prev,
    goToStep,
    replay,
    skip,
    stopSpeech,
    testVoice,
  };
}
