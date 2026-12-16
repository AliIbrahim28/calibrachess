import { useCallback, useEffect, useMemo, useState } from 'react';
import { sharedGeminiCache } from './cache';
import {
  sharedGeminiClient,
  type GeminiClientStatus,
  type GeminiTestResult,
  type StoredGeminiConfig,
} from './gemini';

export type GeminiStatusTone = 'active' | 'muted' | 'warn' | 'error';

export interface UseGeminiStatusResult {
  status: GeminiClientStatus;
  statusLine: string;
  statusTone: GeminiStatusTone;
  cooldownSecondsLeft: number;
  cooldownNotice: string | null;
  cacheCount: number;
  updateConfig: (patch: Partial<StoredGeminiConfig>) => void;
  clearCustomApiKey: () => void;
  clearCache: () => void;
  testConnection: (override?: {
    apiKey?: string;
    model?: string;
  }) => Promise<GeminiTestResult>;
}

export function useGeminiStatus(): UseGeminiStatusResult {
  const [status, setStatus] = useState<GeminiClientStatus>(() =>
    sharedGeminiClient.getStatus(),
  );
  const [cacheCount, setCacheCount] = useState<number>(() =>
    sharedGeminiCache.size(),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const unsubClient = sharedGeminiClient.subscribe(() => {
      setStatus(sharedGeminiClient.getStatus());
      setNowMs(Date.now());
    });
    const unsubCache = sharedGeminiCache.subscribe(() => {
      setCacheCount(sharedGeminiCache.size());
    });
    return () => {
      unsubClient();
      unsubCache();
    };
  }, []);

  const cooldownUntil = status.cooldownUntil;

  // Tick once per second only while a 429/503 cooldown is active
  useEffect(() => {
    if (cooldownUntil === null) return;

    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= cooldownUntil) {
        setStatus(sharedGeminiClient.getStatus());
      }
    }, 1000);

    return () => {
      window.clearInterval(id);
    };
  }, [cooldownUntil]);

  const cooldownSecondsLeft =
    cooldownUntil !== null
      ? Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000))
      : 0;

  const { statusLine, statusTone, cooldownNotice } = useMemo<{
    statusLine: string;
    statusTone: GeminiStatusTone;
    cooldownNotice: string | null;
  }>(() => {
    const { config, fatalError, cooldownReason } = status;

    if (!config.apiKey) {
      return {
        statusLine: 'Using built-in explanations — no API key configured',
        statusTone: 'muted',
        cooldownNotice: null,
      };
    }

    if (!config.enabled) {
      return {
        statusLine: 'Using built-in explanations — turned off in Settings',
        statusTone: 'muted',
        cooldownNotice: null,
      };
    }

    if (fatalError) {
      return {
        statusLine: `Using built-in explanations — ${fatalError.message}`,
        statusTone: 'error',
        cooldownNotice: null,
      };
    }

    if (cooldownSecondsLeft > 0) {
      const reason = cooldownReason ?? 'Rate limit reached';
      return {
        statusLine: `Using built-in explanations — ${reason} (cooldown ${cooldownSecondsLeft}s)`,
        statusTone: 'warn',
        cooldownNotice: `${reason} — using built-in explanations for ${cooldownSecondsLeft}s.`,
      };
    }

    return {
      statusLine: `Using Gemini (${config.model})`,
      statusTone: 'active',
      cooldownNotice: null,
    };
  }, [cooldownSecondsLeft, status]);

  const updateConfig = useCallback((patch: Partial<StoredGeminiConfig>) => {
    sharedGeminiClient.updateConfig(patch);
  }, []);

  const clearCustomApiKey = useCallback(() => {
    sharedGeminiClient.clearCustomApiKey();
  }, []);

  const clearCache = useCallback(() => {
    sharedGeminiCache.clear();
  }, []);

  const testConnection = useCallback(
    (override?: { apiKey?: string; model?: string }) =>
      sharedGeminiClient.testConnection(override),
    [],
  );

  return {
    status,
    statusLine,
    statusTone,
    cooldownSecondsLeft,
    cooldownNotice,
    cacheCount,
    updateConfig,
    clearCustomApiKey,
    clearCache,
    testConnection,
  };
}
