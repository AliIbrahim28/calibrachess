// Note: VITE_ variables and localStorage keys are visible in the browser,
// so this Gemini client configuration is for local personal use only.

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_CONFIG_STORAGE_KEY = 'chess-coach-gemini-config-v1';

const GEMINI_API_BASE =
  'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 8000;
const COOLDOWN_MS = 60_000;
const MAX_CONCURRENT = 2;

export type GeminiKeySource = 'custom' | 'env' | 'none';

export type GeminiErrorKind =
  | 'disabled'
  | 'no-key'
  | 'cooldown'
  | 'invalid-key'
  | 'model-not-found'
  | 'bad-request'
  | 'rate-limit'
  | 'service-unavailable'
  | 'timeout'
  | 'network'
  | 'aborted'
  | 'parse-error';

export interface StoredGeminiConfig {
  /** Undefined means "auto": default ON when an API key exists. */
  enabled?: boolean;
  /** Overrides VITE_GEMINI_API_KEY when non-empty. */
  apiKey?: string;
  /** Overrides VITE_GEMINI_MODEL when non-empty. */
  model?: string;
}

export interface ResolvedGeminiConfig {
  enabled: boolean;
  apiKey: string;
  keySource: GeminiKeySource;
  hasEnvKey: boolean;
  model: string;
  customApiKey: string;
}

export interface GeminiClientStatus {
  config: ResolvedGeminiConfig;
  isActive: boolean;
  cooldownUntil: number | null;
  cooldownReason: string | null;
  fatalError: { kind: GeminiErrorKind; message: string } | null;
  inFlightCount: number;
}

export interface GeminiRequestOptions {
  prompt: string;
  channel?: string;
  dedupeKey?: string;
  signal?: AbortSignal;
  maxOutputTokens?: number;
}

export type GeminiRequestResult =
  | { ok: true; text: string }
  | { ok: false; errorKind: GeminiErrorKind; message: string };

export interface GeminiTestResult {
  ok: boolean;
  message: string;
  errorKind?: GeminiErrorKind;
}

function readEnvString(key: 'VITE_GEMINI_API_KEY' | 'VITE_GEMINI_MODEL'): string {
  try {
    const env = import.meta.env as Record<string, string | undefined>;
    const val = env[key];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export function loadStoredGeminiConfig(): StoredGeminiConfig {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(GEMINI_CONFIG_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredGeminiConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : undefined,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
      model: typeof parsed.model === 'string' ? parsed.model : undefined,
    };
  } catch {
    return {};
  }
}

function saveStoredGeminiConfig(stored: StoredGeminiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      GEMINI_CONFIG_STORAGE_KEY,
      JSON.stringify(stored),
    );
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function resolveGeminiConfig(
  stored: StoredGeminiConfig = loadStoredGeminiConfig(),
): ResolvedGeminiConfig {
  const envKey = readEnvString('VITE_GEMINI_API_KEY');
  const envModel = readEnvString('VITE_GEMINI_MODEL');
  const customApiKey = (stored.apiKey ?? '').trim();
  const customModel = (stored.model ?? '').trim();

  const apiKey = customApiKey || envKey;
  const keySource: GeminiKeySource = customApiKey
    ? 'custom'
    : envKey
      ? 'env'
      : 'none';
  const model = customModel || envModel || DEFAULT_GEMINI_MODEL;
  const enabled =
    typeof stored.enabled === 'boolean' ? stored.enabled : apiKey.length > 0;

  return {
    enabled,
    apiKey,
    keySource,
    hasEnvKey: envKey.length > 0,
    model,
    customApiKey,
  };
}

/**
 * Strip any accidental occurrences of the API key from error strings before showing or logging.
 */
export function sanitizeErrorMessage(message: string, apiKey?: string): string {
  let clean = message;
  if (apiKey && apiKey.length >= 6) {
    clean = clean.split(apiKey).join('[redacted]');
  }
  // Also redact Google API key patterns (AIza...)
  clean = clean.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]');
  return clean;
}

interface HttpErrorClassification {
  kind: GeminiErrorKind;
  message: string;
}

function classifyHttpError(
  status: number,
  bodyText: string,
  apiKey: string,
): HttpErrorClassification {
  let serverDetail = '';
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string; status?: string };
    };
    serverDetail = parsed.error?.message ?? '';
  } catch {
    serverDetail = '';
  }

  const lower = `${serverDetail} ${bodyText}`.toLowerCase();

  if (status === 429) {
    return {
      kind: 'rate-limit',
      message: 'Rate limit reached (HTTP 429)',
    };
  }
  if (status === 503) {
    return {
      kind: 'service-unavailable',
      message: 'Gemini service temporarily unavailable (HTTP 503)',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied')
  ) {
    return {
      kind: 'invalid-key',
      message: 'Invalid API key',
    };
  }
  if (
    status === 404 ||
    lower.includes('is not found') ||
    lower.includes('not_found')
  ) {
    return {
      kind: 'model-not-found',
      message: 'Model not found',
    };
  }
  if (status === 400) {
    const safeDetail = sanitizeErrorMessage(serverDetail, apiKey).trim();
    return {
      kind: 'bad-request',
      message: safeDetail
        ? `Bad request: ${safeDetail.slice(0, 120)}`
        : 'Bad request (HTTP 400)',
    };
  }

  return {
    kind: 'network',
    message: `Request failed (HTTP ${status})`,
  };
}

interface QueuedTask {
  options: GeminiRequestOptions;
  controller: AbortController;
  channel: string;
  dedupeKey: string | null;
  resolve: (result: GeminiRequestResult) => void;
}

type StatusListener = () => void;

export class GeminiClient {
  private storedConfig: StoredGeminiConfig;
  private cooldownUntil: number | null = null;
  private cooldownReason: string | null = null;
  private fatalError: { kind: GeminiErrorKind; message: string } | null = null;
  private queue: QueuedTask[] = [];
  private activeTasks = new Set<QueuedTask>();
  private dedupePromises = new Map<string, Promise<GeminiRequestResult>>();
  private listeners = new Set<StatusListener>();
  private readonly fetchImpl: typeof fetch;
  private readonly nowImpl: () => number;
  private readonly timeoutMs: number;
  private readonly cooldownMs: number;

  constructor(deps?: {
    fetchImpl?: typeof fetch;
    nowImpl?: () => number;
    timeoutMs?: number;
    cooldownMs?: number;
    initialStoredConfig?: StoredGeminiConfig;
  }) {
    this.fetchImpl =
      deps?.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.nowImpl = deps?.nowImpl ?? (() => Date.now());
    this.timeoutMs = deps?.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.cooldownMs = deps?.cooldownMs ?? COOLDOWN_MS;
    this.storedConfig = deps?.initialStoredConfig ?? loadStoredGeminiConfig();
  }

  subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getConfig(): ResolvedGeminiConfig {
    return resolveGeminiConfig(this.storedConfig);
  }

  getStatus(): GeminiClientStatus {
    const config = this.getConfig();
    const now = this.nowImpl();
    const activeCooldown =
      this.cooldownUntil !== null && this.cooldownUntil > now
        ? this.cooldownUntil
        : null;

    if (this.cooldownUntil !== null && activeCooldown === null) {
      this.cooldownUntil = null;
      this.cooldownReason = null;
    }

    const isActive =
      config.enabled &&
      config.apiKey.length > 0 &&
      activeCooldown === null &&
      this.fatalError === null;

    return {
      config,
      isActive,
      cooldownUntil: activeCooldown,
      cooldownReason: activeCooldown !== null ? this.cooldownReason : null,
      fatalError: this.fatalError,
      inFlightCount: this.activeTasks.size,
    };
  }

  updateConfig(patch: Partial<StoredGeminiConfig>): void {
    const prev = this.getConfig();
    this.storedConfig = { ...this.storedConfig, ...patch };
    saveStoredGeminiConfig(this.storedConfig);

    const next = this.getConfig();
    if (
      patch.apiKey !== undefined ||
      patch.model !== undefined ||
      (patch.enabled === true && !prev.enabled)
    ) {
      this.fatalError = null;
      if (next.apiKey !== prev.apiKey || next.model !== prev.model) {
        this.cooldownUntil = null;
        this.cooldownReason = null;
      }
    }

    if (!next.enabled) {
      this.cancelAll();
    }

    this.notify();
  }

  clearCustomApiKey(): void {
    this.updateConfig({ apiKey: '' });
  }

  /**
   * Cancel all queued or in-flight requests for a given logical channel
   * (e.g. 'warning', 'best-move', 'threat', 'review-move').
   */
  cancelChannel(channel: string): void {
    const remaining: QueuedTask[] = [];
    for (const task of this.queue) {
      if (task.channel === channel) {
        task.controller.abort();
        task.resolve({
          ok: false,
          errorKind: 'aborted',
          message: 'Cancelled',
        });
      } else {
        remaining.push(task);
      }
    }
    this.queue = remaining;

    for (const task of this.activeTasks) {
      if (task.channel === channel) {
        task.controller.abort();
      }
    }
  }

  cancelAll(): void {
    const queued = this.queue;
    this.queue = [];
    for (const task of queued) {
      task.controller.abort();
      task.resolve({
        ok: false,
        errorKind: 'aborted',
        message: 'Cancelled',
      });
    }
    for (const task of this.activeTasks) {
      task.controller.abort();
    }
  }

  /**
   * Enqueue a Gemini JSON request. Never throws — always resolves with ok/error.
   */
  request(options: GeminiRequestOptions): Promise<GeminiRequestResult> {
    const status = this.getStatus();
    if (!status.config.enabled) {
      return Promise.resolve({
        ok: false,
        errorKind: 'disabled',
        message: 'Turned off in Settings',
      });
    }
    if (!status.config.apiKey) {
      return Promise.resolve({
        ok: false,
        errorKind: 'no-key',
        message: 'No API key configured',
      });
    }
    if (status.cooldownUntil !== null) {
      return Promise.resolve({
        ok: false,
        errorKind: 'cooldown',
        message: status.cooldownReason ?? 'Rate limit cooldown active',
      });
    }
    if (status.fatalError !== null) {
      return Promise.resolve({
        ok: false,
        errorKind: status.fatalError.kind,
        message: status.fatalError.message,
      });
    }

    // Deduplicate rapid identical requests
    if (options.dedupeKey) {
      const existing = this.dedupePromises.get(options.dedupeKey);
      if (existing) {
        return existing;
      }
    }

    const channel = options.channel ?? 'default';

    const promise = new Promise<GeminiRequestResult>((resolve) => {
      const controller = new AbortController();

      if (options.signal) {
        if (options.signal.aborted) {
          resolve({
            ok: false,
            errorKind: 'aborted',
            message: 'Cancelled',
          });
          return;
        }
        options.signal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }

      const task: QueuedTask = {
        options,
        controller,
        channel,
        dedupeKey: options.dedupeKey ?? null,
        resolve,
      };

      this.queue.push(task);
      this.pumpQueue();
    });

    if (options.dedupeKey) {
      this.dedupePromises.set(options.dedupeKey, promise);
      void promise.finally(() => {
        if (this.dedupePromises.get(options.dedupeKey!) === promise) {
          this.dedupePromises.delete(options.dedupeKey!);
        }
      });
    }

    return promise;
  }

  private pumpQueue(): void {
    while (this.activeTasks.size < MAX_CONCURRENT && this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) break;
      if (task.controller.signal.aborted) {
        task.resolve({
          ok: false,
          errorKind: 'aborted',
          message: 'Cancelled',
        });
        continue;
      }

      this.activeTasks.add(task);
      this.notify();

      void this.runTask(task).then((result) => {
        this.activeTasks.delete(task);
        task.resolve(result);
        this.notify();
        this.pumpQueue();
      });
    }
  }

  private async runTask(task: QueuedTask): Promise<GeminiRequestResult> {
    const status = this.getStatus();
    if (!status.isActive) {
      if (status.cooldownUntil !== null) {
        return {
          ok: false,
          errorKind: 'cooldown',
          message: status.cooldownReason ?? 'Rate limit cooldown active',
        };
      }
      if (status.fatalError !== null) {
        return {
          ok: false,
          errorKind: status.fatalError.kind,
          message: status.fatalError.message,
        };
      }
      return {
        ok: false,
        errorKind: status.config.apiKey ? 'disabled' : 'no-key',
        message: 'Gemini is not active',
      };
    }

    const { apiKey, model } = status.config;
    const result = await this.executeHttpCall({
      apiKey,
      model,
      prompt: task.options.prompt,
      maxOutputTokens: task.options.maxOutputTokens ?? 600,
      signal: task.controller.signal,
      allowNetworkRetry: true,
    });

    if (!result.ok) {
      if (
        result.errorKind === 'rate-limit' ||
        result.errorKind === 'service-unavailable'
      ) {
        this.cooldownUntil = this.nowImpl() + this.cooldownMs;
        this.cooldownReason =
          result.errorKind === 'rate-limit'
            ? 'Rate limit reached'
            : 'Service temporarily busy';
        this.notify();
      } else if (
        result.errorKind === 'invalid-key' ||
        result.errorKind === 'model-not-found' ||
        result.errorKind === 'bad-request'
      ) {
        this.fatalError = {
          kind: result.errorKind,
          message: result.message,
        };
        this.notify();
      }
    }

    return result;
  }

  /**
   * Direct connectivity check for the Settings "Test connection" button.
   * Bypasses cooldown/fatalError so the user can test new keys/models right away.
   */
  async testConnection(override?: {
    apiKey?: string;
    model?: string;
  }): Promise<GeminiTestResult> {
    const config = this.getConfig();
    const apiKey = (override?.apiKey ?? config.apiKey).trim();
    const model = (override?.model ?? config.model).trim() || DEFAULT_GEMINI_MODEL;

    if (!apiKey) {
      return {
        ok: false,
        errorKind: 'no-key',
        message: 'Enter a Gemini API key or set VITE_GEMINI_API_KEY in .env.',
      };
    }

    const result = await this.executeHttpCall({
      apiKey,
      model,
      prompt: 'Reply with JSON only: {"ok":true}',
      maxOutputTokens: 32,
      allowNetworkRetry: false,
    });

    if (result.ok) {
      if (apiKey === config.apiKey && model === config.model) {
        this.fatalError = null;
        this.cooldownUntil = null;
        this.cooldownReason = null;
        this.notify();
      }
      return { ok: true, message: 'Connected' };
    }

    if (
      apiKey === config.apiKey &&
      model === config.model &&
      (result.errorKind === 'invalid-key' ||
        result.errorKind === 'model-not-found' ||
        result.errorKind === 'bad-request')
    ) {
      this.fatalError = { kind: result.errorKind, message: result.message };
      this.notify();
    }

    return {
      ok: false,
      errorKind: result.errorKind,
      message: result.message,
    };
  }

  private async executeHttpCall(params: {
    apiKey: string;
    model: string;
    prompt: string;
    maxOutputTokens: number;
    signal?: AbortSignal;
    allowNetworkRetry: boolean;
  }): Promise<GeminiRequestResult> {
    const { apiKey, model, prompt, maxOutputTokens, signal, allowNetworkRetry } =
      params;

    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
    const body = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4,
        maxOutputTokens,
      },
    });

    const maxAttempts = allowNetworkRetry ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (signal?.aborted) {
        return { ok: false, errorKind: 'aborted', message: 'Cancelled' };
      }

      const timeoutController = new AbortController();
      let timedOut = false;

      const onCallerAbort = () => timeoutController.abort();
      signal?.addEventListener('abort', onCallerAbort, { once: true });

      const timer = setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body,
          signal: timeoutController.signal,
        });

        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);

        if (!response.ok) {
          const errBody = await response.text().catch(() => '');
          const classified = classifyHttpError(response.status, errBody, apiKey);
          return {
            ok: false,
            errorKind: classified.kind,
            message: classified.message,
          };
        }

        const json = (await response.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ text?: string }>;
            };
          }>;
        };

        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text !== 'string' || !text.trim()) {
          return {
            ok: false,
            errorKind: 'parse-error',
            message: 'Empty response from Gemini',
          };
        }

        return { ok: true, text };
      } catch (err) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);

        if (signal?.aborted && !timedOut) {
          return { ok: false, errorKind: 'aborted', message: 'Cancelled' };
        }

        if (timedOut) {
          return {
            ok: false,
            errorKind: 'timeout',
            message: 'Request timed out (8s)',
          };
        }

        // One automatic retry on network errors only
        if (attempt + 1 < maxAttempts) {
          continue;
        }

        const rawMsg =
          err instanceof Error ? err.message : 'Network error';
        const safeMsg = sanitizeErrorMessage(rawMsg, apiKey);
        return {
          ok: false,
          errorKind: 'network',
          message: safeMsg
            ? `Network error: ${safeMsg}`
            : 'Network error: unable to reach Gemini',
        };
      }
    }

    return {
      ok: false,
      errorKind: 'network',
      message: 'Network error',
    };
  }
}

export const sharedGeminiClient = new GeminiClient();
