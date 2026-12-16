import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { LessonStep } from '../coach/lessons';
import type { CoachSettings, ReviewPacing } from '../coach/types';
import { sharedSpeaker } from '../voice/speech';
import {
  getReviewVoiceChannel,
  getVoiceChannelEnabled,
  useVoiceChannels,
  type VoiceChannel,
} from '../voice/voiceStore';
import type { WalkthroughStep } from './walkthrough';
import {
  deriveWalkthroughStatus,
  getActiveWalkthroughLessonStep,
  getActiveWalkthroughStep,
  INITIAL_WALKTHROUGH_STATE,
  walkthroughReducer,
  type WalkthroughPlayback,
  type WalkthroughStatus,
} from './walkthroughState';

export type { WalkthroughPlayback, WalkthroughStatus };
export type WalkthroughSpeedMultiplier = 0.5 | 1 | 1.5 | 2;
export type ReviewVoiceStatus = 'ready' | 'muted' | 'blocked' | 'unavailable';

const POST_SPEECH_GAP_MS = 200;
const SILENT_MS_PER_WORD = 250;
const SILENT_BASE_MS = 800;
const SILENT_MAX_MS = 5200;

export interface UseWalkthroughParams {
  steps: WalkthroughStep[];
  /** Always defaults to the dedicated independent `'review'` voice channel. */
  voiceChannel?: VoiceChannel;
  coachSettings: CoachSettings;
  pacing: ReviewPacing;
  onSyncPly: (ply: number) => void;
}

export interface UseWalkthroughResult {
  playback: WalkthroughPlayback;
  status: WalkthroughStatus;
  activeStepId: string | null;
  stepIndex: number;
  subStepIndex: number;
  currentWalkthroughStep: WalkthroughStep | null;
  activeLessonStep: LessonStep | null;
  speedMultiplier: WalkthroughSpeedMultiplier;
  isSpeaking: boolean;
  waitingForNext: boolean;
  /** Exact voice status for the Review channel: ready, muted, blocked (needs gesture), or unavailable (no voices/device error). */
  voiceStatus: ReviewVoiceStatus;
  setSpeedMultiplier: (mult: WalkthroughSpeedMultiplier) => void;
  startFromPly: (ply: number) => void;
  restart: () => void;
  pause: () => void;
  /** Manual board navigation: pauses playback and clears activeStepId immediately so arrows vanish in the same render. */
  clearOverlayAndPause: () => void;
  resume: () => void;
  togglePlayPause: (currentPly: number) => void;
  nextSubStep: () => void;
  prevSubStep: () => void;
  replayCurrent: () => void;
  stop: () => void;
  /** Called when the user clicks the one-time "Click to enable voice" notice. */
  enableBlockedVoice: () => void;
  speakStandalone: (text: string) => void;
  speakFullLine: (text: string) => void;
}

function estimateSilentDelayMs(
  text: string,
  speedMultiplier: WalkthroughSpeedMultiplier,
): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const raw = Math.min(SILENT_MAX_MS, words * SILENT_MS_PER_WORD + SILENT_BASE_MS);
  return Math.max(450, Math.round(raw / speedMultiplier));
}

export function useWalkthrough({
  steps,
  voiceChannel = getReviewVoiceChannel(),
  coachSettings,
  pacing,
  onSyncPly,
}: UseWalkthroughParams): UseWalkthroughResult {
  const { playVoiceEnabled, watchVoiceEnabled, reviewVoiceEnabled } =
    useVoiceChannels();
  const channelVoiceEnabled =
    voiceChannel === 'review'
      ? reviewVoiceEnabled
      : voiceChannel === 'watch'
        ? watchVoiceEnabled
        : playVoiceEnabled;

  const speechSupported = sharedSpeaker.isSupported();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    sharedSpeaker.getVoices(),
  );
  const [voicesSettled, setVoicesSettled] = useState(
    () => !speechSupported || sharedSpeaker.getVoices().length > 0,
  );
  const [voiceBlocked, setVoiceBlocked] = useState(false);
  const [voiceErrored, setVoiceErrored] = useState(false);

  const [state, dispatch] = useReducer(
    walkthroughReducer,
    INITIAL_WALKTHROUGH_STATE,
  );
  const [speedMultiplier, setSpeedMultiplier] =
    useState<WalkthroughSpeedMultiplier>(1);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const timerRef = useRef<number | null>(null);
  const runIdRef = useRef(0);
  const playbackRef = useRef<WalkthroughPlayback>(state.playback);
  const lastPresentedNonceRef = useRef(0);
  const stepsRef = useRef(steps);
  const settingsRef = useRef(coachSettings);
  const onSyncPlyRef = useRef(onSyncPly);
  const speedRef = useRef(speedMultiplier);
  const pacingRef = useRef(pacing);
  const lastBlockedTextRef = useRef<string | null>(null);

  useEffect(() => {
    playbackRef.current = state.playback;
  }, [state.playback]);

  useEffect(() => {
    stepsRef.current = steps;
  }, [steps]);

  useEffect(() => {
    settingsRef.current = coachSettings;
    sharedSpeaker.configure({
      voiceName: coachSettings.voiceName,
      rate: coachSettings.voiceRate,
      volume: coachSettings.voiceVolume,
    });
  }, [coachSettings]);

  useEffect(() => {
    onSyncPlyRef.current = onSyncPly;
  }, [onSyncPly]);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  useEffect(() => {
    pacingRef.current = pacing;
  }, [pacing]);

  // Subscribe to async Web Speech voice loading (Chromium often populates voices after mount)
  useEffect(() => {
    if (!speechSupported) return;
    const unsubscribe = sharedSpeaker.onVoicesChanged(() => {
      const nextVoices = sharedSpeaker.getVoices();
      setVoices(nextVoices);
      setVoicesSettled(true);
      if (nextVoices.length > 0) {
        setVoiceErrored(false);
      }
    });
    const settleId = window.setTimeout(() => {
      const nextVoices = sharedSpeaker.getVoices();
      setVoices(nextVoices);
      setVoicesSettled(true);
    }, 450);
    return () => {
      unsubscribe();
      window.clearTimeout(settleId);
    };
  }, [speechSupported]);

  // Warm-up Web Speech on the very first user gesture inside the page
  useEffect(() => {
    if (!speechSupported) return;
    const warmUp = () => {
      try {
        sharedSpeaker.getVoices();
      } catch {
        // Ignore
      }
    };
    window.addEventListener('pointerdown', warmUp, { once: true, passive: true });
    window.addEventListener('keydown', warmUp, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', warmUp);
      window.removeEventListener('keydown', warmUp);
    };
  }, [speechSupported]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Stop speech cleanly if this channel is muted mid-walkthrough
  useEffect(() => {
    if (!channelVoiceEnabled) {
      sharedSpeaker.stop(voiceChannel);
    }
  }, [channelVoiceEnabled, voiceChannel]);

  // Cleanup on unmount — stops ONLY this screen's voice channel without altering settings
  useEffect(() => {
    return () => {
      playbackRef.current = 'paused';
      runIdRef.current += 1;
      clearTimer();
      sharedSpeaker.stop(voiceChannel);
    };
  }, [clearTimer, voiceChannel]);

  const status = deriveWalkthroughStatus(state);
  const currentWalkthroughStep = getActiveWalkthroughStep(state, steps);
  const activeLessonStep = getActiveWalkthroughLessonStep(state, steps);

  const isDeviceUnavailable =
    !speechSupported || (voicesSettled && voices.length === 0) || voiceErrored;

  const voiceStatus: ReviewVoiceStatus = !channelVoiceEnabled
    ? 'muted'
    : voiceBlocked
      ? 'blocked'
      : isDeviceUnavailable
        ? 'unavailable'
        : 'ready';

  // Core presentation & playback driver
  useEffect(() => {
    // Only present/speak when presentNonce actually bumped.
    // Pausing does NOT bump presentNonce, so pausing never re-speaks the step.
    if (lastPresentedNonceRef.current === state.presentNonce) {
      if (state.playback === 'paused') {
        clearTimer();
      }
      return;
    }
    lastPresentedNonceRef.current = state.presentNonce;

    clearTimer();
    sharedSpeaker.stop(voiceChannel);

    if (state.activeStepId === null) {
      return;
    }

    const wStep = stepsRef.current[state.stepIndex];
    if (!wStep) {
      return;
    }

    const sub = wStep.lessonSteps[state.subStepIndex];
    if (!sub) {
      return;
    }

    // Sync the board to the step's ply in lockstep with presenting its arrows & bubble
    onSyncPlyRef.current(wStep.ply);

    const currentRunId = ++runIdRef.current;
    const isLastSubStepOfWalkthroughStep =
      state.subStepIndex >= wStep.lessonSteps.length - 1;

    // Attempt speech whenever review channel is ON and speechSynthesis is supported
    // (don't prematurely suppress speech before async voiceschanged fires).
    const canAttemptSpeech =
      getVoiceChannelEnabled(voiceChannel) &&
      sharedSpeaker.isSupported() &&
      (!voicesSettled || sharedSpeaker.getVoices().length > 0);

    // PAUSED MODE (e.g. user pressed Next, Prev, or Replay while paused):
    // Speak once if voice is ON, then STOP. Never schedule any auto-advance timer.
    if (state.playback !== 'playing') {
      if (canAttemptSpeech) {
        sharedSpeaker.speak(
          sub.text,
          {
            channel: voiceChannel,
            onStart: () => {
              if (runIdRef.current !== currentRunId) return;
              setVoiceBlocked(false);
              setVoiceErrored(false);
              lastBlockedTextRef.current = null;
              setIsSpeaking(true);
            },
            onBlocked: () => {
              if (runIdRef.current !== currentRunId) return;
              lastBlockedTextRef.current = sub.text;
              setVoiceBlocked(true);
              setIsSpeaking(false);
            },
            onError: () => {
              if (runIdRef.current !== currentRunId) return;
              setVoiceErrored(true);
              setIsSpeaking(false);
            },
            onEnd: () => {
              if (runIdRef.current !== currentRunId) return;
              setIsSpeaking(false);
              // Strictly do NOT advance when paused.
            },
          },
          {
            channel: voiceChannel,
            voiceName: settingsRef.current.voiceName,
            rate: settingsRef.current.voiceRate,
            volume: settingsRef.current.voiceVolume,
          },
        );
      }
      return () => {
        runIdRef.current += 1;
        clearTimer();
        sharedSpeaker.stop(voiceChannel);
      };
    }

    // PLAYING MODE: guard every speech onEnd & setTimeout with live playbackRef === 'playing'
    const handleAfterStepDone = () => {
      if (
        runIdRef.current !== currentRunId ||
        playbackRef.current !== 'playing'
      ) {
        return;
      }
      if (pacingRef.current === 'wait' && isLastSubStepOfWalkthroughStep) {
        dispatch({ type: 'SET_WAITING_FOR_NEXT', waiting: true });
        setIsSpeaking(false);
        return;
      }
      const gapMs = Math.max(
        100,
        Math.round(POST_SPEECH_GAP_MS / speedRef.current),
      );
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        if (
          runIdRef.current !== currentRunId ||
          playbackRef.current !== 'playing'
        ) {
          return;
        }
        dispatch({ type: 'ADVANCE_AUTO', steps: stepsRef.current });
      }, gapMs);
    };

    if (canAttemptSpeech) {
      sharedSpeaker.speak(
        sub.text,
        {
          channel: voiceChannel,
          onStart: () => {
            if (runIdRef.current !== currentRunId) return;
            setVoiceBlocked(false);
            setVoiceErrored(false);
            lastBlockedTextRef.current = null;
            setIsSpeaking(true);
          },
          onBlocked: () => {
            if (runIdRef.current !== currentRunId) return;
            lastBlockedTextRef.current = sub.text;
            setVoiceBlocked(true);
            setIsSpeaking(false);
            // Keep paused on the current step so the user can click "Click to enable voice"
            clearTimer();
          },
          onError: () => {
            if (runIdRef.current !== currentRunId) return;
            setVoiceErrored(true);
            setIsSpeaking(false);
          },
          onEnd: () => {
            if (runIdRef.current !== currentRunId) return;
            setIsSpeaking(false);
            if (playbackRef.current !== 'playing') return;
            if (lastBlockedTextRef.current === sub.text) return;
            handleAfterStepDone();
          },
        },
        {
          channel: voiceChannel,
          voiceName: settingsRef.current.voiceName,
          rate: settingsRef.current.voiceRate,
          volume: settingsRef.current.voiceVolume,
        },
      );

      // Safety timeout if browser silently drops speechSynthesis onend
      const maxWait = Math.max(
        9000,
        estimateSilentDelayMs(sub.text, 1) * 3,
      );
      timerRef.current = window.setTimeout(() => {
        if (
          runIdRef.current !== currentRunId ||
          playbackRef.current !== 'playing'
        ) {
          return;
        }
        sharedSpeaker.stop(voiceChannel);
        setIsSpeaking(false);
        handleAfterStepDone();
      }, maxWait);

      return () => {
        runIdRef.current += 1;
        clearTimer();
        sharedSpeaker.stop(voiceChannel);
      };
    }

    // Silent / muted / unavailable mode while playing: capped reading delay scaled by speed
    const delayMs = estimateSilentDelayMs(sub.text, speedRef.current);
    timerRef.current = window.setTimeout(() => {
      if (
        runIdRef.current !== currentRunId ||
        playbackRef.current !== 'playing'
      ) {
        return;
      }
      if (pacingRef.current === 'wait' && isLastSubStepOfWalkthroughStep) {
        dispatch({ type: 'SET_WAITING_FOR_NEXT', waiting: true });
        return;
      }
      dispatch({ type: 'ADVANCE_AUTO', steps: stepsRef.current });
    }, delayMs);

    return () => {
      runIdRef.current += 1;
      clearTimer();
    };
  }, [
    clearTimer,
    state.activeStepId,
    state.playback,
    state.presentNonce,
    state.stepIndex,
    state.subStepIndex,
    voiceChannel,
    voicesSettled,
  ]);

  const stop = useCallback(() => {
    playbackRef.current = 'paused';
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    dispatch({ type: 'STOP' });
  }, [clearTimer, voiceChannel]);

  const pause = useCallback(() => {
    playbackRef.current = 'paused';
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    dispatch({ type: 'PAUSE' });
  }, [clearTimer, voiceChannel]);

  const clearOverlayAndPause = useCallback(() => {
    playbackRef.current = 'paused';
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    dispatch({ type: 'MANUAL_NAVIGATE' });
  }, [clearTimer, voiceChannel]);

  const resume = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    playbackRef.current = 'playing';
    dispatch({ type: 'RESUME', steps: stepsRef.current });
  }, []);

  const startFromPly = useCallback(
    (ply: number) => {
      const allSteps = stepsRef.current;
      if (allSteps.length === 0) return;
      clearTimer();
      sharedSpeaker.stop(voiceChannel);
      setIsSpeaking(false);
      playbackRef.current = 'playing';
      dispatch({ type: 'START_FROM_PLY', ply, steps: allSteps });
    },
    [clearTimer, voiceChannel],
  );

  const restart = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    playbackRef.current = 'playing';
    dispatch({ type: 'RESTART', steps: stepsRef.current });
  }, [clearTimer, voiceChannel]);

  const togglePlayPause = useCallback(
    (currentPly: number) => {
      if (state.playback === 'playing') {
        pause();
      } else if (state.hasStarted && !state.finished) {
        resume();
      } else {
        startFromPly(state.finished ? 0 : currentPly);
      }
    },
    [pause, resume, startFromPly, state.finished, state.hasStarted, state.playback],
  );

  const nextSubStep = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    // Keep playbackRef untouched — STEP_NEXT NEVER changes playback from paused to playing!
    dispatch({ type: 'STEP_NEXT', steps: stepsRef.current });
  }, [clearTimer, voiceChannel]);

  const prevSubStep = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    // Keep playbackRef untouched — STEP_PREV NEVER changes playback!
    dispatch({ type: 'STEP_PREV', steps: stepsRef.current });
  }, [clearTimer, voiceChannel]);

  const replayCurrent = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    runIdRef.current += 1;
    clearTimer();
    sharedSpeaker.stop(voiceChannel);
    setIsSpeaking(false);
    // Keep playbackRef untouched — REPLAY NEVER changes playback!
    dispatch({ type: 'REPLAY', steps: stepsRef.current });
  }, [clearTimer, voiceChannel]);

  const speakStandalone = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      sharedSpeaker.stop(voiceChannel);
      sharedSpeaker.speak(
        text,
        {
          channel: voiceChannel,
          onStart: () => {
            setVoiceBlocked(false);
            setVoiceErrored(false);
            lastBlockedTextRef.current = null;
            setIsSpeaking(true);
          },
          onBlocked: () => {
            lastBlockedTextRef.current = text;
            setVoiceBlocked(true);
            setIsSpeaking(false);
          },
          onError: () => {
            setVoiceErrored(true);
            setIsSpeaking(false);
          },
          onEnd: () => setIsSpeaking(false),
        },
        {
          channel: voiceChannel,
          voiceName: settingsRef.current.voiceName,
          rate: settingsRef.current.voiceRate,
          volume: settingsRef.current.voiceVolume,
        },
      );
    },
    [voiceChannel],
  );

  const enableBlockedVoice = useCallback(() => {
    setVoiceBlocked(false);
    const pendingText = lastBlockedTextRef.current;
    lastBlockedTextRef.current = null;
    if (state.activeStepId !== null) {
      dispatch({ type: 'REPLAY', steps: stepsRef.current });
    } else if (pendingText) {
      speakStandalone(pendingText);
    }
  }, [speakStandalone, state.activeStepId]);

  return {
    playback: state.playback,
    status,
    activeStepId: state.activeStepId,
    stepIndex: state.stepIndex,
    subStepIndex: state.subStepIndex,
    currentWalkthroughStep,
    activeLessonStep,
    speedMultiplier,
    isSpeaking: channelVoiceEnabled && isSpeaking,
    waitingForNext: state.waitingForNext,
    voiceStatus,
    setSpeedMultiplier,
    startFromPly,
    restart,
    pause,
    clearOverlayAndPause,
    resume,
    togglePlayPause,
    nextSubStep,
    prevSubStep,
    replayCurrent,
    stop,
    enableBlockedVoice,
    speakStandalone,
    speakFullLine: speakStandalone,
  };
}
