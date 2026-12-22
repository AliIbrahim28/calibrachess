import { DEFAULT_POSITION } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { parseLiveGame, replayLiveGame, type StoredLiveGame } from './liveGameStorage';

const game: StoredLiveGame = {
  version: 1,
  id: 'g1',
  startedAt: '2026-12-22T00:00:00.000Z',
  startFen: DEFAULT_POSITION,
  moves: ['e2e4', 'e7e5', 'g1f3'],
  playerColor: 'w',
  botRating: 1200,
  allowTakeBacks: true,
  takeBacks: 1,
  records: [],
};

describe('live game storage', () => {
  it('comes back exactly as it was saved', () => {
    expect(parseLiveGame(JSON.stringify(game))).toEqual(game);
    expect(replayLiveGame(game)?.history()).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('ignores finished games and games with no moves', () => {
    const mate = { ...game, moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] };
    expect(parseLiveGame(JSON.stringify(mate))).toBeNull();
    expect(parseLiveGame(JSON.stringify({ ...game, moves: [] }))).toBeNull();
  });

  it('keeps the game up to a move that cannot be played', () => {
    for (const bad of ['zz', 'e1e5', 7]) {
      const raw = JSON.stringify({ ...game, moves: [...game.moves, bad, 'b8c6'] });
      expect(parseLiveGame(raw)?.moves).toEqual(game.moves);
    }
  });

  it('never crashes on garbage', () => {
    const bad = [null, '', '{', '[]', 'null', '{"version":2}', JSON.stringify({ ...game, moves: ['e2e5'] })];
    for (const raw of bad) expect(parseLiveGame(raw)).toBeNull();
  });
});
