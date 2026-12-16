import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export interface PieceOnSquare {
  type: PieceSymbol;
  color: Color;
}

export type BoardPiecesMap = Partial<Record<Square, PieceOnSquare>>;

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface EditorPositionState {
  pieces: BoardPiecesMap;
  turn: Color;
  castling: CastlingRights;
  epSquare: Square | null;
  halfmove: number;
  fullmove: number;
}

export interface StrictFenParseResult {
  ok: boolean;
  state: EditorPositionState | null;
  error: string | null;
}

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export const START_POSITION_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const EMPTY_BOARD_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

const PIECE_CHAR_MAP: Record<string, PieceOnSquare> = {
  P: { type: 'p', color: 'w' },
  N: { type: 'n', color: 'w' },
  B: { type: 'b', color: 'w' },
  R: { type: 'r', color: 'w' },
  Q: { type: 'q', color: 'w' },
  K: { type: 'k', color: 'w' },
  p: { type: 'p', color: 'b' },
  n: { type: 'n', color: 'b' },
  b: { type: 'b', color: 'b' },
  r: { type: 'r', color: 'b' },
  q: { type: 'q', color: 'b' },
  k: { type: 'k', color: 'b' },
};

export function pieceToFenChar(piece: PieceOnSquare): string {
  return piece.color === 'w'
    ? piece.type.toUpperCase()
    : piece.type.toLowerCase();
}

export function squareToCoords(square: Square): { file: number; rank: number } {
  return {
    file: square.charCodeAt(0) - 97, // 0..7 (a..h)
    rank: Number(square[1]) - 1, // 0..7 (1..8)
  };
}

export function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

export function clonePieces(pieces: BoardPiecesMap): BoardPiecesMap {
  const copy: BoardPiecesMap = {};
  for (const [sq, p] of Object.entries(pieces)) {
    if (p) {
      copy[sq as Square] = { type: p.type, color: p.color };
    }
  }
  return copy;
}

export function cloneEditorState(state: EditorPositionState): EditorPositionState {
  return {
    pieces: clonePieces(state.pieces),
    turn: state.turn,
    castling: { ...state.castling },
    epSquare: state.epSquare,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

/**
 * Strictly parses a FEN string (accepts 6 fields, or 4 fields with default 0 1 counters)
 * and reports precise human-readable syntax errors for any invalid part.
 */
export function parseFenStrict(rawFen: string): StrictFenParseResult {
  const trimmed = String(rawFen ?? '').trim();
  if (!trimmed) {
    return { ok: false, state: null, error: 'FEN is empty.' };
  }

  const fields = trimmed.split(/\s+/);
  if (fields.length !== 6 && fields.length !== 4) {
    return {
      ok: false,
      state: null,
      error: `FEN must have 6 space-separated fields (found ${fields.length}).`,
    };
  }

  const [placement, turnRaw, castlingRaw, epRaw, halfRaw = '0', fullRaw = '1'] =
    fields;

  // 1) Piece placement: 8 ranks separated by '/'
  const rankStrings = placement.split('/');
  if (rankStrings.length !== 8) {
    return {
      ok: false,
      state: null,
      error: `Board placement must have 8 ranks separated by "/" (found ${rankStrings.length}).`,
    };
  }

  const pieces: BoardPiecesMap = {};
  for (let rIdx = 0; rIdx < 8; rIdx += 1) {
    const rankStr = rankStrings[rIdx];
    const rankNum = 8 - rIdx;
    if (!rankStr) {
      return {
        ok: false,
        state: null,
        error: `Rank ${rankNum} is empty in the FEN placement.`,
      };
    }
    let fileIdx = 0;
    for (let i = 0; i < rankStr.length; i += 1) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        fileIdx += Number(ch);
      } else if (PIECE_CHAR_MAP[ch]) {
        if (fileIdx >= 8) {
          return {
            ok: false,
            state: null,
            error: `Rank ${rankNum} has more than 8 squares.`,
          };
        }
        const sq = `${FILES[fileIdx]}${rankNum}` as Square;
        pieces[sq] = { ...PIECE_CHAR_MAP[ch] };
        fileIdx += 1;
      } else {
        return {
          ok: false,
          state: null,
          error: `Invalid character "${ch}" on rank ${rankNum}. Use pieces PNBRQKpnbrqk or digits 1-8.`,
        };
      }
    }
    if (fileIdx !== 8) {
      return {
        ok: false,
        state: null,
        error: `Rank ${rankNum} adds up to ${fileIdx} squares instead of 8.`,
      };
    }
  }

  // 2) Active color
  if (turnRaw !== 'w' && turnRaw !== 'b') {
    return {
      ok: false,
      state: null,
      error: `Side to move must be "w" or "b" (found "${turnRaw}").`,
    };
  }

  // 3) Castling rights
  const castling: CastlingRights = {
    wK: false,
    wQ: false,
    bK: false,
    bQ: false,
  };
  if (castlingRaw !== '-') {
    const seen = new Set<string>();
    for (const ch of castlingRaw) {
      if (ch !== 'K' && ch !== 'Q' && ch !== 'k' && ch !== 'q') {
        return {
          ok: false,
          state: null,
          error: `Invalid castling character "${ch}". Use K, Q, k, q, or "-".`,
        };
      }
      if (seen.has(ch)) {
        return {
          ok: false,
          state: null,
          error: `Duplicate castling right "${ch}" in FEN.`,
        };
      }
      seen.add(ch);
      if (ch === 'K') castling.wK = true;
      if (ch === 'Q') castling.wQ = true;
      if (ch === 'k') castling.bK = true;
      if (ch === 'q') castling.bQ = true;
    }
  }

  // 4) En passant target square
  let epSquare: Square | null = null;
  if (epRaw !== '-') {
    if (!/^[a-h][1-8]$/.test(epRaw)) {
      return {
        ok: false,
        state: null,
        error: `Invalid en passant square "${epRaw}". Use a square like e3 or e6, or "-".`,
      };
    }
    epSquare = epRaw as Square;
  }

  // 5) Halfmove clock
  if (!/^\d+$/.test(halfRaw)) {
    return {
      ok: false,
      state: null,
      error: `Halfmove clock must be a non-negative integer (found "${halfRaw}").`,
    };
  }
  const halfmove = Number.parseInt(halfRaw, 10);
  if (!Number.isFinite(halfmove) || halfmove < 0 || halfmove > 500) {
    return {
      ok: false,
      state: null,
      error: `Halfmove clock "${halfRaw}" is out of range (0 to 500).`,
    };
  }

  // 6) Fullmove number
  if (!/^\d+$/.test(fullRaw)) {
    return {
      ok: false,
      state: null,
      error: `Move number must be a positive integer (found "${fullRaw}").`,
    };
  }
  const fullmove = Number.parseInt(fullRaw, 10);
  if (!Number.isFinite(fullmove) || fullmove < 1 || fullmove > 999) {
    return {
      ok: false,
      state: null,
      error: `Move number "${fullRaw}" must be between 1 and 999.`,
    };
  }

  return {
    ok: true,
    state: {
      pieces,
      turn: turnRaw,
      castling,
      epSquare,
      halfmove,
      fullmove,
    },
    error: null,
  };
}

/**
 * Serializes an EditorPositionState into a standard 6-field FEN string.
 */
export function buildFen(state: EditorPositionState): string {
  const rankParts: string[] = [];
  for (let rIdx = 0; rIdx < 8; rIdx += 1) {
    const rankNum = 8 - rIdx;
    let rankStr = '';
    let emptyRun = 0;
    for (let fIdx = 0; fIdx < 8; fIdx += 1) {
      const sq = `${FILES[fIdx]}${rankNum}` as Square;
      const p = state.pieces[sq];
      if (!p) {
        emptyRun += 1;
      } else {
        if (emptyRun > 0) {
          rankStr += String(emptyRun);
          emptyRun = 0;
        }
        rankStr += pieceToFenChar(p);
      }
    }
    if (emptyRun > 0) {
      rankStr += String(emptyRun);
    }
    rankParts.push(rankStr);
  }

  let castlingStr = '';
  if (state.castling.wK) castlingStr += 'K';
  if (state.castling.wQ) castlingStr += 'Q';
  if (state.castling.bK) castlingStr += 'k';
  if (state.castling.bQ) castlingStr += 'q';
  if (!castlingStr) castlingStr = '-';

  const epStr = state.epSquare ?? '-';
  const half = Math.max(0, Math.min(500, Math.floor(state.halfmove || 0)));
  const full = Math.max(1, Math.min(999, Math.floor(state.fullmove || 1)));

  return `${rankParts.join('/')} ${state.turn} ${castlingStr} ${epStr} ${half} ${full}`;
}

/**
 * Returns which castling rights are physically possible given the current board pieces.
 */
export function computeAvailableCastling(
  pieces: BoardPiecesMap,
): CastlingRights {
  const wKingHome = pieces.e1?.color === 'w' && pieces.e1?.type === 'k';
  const bKingHome = pieces.e8?.color === 'b' && pieces.e8?.type === 'k';
  return {
    wK: wKingHome && pieces.h1?.color === 'w' && pieces.h1?.type === 'r',
    wQ: wKingHome && pieces.a1?.color === 'w' && pieces.a1?.type === 'r',
    bK: bKingHome && pieces.h8?.color === 'b' && pieces.h8?.type === 'r',
    bQ: bKingHome && pieces.a8?.color === 'b' && pieces.a8?.type === 'r',
  };
}

/**
 * Clears any castling right whose king or rook is no longer on its home square.
 */
export function sanitizeCastlingRights(
  pieces: BoardPiecesMap,
  castling: CastlingRights,
): { castling: CastlingRights; cleared: string[] } {
  const avail = computeAvailableCastling(pieces);
  const cleared: string[] = [];
  const next: CastlingRights = {
    wK: castling.wK && avail.wK,
    wQ: castling.wQ && avail.wQ,
    bK: castling.bK && avail.bK,
    bQ: castling.bQ && avail.bQ,
  };
  if (castling.wK && !next.wK) cleared.push('White O-O');
  if (castling.wQ && !next.wQ) cleared.push('White O-O-O');
  if (castling.bK && !next.bK) cleared.push('Black O-O');
  if (castling.bQ && !next.bQ) cleared.push('Black O-O-O');
  return { castling: next, cleared };
}

/**
 * Computes ONLY the legal en passant target squares for the current board and side to move:
 * - White to move: target on rank 6 (`<file>6`), black pawn on `<file>5`, `<file>6` & `<file>7` empty,
 *   and at least one adjacent white pawn on rank 5 that can capture en passant.
 * - Black to move: target on rank 3 (`<file>3`), white pawn on `<file>4`, `<file>3` & `<file>2` empty,
 *   and at least one adjacent black pawn on rank 4 that can capture en passant.
 */
export function computeLegalEnPassantTargets(
  pieces: BoardPiecesMap,
  turn: Color,
): Square[] {
  const targets: Square[] = [];
  const enemy: Color = turn === 'w' ? 'b' : 'w';
  const targetRank = turn === 'w' ? 6 : 3;
  const pawnRank = turn === 'w' ? 5 : 4;
  const originRank = turn === 'w' ? 7 : 2;

  for (let f = 0; f < 8; f += 1) {
    const fileChar = FILES[f];
    const targetSq = `${fileChar}${targetRank}` as Square;
    const enemyPawnSq = `${fileChar}${pawnRank}` as Square;
    const originSq = `${fileChar}${originRank}` as Square;

    const enemyPawn = pieces[enemyPawnSq];
    if (!enemyPawn || enemyPawn.color !== enemy || enemyPawn.type !== 'p') {
      continue;
    }
    if (pieces[targetSq] || pieces[originSq]) {
      continue;
    }

    // Must have an adjacent capturing pawn of `turn` on `pawnRank`
    let hasCapturer = false;
    if (f > 0) {
      const leftSq = `${FILES[f - 1]}${pawnRank}` as Square;
      const leftP = pieces[leftSq];
      if (leftP && leftP.color === turn && leftP.type === 'p') {
        hasCapturer = true;
      }
    }
    if (!hasCapturer && f < 7) {
      const rightSq = `${FILES[f + 1]}${pawnRank}` as Square;
      const rightP = pieces[rightSq];
      if (rightP && rightP.color === turn && rightP.type === 'p') {
        hasCapturer = true;
      }
    }

    if (hasCapturer) {
      targets.push(targetSq);
    }
  }

  return targets;
}

/**
 * Mirrors a position by swapping piece colors, flipping ranks (1<->8),
 * swapping castling rights, flipping turn, and mirroring any en passant square.
 */
export function mirrorEditorState(
  state: EditorPositionState,
): EditorPositionState {
  const nextPieces: BoardPiecesMap = {};
  for (const [sq, piece] of Object.entries(state.pieces)) {
    if (!piece) continue;
    const file = sq[0];
    const rank = Number(sq[1]);
    const flippedRank = 9 - rank;
    const mirroredSq = `${file}${flippedRank}` as Square;
    nextPieces[mirroredSq] = {
      type: piece.type,
      color: piece.color === 'w' ? 'b' : 'w',
    };
  }

  let mirroredEp: Square | null = null;
  if (state.epSquare) {
    const file = state.epSquare[0];
    const rank = Number(state.epSquare[1]);
    mirroredEp = `${file}${9 - rank}` as Square;
  }

  const nextTurn: Color = state.turn === 'w' ? 'b' : 'w';
  const { castling } = sanitizeCastlingRights(nextPieces, {
    wK: state.castling.bK,
    wQ: state.castling.bQ,
    bK: state.castling.wK,
    bQ: state.castling.wQ,
  });

  const legalEps = computeLegalEnPassantTargets(nextPieces, nextTurn);

  return {
    pieces: nextPieces,
    turn: nextTurn,
    castling,
    epSquare: mirroredEp && legalEps.includes(mirroredEp) ? mirroredEp : null,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

/**
 * Accepts either a FEN string OR a PGN text (with optional [FEN "..."] header and/or moves)
 * and extracts the resulting FEN string.
 */
export function extractFenFromPgnOrFen(rawText: string): {
  ok: boolean;
  fen: string | null;
  source: 'fen' | 'pgn' | null;
  error: string | null;
} {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      fen: null,
      source: null,
      error: 'Paste a FEN or PGN first.',
    };
  }

  // First try direct strict FEN if it looks like a single line without PGN tags
  if (!trimmed.includes('\n') && !trimmed.startsWith('[')) {
    const fenCheck = parseFenStrict(trimmed);
    if (fenCheck.ok && fenCheck.state) {
      return {
        ok: true,
        fen: buildFen(fenCheck.state),
        source: 'fen',
        error: null,
      };
    }
    // If it contains slashes (definitely meant to be a FEN), return the exact FEN error!
    if (trimmed.includes('/')) {
      return {
        ok: false,
        fen: null,
        source: 'fen',
        error: fenCheck.error ?? 'Invalid FEN syntax.',
      };
    }
  }

  // Otherwise try loading as PGN with chess.js
  try {
    const chess = new Chess();
    chess.loadPgn(trimmed);
    return {
      ok: true,
      fen: chess.fen(),
      source: 'pgn',
      error: null,
    };
  } catch {
    // Check if there is a [FEN "..."] tag inside the PGN we can still inspect
    const fenMatch = trimmed.match(/\[FEN\s+"([^"]+)"\]/i);
    if (fenMatch?.[1]) {
      const fenCheck = parseFenStrict(fenMatch[1]);
      if (fenCheck.ok && fenCheck.state) {
        return {
          ok: true,
          fen: buildFen(fenCheck.state),
          source: 'fen',
          error: null,
        };
      }
      return {
        ok: false,
        fen: null,
        source: 'fen',
        error: fenCheck.error ?? 'The [FEN] header in the PGN is invalid.',
      };
    }
    return {
      ok: false,
      fen: null,
      source: null,
      error:
        'Could not parse as a valid FEN or PGN. Check the piece placement or move notation.',
    };
  }
}

export function createStartEditorState(): EditorPositionState {
  const parsed = parseFenStrict(START_POSITION_FEN);
  return parsed.state!;
}

export function createEmptyEditorState(): EditorPositionState {
  return {
    pieces: {},
    turn: 'w',
    castling: { wK: false, wQ: false, bK: false, bQ: false },
    epSquare: null,
    halfmove: 0,
    fullmove: 1,
  };
}
