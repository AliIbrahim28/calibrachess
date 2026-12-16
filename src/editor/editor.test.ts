import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyBackupImport,
  BACKUP_SCHEMA_VERSION,
  buildBackupPayload,
  validateBackupText,
} from '../data/exportImport';
import { filterAndSortGames, DEFAULT_HISTORY_FILTERS } from '../history/filters';
import { formatGamePgn, type SavedGame } from '../history/storage';
import { parsePgnBatch } from '../import/pgnParser';
import {
  computePlayerStats,
  isGameEligibleForPlayerStats,
} from '../stats/computeStats';
import {
  buildFen,
  computeLegalEnPassantTargets,
  extractFenFromPgnOrFen,
  mirrorEditorState,
  parseFenStrict,
  sanitizeCastlingRights,
  START_POSITION_FEN,
} from './fen';
import {
  addSavedPosition,
  deleteSavedPosition,
  loadSavedPositions,
  renameSavedPosition,
} from './positions';
import { EDITOR_TEMPLATES } from './templates';
import {
  applyValidationFix,
  isPlayable,
  validateFen,
  validatePositionState,
} from './validate';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function installMockStorage(): Storage {
  const storage = createMemoryStorage();
  vi.stubGlobal('window', { localStorage: storage });
  vi.stubGlobal('localStorage', storage);
  return storage;
}

describe('Board Editor — FEN parsing, round-trip, mirror, castling & en passant helpers', () => {
  it('round-trips FEN cleanly and mirrors colors/ranks accurately', () => {
    const fen = 'r3k2r/pppp1ppp/8/4p3/4P3/3Q4/PPPP1PPP/R3K2R w KQkq - 3 12';
    const parsed = parseFenStrict(fen);
    expect(parsed.ok).toBe(true);
    expect(buildFen(parsed.state!)).toBe(fen);

    const mirrored = mirrorEditorState(parsed.state!);
    expect(mirrored.turn).toBe('b');
    // White queen on d3 mirrors to Black queen on d6
    expect(mirrored.pieces.d3).toBeUndefined();
    expect(mirrored.pieces.d6).toEqual({ type: 'q', color: 'b' });
    expect(mirrored.castling).toEqual({
      wK: true,
      wQ: true,
      bK: true,
      bQ: true,
    });
  });

  it('rejects malformed FEN syntax with precise messages', () => {
    expect(parseFenStrict('').ok).toBe(false);
    expect(parseFenStrict('8/8/8/8/8/8/8 w - - 0 1').error).toContain('8 ranks');
    expect(parseFenStrict('8/8/8/8/8/8/8/9 w - - 0 1').error).toContain(
      'Invalid character',
    );
    expect(parseFenStrict('8/8/8/8/8/8/8/4k5 w - - 0 1').error).toContain(
      'instead of 8',
    );
    expect(parseFenStrict('8/8/8/8/8/8/8/8 x - - 0 1').error).toContain(
      'Side to move',
    );
    expect(parseFenStrict('8/8/8/8/8/8/8/8 w KQXZ - 0 1').error).toContain(
      'castling',
    );
    expect(parseFenStrict('8/8/8/8/8/8/8/8 w - z9 0 1').error).toContain(
      'en passant',
    );
  });

  it('extracts FEN from raw FEN and PGN move text', () => {
    const fromFen = extractFenFromPgnOrFen(START_POSITION_FEN);
    expect(fromFen.ok).toBe(true);
    expect(fromFen.source).toBe('fen');

    const fromPgn = extractFenFromPgnOrFen('1. e4 e5 2. Nf3 Nc6');
    expect(fromPgn.ok).toBe(true);
    expect(fromPgn.source).toBe('pgn');
    expect(fromPgn.fen).toContain('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R');
  });

  it('auto-clears impossible castling rights when king or rook is missing', () => {
    const parsed = parseFenStrict('4k3/8/8/8/8/8/8/4K2R w KQkq - 0 1');
    const { castling, cleared } = sanitizeCastlingRights(
      parsed.state!.pieces,
      parsed.state!.castling,
    );
    expect(castling).toEqual({ wK: true, wQ: false, bK: false, bQ: false });
    expect(cleared).toContain('White O-O-O');
    expect(cleared).toContain('Black O-O');
  });

  it('lists ONLY legal en passant target squares', () => {
    // White pawn on d5, Black pawn on e5, e6 & e7 empty -> e6 is legal for White to move
    const valid = parseFenStrict('4k3/8/8/3Pp3/8/8/8/4K3 w - - 0 1').state!;
    expect(computeLegalEnPassantTargets(valid.pieces, 'w')).toEqual(['e6']);

    // If e7 is occupied by a piece, e6 cannot be an en passant square
    const blocked = parseFenStrict('4k3/4n3/8/3Pp3/8/8/8/4K3 w - - 0 1').state!;
    expect(computeLegalEnPassantTargets(blocked.pieces, 'w')).toEqual([]);

    // No adjacent white pawn on rank 5 -> empty
    const noCapturer = parseFenStrict('4k3/8/8/4p3/8/8/8/4K3 w - - 0 1').state!;
    expect(computeLegalEnPassantTargets(noCapturer.pieces, 'w')).toEqual([]);
  });
});

describe('Board Editor — strict legality validator (all error & notice rules)', () => {
  it('flags missing king and two kings, with working one-click fixes', () => {
    const noWhiteKing = validateFen('4k3/8/8/8/8/8/8/8 w - - 0 1');
    expect(noWhiteKing.isLegal).toBe(false);
    expect(noWhiteKing.errors.some((e) => e.code === 'missing-king')).toBe(true);

    const parsedNoKing = parseFenStrict('4k3/8/8/8/8/8/8/8 w - - 0 1').state!;
    const fixedAdded = applyValidationFix(parsedNoKing, noWhiteKing.errors[0]);
    expect(validatePositionState(fixedAdded).isLegal).toBe(true);

    const twoWhiteKings = validateFen('4k3/8/8/8/8/8/4K3/4K3 w - - 0 1');
    expect(twoWhiteKings.isLegal).toBe(false);
    expect(twoWhiteKings.errors.some((e) => e.code === 'extra-kings')).toBe(true);

    const parsedTwo = parseFenStrict('4k3/8/8/8/8/8/4K3/4K3 w - - 0 1').state!;
    const fixedTrimmed = applyValidationFix(parsedTwo, twoWhiteKings.errors[0]);
    expect(validatePositionState(fixedTrimmed).isLegal).toBe(true);
  });

  it('rejects adjacent kings', () => {
    const res = validateFen('8/8/8/4k3/4K3/8/8/8 w - - 0 1');
    expect(res.isLegal).toBe(false);
    expect(res.errors.some((e) => e.code === 'adjacent-kings')).toBe(true);
  });

  it('rejects pawns on rank 1 or rank 8 and offers removal fix', () => {
    const res = validateFen('4k2P/8/8/8/8/8/8/p3K3 w - - 0 1');
    expect(res.isLegal).toBe(false);
    const err = res.errors.find((e) => e.code === 'pawn-back-rank');
    expect(err).toBeDefined();
    expect(err?.squares).toEqual(expect.arrayContaining(['h8', 'a1']));

    const parsed = parseFenStrict('4k2P/8/8/8/8/8/8/p3K3 w - - 0 1').state!;
    const fixed = applyValidationFix(parsed, err!);
    expect(validatePositionState(fixed).isLegal).toBe(true);
  });

  it('rejects nine pawns and > 16 pieces per side', () => {
    const ninePawns = validateFen(
      '4k3/8/8/8/8/4P3/PPPPPPPP/4K3 w - - 0 1',
    );
    expect(ninePawns.isLegal).toBe(false);
    expect(ninePawns.errors.some((e) => e.code === 'too-many-pawns')).toBe(true);

    const seventeenPieces = validateFen(
      '4k3/8/8/8/8/N7/PPPPPPPP/RNBQKBNR w - - 0 1',
    );
    expect(seventeenPieces.isLegal).toBe(false);
    expect(seventeenPieces.errors.some((e) => e.code === 'too-many-pieces')).toBe(
      true,
    );
  });

  it('enforces promotion budget (extraQ+extraR+extraB+extraN <= 8 - pawns)', () => {
    // 8 White pawns AND 2 White queens -> impossible!
    const impossiblePromo = validateFen(
      '4k3/8/8/8/8/8/PPPPPPPP/3QQK2 w - - 0 1',
    );
    expect(impossiblePromo.isLegal).toBe(false);
    expect(
      impossiblePromo.errors.some((e) => e.code === 'impossible-promotions'),
    ).toBe(true);

    // 7 White pawns AND 2 White queens -> 1 extraQ <= 8 - 7 -> legal!
    const legalPromo = validateFen(
      '4k3/8/8/8/8/8/PPPPPPP1/3QQK2 w - - 0 1',
    );
    expect(legalPromo.isLegal).toBe(true);
  });

  it('enforces the doubled-pawn capture rule (valid vs invalid)', () => {
    // White has 8 pawns total with 2 on e-file (1 capture needed), Black still has all 16 pieces -> INVALID!
    const invalidDoubled = validateFen(
      'rnbqkbnr/pppppppp/8/8/4P3/4P3/PPP2PPP/RNBQKBNR w KQkq - 0 1',
    );
    expect(invalidDoubled.isLegal).toBe(false);
    expect(invalidDoubled.errors.some((e) => e.code === 'pawn-captures')).toBe(
      true,
    );

    // Same 8 White pawns with 2 on e-file, but Black is missing 1 knight (15 pieces left) -> VALID!
    const validDoubled = validateFen(
      'r1bqkbnr/pppppppp/8/8/4P3/4P3/PPP2PPP/RNBQKBNR w KQkq - 0 1',
    );
    expect(validDoubled.isLegal).toBe(true);
  });

  it('rejects side NOT to move being in check and offers switch-turn Fix', () => {
    // White queen on e7 checks Black king on e8, but it is White's turn!
    const res = validateFen('4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1');
    expect(res.isLegal).toBe(false);
    const err = res.errors.find((e) => e.code === 'opponent-in-check');
    expect(err).toBeDefined();
    expect(err?.fixKind).toBe('switch-turn');

    const parsed = parseFenStrict('4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1').state!;
    const fixed = applyValidationFix(parsed, err!);
    expect(fixed.turn).toBe('b');
    expect(validatePositionState(fixed).isLegal).toBe(true);
  });

  it('rejects triple check and impossible double checks (two pawns, two knights, collinear sliders) while allowing legal double checks', () => {
    // Triple check on Black king e8: White rook e4, bishop b5, knight d6
    const triple = validateFen('4k3/8/3N4/1B6/4R3/8/8/4K3 b - - 0 1');
    expect(triple.isLegal).toBe(false);
    expect(triple.errors.some((e) => e.code === 'triple-check')).toBe(true);

    // Two pawns checking Black king e5 from d4 and f4
    const twoPawns = validateFen('8/8/8/4k3/3P1P2/8/8/4K3 b - - 0 1');
    expect(twoPawns.isLegal).toBe(false);
    expect(
      twoPawns.errors.some((e) => e.code === 'impossible-double-check'),
    ).toBe(true);

    // Two opposite collinear rooks checking Black king e5 from e2 and e8
    const collinear = validateFen('4R3/8/8/4k3/8/8/4R3/4K3 b - - 0 1');
    expect(collinear.isLegal).toBe(false);
    expect(
      collinear.errors.some((e) => e.code === 'impossible-double-check'),
    ).toBe(true);

    // Legal discovered double check: White knight on d6 + White rook on e1 checking Black king e8
    const legalDouble = validateFen('4k3/8/3N4/8/8/8/8/4R1K1 b - - 0 1');
    expect(legalDouble.isLegal).toBe(true);
    expect(legalDouble.isPlayable).toBe(true);
  });

  it('validates en passant target in FEN and clears invalid en passant on Fix', () => {
    const validEp = validateFen('4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1');
    expect(validEp.isLegal).toBe(true);

    const invalidEp = validateFen('4k3/8/8/8/8/8/8/4K3 w - e6 0 1');
    expect(invalidEp.isLegal).toBe(false);
    const err = invalidEp.errors.find((e) => e.code === 'invalid-en-passant');
    expect(err?.fixKind).toBe('clear-ep');

    const fixed = applyValidationFix(
      parseFenStrict('4k3/8/8/8/8/8/8/4K3 w - e6 0 1').state!,
      err!,
    );
    expect(fixed.epSquare).toBeNull();
    expect(validatePositionState(fixed).isLegal).toBe(true);
  });

  it('allows checkmate, stalemate, and insufficient material as legal with notices, while disabling Play', () => {
    // Back-rank checkmate: Black is checkmated
    const mate = isPlayable('R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1');
    expect(mate.validation.isLegal).toBe(true);
    expect(mate.playable).toBe(false);
    expect(mate.validation.terminalReason).toBe('checkmate');
    expect(mate.reason).toContain('checkmated');

    // Stalemate: Black king on h8, White queen g6, White king f7
    const stale = isPlayable('7k/5K2/6Q1/8/8/8/8/8 b - - 0 1');
    expect(stale.validation.isLegal).toBe(true);
    expect(stale.playable).toBe(false);
    expect(stale.validation.terminalReason).toBe('stalemate');
    expect(stale.reason).toContain('Stalemate');

    // Insufficient material: K vs K
    const kvk = isPlayable('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(kvk.validation.isLegal).toBe(true);
    expect(kvk.playable).toBe(false);
    expect(kvk.validation.terminalReason).toBe('insufficient');

    // Insufficient material: K+B vs K+B on SAME square color (c1 dark, f8 dark? Wait: c1=(2,0) dark, f8=(5,7) dark -> same!)
    const sameB = isPlayable('4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1');
    expect(sameB.validation.isLegal).toBe(true);
    expect(sameB.playable).toBe(false);
    expect(sameB.validation.terminalReason).toBe('insufficient');
  });

  it('passes validation for every playable built-in template', () => {
    const playableTemplates = EDITOR_TEMPLATES.filter((t) => t.isPlayableTemplate);
    expect(playableTemplates.length).toBe(5);
    for (const tpl of playableTemplates) {
      const check = isPlayable(tpl.fen);
      expect(check.validation.isLegal, tpl.label).toBe(true);
      expect(check.playable, tpl.label).toBe(true);
    }
  });
});

describe('Board Editor — History, Stats exclusion, PGN round-trip, My Positions & Backup v5', () => {
  beforeEach(() => {
    installMockStorage();
  });

  function makeCustomGame(mode: 'custom-bot' | 'custom-both', id: string): SavedGame {
    const startFen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 25';
    return {
      id,
      dateIso: '2026-05-10T10:00:00Z',
      title: 'Custom endgame',
      pgn: `[SetUp "1"]\n[FEN "${startFen}"]\n\n25. Ra8# 1-0`,
      finalFen: 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 25',
      startFen,
      customBotRating: mode === 'custom-bot' ? 1600 : null,
      playerColor: 'w',
      skillLevel: 8,
      mode,
      result: 'win',
      outcome: 'checkmate',
      resultMessage: 'Checkmate — White wins!',
      moveCount: 1,
      opening: 'Custom position',
      accuracy: mode === 'custom-bot' ? 100 : null,
      blunders: 0,
      mistakes: 0,
      inaccuracies: 0,
      takeBacks: 0,
      moveRecords: [
        {
          ply: 1,
          san: 'Ra8#',
          uci: 'a1a8',
          color: 'w',
          fenBefore: startFen,
          fenAfter: 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 25',
          evalBeforeCp: 10000,
          evalAfterCp: 10000,
          mateBefore: 1,
          mateAfter: 0,
          winPctBefore: 100,
          winPctAfter: 100,
          winPctLoss: 0,
          cpLoss: 0,
          bestMoveUci: 'a1a8',
          bestMoveSan: 'Ra8#',
          bestLineSan: ['Ra8#'],
          topLines: [],
          opponentReplyUci: null,
          class: 'best',
          flags: {
            hungPiece: false,
            missedMate: false,
            allowedMate: false,
            missedOpportunity: false,
          },
        },
      ],
    };
  }

  it('excludes custom-bot by default, includes it when includeCustom=true, and ALWAYS excludes custom-both', () => {
    const customBot = makeCustomGame('custom-bot', 'cb1');
    const customBoth = makeCustomGame('custom-both', 'cs1');

    // Default: both excluded
    expect(isGameEligibleForPlayerStats(customBot)).toBe(false);
    expect(isGameEligibleForPlayerStats(customBoth)).toBe(false);
    expect(computePlayerStats([customBot, customBoth]).gamesWithRecords).toBe(0);

    // With includeCustom: true -> custom-bot included, custom-both STILL excluded
    expect(
      isGameEligibleForPlayerStats(customBot, { includeCustom: true }),
    ).toBe(true);
    expect(
      isGameEligibleForPlayerStats(customBoth, { includeCustom: true }),
    ).toBe(false);
    expect(
      computePlayerStats([customBot, customBoth], { includeCustom: true })
        .gamesWithRecords,
    ).toBe(1);

    // History filter "custom" matches both
    const filtered = filterAndSortGames([customBot, customBoth], {
      ...DEFAULT_HISTORY_FILTERS,
      mode: 'custom',
    });
    expect(filtered).toHaveLength(2);
  });

  it('exports custom-position PGN with [SetUp "1"] and [FEN "..."] and re-imports cleanly', () => {
    const startFen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 25';
    const game = makeCustomGame('custom-bot', 'pgn1');
    game.pgn = `[SetUp "1"]\n[FEN "${startFen}"]\n\n25. Re1 Kf8 26. Re2 Kg8 27. Re8# 1-0`;
    const exportedPgn = formatGamePgn(game);
    expect(exportedPgn).toContain('[SetUp "1"]');
    expect(exportedPgn).toContain(`[FEN "${startFen}"]`);

    const parsed = parsePgnBatch(exportedPgn, 'pasted');
    expect(parsed.valid).toHaveLength(1);
    expect(parsed.valid[0].initialFen).toBe(startFen);
  });

  it('stores, renames, deletes My Positions and includes them in Backup v5 export/import without API keys', () => {
    const added = addSavedPosition({
      name: 'Back rank drill',
      fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
      note: 'Play Ra8#',
    });
    expect(added.positions).toHaveLength(1);

    const renamed = renameSavedPosition(
      added.position.id,
      'Back rank drill v2',
      'Updated note',
    );
    expect(renamed[0].name).toBe('Back rank drill v2');
    expect(renamed[0].note).toBe('Updated note');

    const backup = buildBackupPayload();
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(backup.schemaVersion).toBe(5);
    expect(backup.savedPositions).toHaveLength(1);
    expect(JSON.stringify(backup)).not.toContain('apiKey');

    const validated = validateBackupText(JSON.stringify(backup));
    expect(validated.ok).toBe(true);

    deleteSavedPosition(added.position.id);
    expect(loadSavedPositions()).toHaveLength(0);

    if (validated.ok) {
      applyBackupImport(validated.data, 'merge');
      expect(loadSavedPositions()).toHaveLength(1);
      expect(loadSavedPositions()[0].name).toBe('Back rank drill v2');
    }
  });
});
