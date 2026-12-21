import { describe, expect, it } from 'vitest';
import { DEFAULT_SOUND_SETTINGS } from './sounds';
import {
  mergeLegacyPuzzleMute,
  parseSoundSettings,
  serializeSoundSettings,
  SOUND_SETTINGS_VERSION,
} from './soundSettingsModel';

describe('sound settings migration (v1 -> v2)', () => {
  it('uses the defaults when nothing is saved, without writing anything', () => {
    expect(parseSoundSettings(null)).toEqual({
      settings: DEFAULT_SOUND_SETTINGS,
      migrated: false,
    });
    expect(DEFAULT_SOUND_SETTINGS.volume).toBe(0.6);
    expect(DEFAULT_SOUND_SETTINGS.muted).toBe(false);
  });

  it('never crashes on garbage and rewrites it with the defaults', () => {
    for (const raw of ['{oops', '42', '"text"', '[]', 'null']) {
      const result = parseSoundSettings(raw);
      expect(result.settings).toEqual(DEFAULT_SOUND_SETTINGS);
      expect(result.migrated).toBe(true);
    }
  });

  it('keeps a v1 choice, adds volume and mute, and quiets the best/good/inaccuracy chimes', () => {
    const v1 = JSON.stringify({
      moveAndCapture: false,
      check: true,
      gameOver: false,
      moveRanks: true,
      ranks: {
        great: true,
        best: true,
        good: true,
        inaccuracy: true,
        mistake: false,
        blunder: true,
      },
    });
    const { settings, migrated } = parseSoundSettings(v1);
    expect(migrated).toBe(true);
    expect(settings.moveAndCapture).toBe(false);
    expect(settings.gameOver).toBe(false);
    // Brilliant and Excellent came later: they follow Great and Best.
    expect(settings.ranks).toEqual({
      brilliant: true,
      great: true,
      best: false,
      excellent: false,
      good: false,
      inaccuracy: false,
      mistake: false,
      blunder: true,
    });
    expect(settings.volume).toBe(0.6);
    expect(settings.muted).toBe(false);
  });

  it('gives ratings added later the choice made for their neighbour', () => {
    const { brilliant: _b, excellent: _e, ...older } = DEFAULT_SOUND_SETTINGS.ranks;
    const load = (ranks: object) =>
      parseSoundSettings(JSON.stringify({ version: SOUND_SETTINGS_VERSION, ranks })).settings.ranks;
    expect(load({ ...older, great: false, best: true })).toMatchObject({
      brilliant: false,
      excellent: true,
    });
    expect(load({ ...older, great: false, brilliant: true }).brilliant).toBe(true);
  });

  it('reads a v2 save as is, including chimes the player turned back on', () => {
    const saved = {
      ...DEFAULT_SOUND_SETTINGS,
      ranks: { ...DEFAULT_SOUND_SETTINGS.ranks, good: true },
      volume: 0.35,
      muted: true,
    };
    const { settings, migrated } = parseSoundSettings(serializeSoundSettings(saved));
    expect(migrated).toBe(false);
    expect(settings).toEqual(saved);
  });

  it('clamps a bad volume and ignores wrong types field by field', () => {
    const raw = JSON.stringify({
      version: SOUND_SETTINGS_VERSION,
      volume: 7,
      muted: 'yes',
      check: 0,
      ranks: 'loud',
    });
    const { settings } = parseSoundSettings(raw);
    expect(settings.volume).toBe(1);
    expect(settings.muted).toBe(false);
    expect(settings.check).toBe(DEFAULT_SOUND_SETTINGS.check);
    expect(settings.ranks).toEqual(DEFAULT_SOUND_SETTINGS.ranks);
    expect(parseSoundSettings(JSON.stringify({ version: 2, volume: Number.NaN })).settings.volume).toBe(0.6);
  });

  it('writes the version flag', () => {
    expect(JSON.parse(serializeSoundSettings(DEFAULT_SOUND_SETTINGS)).version).toBe(2);
  });
});

describe('mergeLegacyPuzzleMute', () => {
  const base = parseSoundSettings(null).settings;
  it('does nothing without the old key', () => {
    expect(mergeLegacyPuzzleMute(base, null)).toEqual({ settings: base, changed: false });
  });
  it('carries an old Puzzles mute over', () => {
    const { settings, changed } = mergeLegacyPuzzleMute(base, 'true');
    expect(settings.muted).toBe(true);
    expect(changed).toBe(true);
  });
  it('drops an old unmuted or garbage value without unmuting', () => {
    const muted = { ...base, muted: true };
    expect(mergeLegacyPuzzleMute(muted, 'false')).toEqual({ settings: muted, changed: true });
    expect(mergeLegacyPuzzleMute(base, '{bad')).toEqual({ settings: base, changed: true });
  });
});
