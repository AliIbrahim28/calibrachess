import { useState } from 'react';
import {
  DEFAULT_GEMINI_MODEL,
  type GeminiTestResult,
} from '../ai/gemini';
import type { UseGeminiStatusResult } from '../ai/useGeminiStatus';
import { Icon } from './Icons';

interface CoachExplanationSettingsProps {
  gemini: UseGeminiStatusResult;
}

export function CoachExplanationSettings({
  gemini,
}: CoachExplanationSettingsProps) {
  const {
    status,
    statusLine,
    statusTone,
    cacheCount,
    updateConfig,
    clearCustomApiKey,
    clearCache,
    testConnection,
  } = gemini;

  const { config } = status;
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<GeminiTestResult | null>(null);
  const [cacheClearedNote, setCacheClearedNote] = useState(false);

  const handleToggleEnabled = () => {
    setTestResult(null);
    updateConfig({ enabled: !config.enabled });
  };

  const handleKeyChange = (value: string) => {
    setTestResult(null);
    updateConfig({ apiKey: value });
  };

  const handleClearKey = () => {
    setTestResult(null);
    clearCustomApiKey();
  };

  const handleModelChange = (value: string) => {
    setTestResult(null);
    updateConfig({ model: value });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testConnection();
    setTesting(false);
    setTestResult(result);
  };

  const handleClearCache = () => {
    clearCache();
    setCacheClearedNote(true);
    window.setTimeout(() => setCacheClearedNote(false), 2000);
  };

  const keyPlaceholder = config.hasEnvKey
    ? 'Using key from .env (type here to override)'
    : 'Paste Gemini API key';

  return (
    <div
      className="settings-section"
      aria-label="Coach explanations settings"
    >
      <h3 className="settings-section__title">Coach explanations</h3>

      <div
        id="gemini-status-line"
        className={`gemini-status-line gemini-status-line--${statusTone}`}
        role="status"
      >
        <span className="gemini-status-line__dot" aria-hidden="true" />
        <span>{statusLine}</span>
      </div>

      <div className="setting-row">
        <label htmlFor="gemini-switch-enabled" className="setting-row__label">
          Use Gemini for explanations
        </label>
        <button
          id="gemini-switch-enabled"
          type="button"
          role="switch"
          aria-checked={config.enabled}
          className={`toggle-switch ${
            config.enabled ? 'toggle-switch--on' : ''
          }`}
          onClick={handleToggleEnabled}
        >
          <span className="toggle-switch__thumb" aria-hidden="true" />
        </button>
      </div>

      <div className="setting-row setting-row--stack">
        <div className="setting-row__slider-head">
          <label htmlFor="gemini-api-key-input" className="setting-row__label">
            Gemini API key
          </label>
          {config.keySource !== 'none' && (
            <span className="setting-row__val">
              {config.keySource === 'custom' ? 'Saved in browser' : 'From .env'}
            </span>
          )}
        </div>
        <div className="gemini-input-row">
          <input
            id="gemini-api-key-input"
            type="password"
            className="text-input"
            value={config.customApiKey}
            placeholder={keyPlaceholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => handleKeyChange(event.target.value)}
          />
          <button
            id="gemini-api-key-clear"
            type="button"
            className="btn btn--xs"
            disabled={config.customApiKey.length === 0}
            onClick={handleClearKey}
          >
            Clear
          </button>
        </div>
        <p className="setting-row__hint">
          Local personal use only: keys entered here are stored in browser
          localStorage.
        </p>
      </div>

      <div className="setting-row setting-row--stack">
        <label htmlFor="gemini-model-input" className="setting-row__label">
          Model
        </label>
        <input
          id="gemini-model-input"
          type="text"
          className="text-input text-input--mono"
          value={config.model}
          placeholder={DEFAULT_GEMINI_MODEL}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => handleModelChange(event.target.value)}
        />
      </div>

      <div className="gemini-actions-row">
        <button
          id="gemini-test-connection-btn"
          type="button"
          className="btn btn--xs"
          disabled={testing}
          onClick={() => void handleTestConnection()}
        >
          {testing ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>Testing…</span>
            </>
          ) : (
            <>
              <Icon name="link" size={12} />
              <span>Test connection</span>
            </>
          )}
        </button>

        <button
          id="gemini-clear-cache-btn"
          type="button"
          className="btn btn--ghost btn--xs"
          disabled={cacheCount === 0}
          onClick={handleClearCache}
        >
          {cacheClearedNote
            ? 'Cache cleared'
            : cacheCount > 0
              ? `Clear cached explanations (${cacheCount})`
              : 'Clear cached explanations'}
        </button>
      </div>

      {testResult && (
        <div
          id="gemini-test-result"
          className={`gemini-test-result ${
            testResult.ok
              ? 'gemini-test-result--ok'
              : 'gemini-test-result--error'
          }`}
          role="status"
        >
          <Icon name={testResult.ok ? 'check' : 'alert'} size={13} />
          <span>{testResult.message}</span>
        </div>
      )}
    </div>
  );
}
