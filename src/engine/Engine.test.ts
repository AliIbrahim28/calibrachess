import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Engine } from './Engine';

/** A Stockfish that starts up properly and then only says what the test tells it to. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  sent: string[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(text: string) {
    this.sent.push(text);
    if (text === 'uci') this.say('uciok');
    if (text === 'isready') this.say('readyok');
  }
  say(...lines: string[]) {
    for (const data of lines) this.onmessage?.({ data });
  }
  terminate() {}
}

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const line = (depth: number, n: number, move: string, cp: number) =>
  `info depth ${depth} seldepth 20 multipv ${n} score cp ${cp} nodes 1 pv ${move} e7e5`;

describe('Engine.analyze when time runs out', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('window', globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const search = async (settleDepth: number | undefined, ...said: string[]) => {
    const engine = new Engine();
    await engine.init();
    const result = engine.analyze(FEN, { depth: 14, multiPV: 2, timeoutMs: 3000, settleDepth });
    await vi.advanceTimersByTimeAsync(1);
    FakeWorker.last.say(...said);
    await vi.advanceTimersByTimeAsync(3000);
    return result;
  };

  it('hands over what it found so far, if that is deep enough', async () => {
    const lines = await search(10, line(11, 1, 'e2e4', 30), line(11, 2, 'd2d4', 25));
    expect(lines?.map((l) => [l.move, l.cp])).toEqual([['e2e4', 30], ['d2d4', 25]]);
    expect(FakeWorker.last.sent.at(-1)).toBe('stop');
  });

  it('gives up on a search that is too shallow, and when nobody asked to settle', async () => {
    const shallow = [line(9, 1, 'e2e4', 30), line(9, 2, 'd2d4', 25)];
    expect(await search(10, ...shallow)).toBeNull();
    expect(await search(undefined, line(12, 1, 'e2e4', 30), line(12, 2, 'd2d4', 25))).toBeNull();
    expect(await search(10)).toBeNull();
  });

  it('does not mix two depths', async () => {
    // Depth 12 has a new best move; its second line has not arrived yet.
    const half = [line(11, 1, 'e2e4', 30), line(11, 2, 'd2d4', 25), line(12, 1, 'd2d4', 35)];
    expect(await search(10, ...half)).toBeNull();
  });
});
