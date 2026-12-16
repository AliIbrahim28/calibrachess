import { describe, expect, it, vi } from 'vitest';
import type { MoveRecord } from '../analysis/types';
import { GeminiExplanationCache } from './cache';
import { explainMoveWithGemini } from './explainWithGemini';
import { GeminiClient, sanitizeErrorMessage } from './gemini';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeGeminiOk(innerJson: unknown): Response {
  return makeJsonResponse(200, {
    candidates: [
      {
        content: {
          parts: [{ text: JSON.stringify(innerJson) }],
        },
      },
    ],
  });
}

const FOOLS_MATE_RECORD: MoveRecord = {
  ply: 3,
  san: 'g4',
  uci: 'g2g4',
  color: 'w',
  fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2',
  fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
  evalBeforeCp: -70,
  evalAfterCp: -10000,
  bestMoveUci: 'e2e3',
  bestMoveSan: 'e3',
  bestLineSan: ['e3', 'Nc6', 'c4'],
  winPctBefore: 44,
  winPctAfter: 0,
  winPctLoss: 44,
  cpLoss: 9930,
  class: 'blunder',
  flags: {
    hungPiece: false,
    missedMate: false,
    allowedMate: true,
    missedOpportunity: false,
  },
  topLines: [
    { move: 'e2e3', cp: -70, mate: null, pv: ['e2e3', 'b8c6', 'c2c4'] },
  ],
  opponentReplyUci: 'd8h4',
  mateBefore: null,
  mateAfter: -1,
};

describe('gemini.ts — client queue, 429 cooldown, 401 handling, retries, and end-to-end safety', () => {
  it('triggers a 60-second cooldown on HTTP 429 and skips calls until cooldown expires', async () => {
    let now = 1_000_000;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        makeJsonResponse(429, { error: { message: 'Quota exceeded' } }),
      )
      .mockResolvedValueOnce(makeGeminiOk({ ok: true }));

    const client = new GeminiClient({
      fetchImpl: fetchMock,
      nowImpl: () => now,
      cooldownMs: 60_000,
      initialStoredConfig: {
        enabled: true,
        apiKey: 'AIzaTestSecretKey12345',
        model: 'gemini-3.5-flash-lite',
      },
    });

    const res1 = await client.request({ prompt: 'hello' });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.errorKind).toBe('rate-limit');
    }

    const statusDuring = client.getStatus();
    expect(statusDuring.isActive).toBe(false);
    expect(statusDuring.cooldownUntil).toBe(now + 60_000);

    // Calling again during cooldown must NOT call fetch
    const res2 = await client.request({ prompt: 'hello 2' });
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.errorKind).toBe('cooldown');
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Advance past 60s cooldown -> client resumes cleanly
    now += 61_000;
    expect(client.getStatus().isActive).toBe(true);
    const res3 = await client.request({ prompt: 'hello 3' });
    expect(res3.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('handles HTTP 401 by stopping requests and showing Invalid API key without exposing the key', async () => {
    const secretKey = 'AIzaSuperSecretKey99999';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      makeJsonResponse(401, {
        error: { message: `API key ${secretKey} is invalid` },
      }),
    );

    const client = new GeminiClient({
      fetchImpl: fetchMock,
      initialStoredConfig: {
        enabled: true,
        apiKey: secretKey,
        model: 'gemini-3.5-flash-lite',
      },
    });

    const res1 = await client.request({ prompt: 'test' });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.errorKind).toBe('invalid-key');
      expect(res1.message).toBe('Invalid API key');
      expect(res1.message).not.toContain(secretKey);
    }

    expect(client.getStatus().fatalError?.kind).toBe('invalid-key');
    expect(client.getStatus().isActive).toBe(false);

    // Subsequent call stops immediately without calling fetch again
    const res2 = await client.request({ prompt: 'test 2' });
    expect(res2.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports clear messages from testConnection for valid key, invalid key, and wrong model', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeGeminiOk({ ok: true }))
      .mockResolvedValueOnce(
        makeJsonResponse(401, { error: { message: 'API_KEY_INVALID' } }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse(404, { error: { message: 'models/bad-model is not found' } }),
      );

    const client = new GeminiClient({
      fetchImpl: fetchMock,
      initialStoredConfig: {
        enabled: true,
        apiKey: 'AIzaTestKey123456',
        model: 'gemini-3.5-flash-lite',
      },
    });

    const okRes = await client.testConnection();
    expect(okRes).toEqual({ ok: true, message: 'Connected' });

    const badKeyRes = await client.testConnection({ apiKey: 'AIzaWrongKey000' });
    expect(badKeyRes.ok).toBe(false);
    expect(badKeyRes.message).toBe('Invalid API key');

    const badModelRes = await client.testConnection({ model: 'non-existent-model' });
    expect(badModelRes.ok).toBe(false);
    expect(badModelRes.message).toBe('Model not found');
  });

  it('retries once on network errors and never retries HTTP 4xx', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(makeGeminiOk({ ok: true }));

    const client = new GeminiClient({
      fetchImpl: fetchMock,
      initialStoredConfig: {
        enabled: true,
        apiKey: 'AIzaTestKey123456',
        model: 'gemini-3.5-flash-lite',
      },
    });

    const res = await client.request({ prompt: 'retry me' });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects a fake Gemini response naming an invented move, then caches valid responses on repeat', async () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const cache = new GeminiExplanationCache('test-e2e-cache', 100);
    cache.clear();

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1st call: invented move "Bb5" -> MUST be rejected and NOT cached
      .mockResolvedValueOnce(
        makeGeminiOk({
          whatWentWrong: 'g4 exposes your king to Qh4#.',
          whyBestMoveIsBetter: 'Play Bb5 instead to stay safe.',
          whereTheLineLeads: '',
          lookForNextTime: '',
          strategyTip: '',
        }),
      )
      // 2nd call: valid response using only allowed moves
      .mockResolvedValueOnce(
        makeGeminiOk({
          whatWentWrong:
            'Pushing g4 opens the diagonal to your king and allows Qh4# for mate in 1.',
          whyBestMoveIsBetter:
            'Playing e3 keeps your king safe and leaves the position around -0.7.',
          whereTheLineLeads: 'After e3, Nc6, and c4 the game stays playable.',
          lookForNextTime:
            'Check your opponent’s checks before pushing pawns near your king.',
          strategyTip: 'Focus on king safety and piece development.',
        }),
      );

    const client = new GeminiClient({
      fetchImpl: fetchMock,
      initialStoredConfig: {
        enabled: true,
        apiKey: 'AIzaTestKey123456',
        model: 'gemini-3.5-flash-lite',
      },
    });

    const rejected = await explainMoveWithGemini({
      record: FOOLS_MATE_RECORD,
      opponentReplySan: 'Qh4#',
      pattern: 'mate',
      style: 'simple',
      client,
      cache,
    });
    expect(rejected.fromGemini).toBe(false);
    expect(rejected.fields).toBeNull();
    expect(cache.size()).toBe(0);

    const accepted = await explainMoveWithGemini({
      record: FOOLS_MATE_RECORD,
      opponentReplySan: 'Qh4#',
      pattern: 'mate',
      style: 'simple',
      client,
      cache,
    });
    expect(accepted.fromGemini).toBe(true);
    expect(accepted.fromCache).toBe(false);
    expect(accepted.fields?.whatWentWrong).toContain('Qh4#');
    expect(cache.size()).toBe(1);

    // Repeat the same blunder (take back, play again): cache hit, zero extra fetch calls!
    const repeated = await explainMoveWithGemini({
      record: FOOLS_MATE_RECORD,
      opponentReplySan: 'Qh4#',
      pattern: 'mate',
      style: 'simple',
      client,
      cache,
    });
    expect(repeated.fromGemini).toBe(true);
    expect(repeated.fromCache).toBe(true);
    expect(repeated.fields).toEqual(accepted.fields);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    debugSpy.mockRestore();
  });

  it('sanitizes API keys out of error strings', () => {
    const key = 'AIzaSyFakeKeyValue987654321';
    expect(
      sanitizeErrorMessage(`Failed for key ${key}`, key),
    ).not.toContain(key);
  });
});
