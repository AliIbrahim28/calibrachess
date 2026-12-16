import { beforeEach, describe, expect, it } from 'vitest';
import { GEMINI_CONFIG_STORAGE_KEY } from '../ai/gemini';
import {
  HISTORY_STORAGE_KEY,
  loadSavedGames,
  persistSavedGames,
  type SavedGame,
} from '../history/storage';
import {
  applyBackupImport,
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  MAX_IMPORT_BYTES,
  validateBackupText,
} from './exportImport';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function makeGame(id: string): SavedGame {
  return {
    id,
    dateIso: '2026-12-01T10:00:00.000Z',
    title: '',
    pgn: '1. e4 e5',
    finalFen: '',
    playerColor: 'w',
    skillLevel: 10,
    mode: 'coach',
    result: 'win',
    outcome: 'checkmate',
    resultMessage: 'Checkmate — White wins!',
    moveCount: 1,
    opening: "King's Pawn Game",
    accuracy: 90,
    blunders: 0,
    mistakes: 0,
    inaccuracies: 0,
    takeBacks: 0,
    moveRecords: [],
  };
}

describe('data/exportImport.ts — backup export, validation, merge/replace, and API key stripping', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('never exports the Gemini API key in the backup JSON', () => {
    const secretKey = 'AIzaSuperSecretNeverExport12345';
    storage.setItem(
      GEMINI_CONFIG_STORAGE_KEY,
      JSON.stringify({
        enabled: true,
        apiKey: secretKey,
        model: 'gemini-3.5-flash-lite',
      }),
    );
    persistSavedGames([makeGame('g-export-1')], HISTORY_STORAGE_KEY);

    const backup = buildBackupPayload(new Date('2026-12-08T12:00:00Z'));
    const serialized = JSON.stringify(backup);

    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(backup.games).toHaveLength(1);
    expect(backup.settings.gemini?.model).toBe('gemini-3.5-flash-lite');
    expect(serialized).not.toContain(secretKey);
    expect(serialized).not.toContain('apiKey');
  });

  it('validates good files and rejects corrupted JSON, wrong schema versions, and oversized files', () => {
    const validPayload = JSON.stringify({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: '2026-12-08T12:00:00.000Z',
      games: [makeGame('ok-1')],
      settings: {},
      solvedPractice: {},
    });
    const okRes = validateBackupText(validPayload);
    expect(okRes.ok).toBe(true);

    // Corrupted JSON
    const corrupt = validateBackupText('{broken-json');
    expect(corrupt.ok).toBe(false);

    // Wrong schema version
    const wrongVer = validateBackupText(
      JSON.stringify({ schemaVersion: 99, games: [] }),
    );
    expect(wrongVer.ok).toBe(false);
    if (!wrongVer.ok) {
      expect(wrongVer.error).toContain('Unsupported backup schema version');
    }

    // Oversized file (> 20 MB)
    const oversized = validateBackupText(validPayload, MAX_IMPORT_BYTES + 1);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) {
      expect(oversized.error).toContain('20 MB');
    }
  });

  it('merges skipping duplicate game IDs and replaces while preserving local Gemini API key', () => {
    const secretKey = 'AIzaKeepMyLocalKey999';
    storage.setItem(
      GEMINI_CONFIG_STORAGE_KEY,
      JSON.stringify({ enabled: true, apiKey: secretKey, model: 'old-model' }),
    );
    persistSavedGames([makeGame('g1'), makeGame('g2')], HISTORY_STORAGE_KEY);

    const incoming = validateBackupText(
      JSON.stringify({
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: '2026-12-08T12:00:00.000Z',
        games: [makeGame('g2'), makeGame('g3')],
        settings: {
          gemini: { enabled: true, model: 'gemini-3.5-flash-lite' },
        },
        solvedPractice: {},
      }),
    );
    expect(incoming.ok).toBe(true);
    if (!incoming.ok) return;

    const mergeSummary = applyBackupImport(incoming.data, 'merge');
    expect(mergeSummary.importedGames).toBe(1);
    expect(mergeSummary.skippedDuplicates).toBe(1);
    expect(loadSavedGames(HISTORY_STORAGE_KEY)).toHaveLength(3);

    const replaceSummary = applyBackupImport(incoming.data, 'replace');
    expect(replaceSummary.importedGames).toBe(2);
    expect(loadSavedGames(HISTORY_STORAGE_KEY)).toHaveLength(2);

    // Local Gemini API key was preserved on replace!
    const storedGemini = JSON.parse(
      storage.getItem(GEMINI_CONFIG_STORAGE_KEY)!,
    ) as { apiKey?: string; model?: string };
    expect(storedGemini.apiKey).toBe(secretKey);
    expect(storedGemini.model).toBe('gemini-3.5-flash-lite');
  });
});
