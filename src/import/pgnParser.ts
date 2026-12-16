import { Chess, DEFAULT_POSITION, type Color } from 'chess.js';
import type { GameOutcome } from '../game/types';
import { detectOpeningName } from '../history/openings';

export type ImportSource = 'chess.com' | 'lichess' | 'file' | 'pasted';
export type ImportTimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily' | 'unknown';
export type ImportSideChoice = 'w' | 'b' | 'neither';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_UPLOAD_GAMES = 200;
export const MAX_BATCH_IMPORT = 20;
export const MIN_IMPORT_PLIES = 4;

export interface ParsedImportGame {
  tempId: string;
  source: ImportSource;
  url: string | null;
  pgn: string;
  headers: Record<string, string>;
  whiteName: string;
  blackName: string;
  whiteRating: number | null;
  blackRating: number | null;
  dateIso: string;
  dateDisplay: string;
  opening: string;
  eco: string | null;
  timeClass: ImportTimeClass;
  timeControl: string | null;
  resultTag: '1-0' | '0-1' | '1/2-1/2';
  winner: Color | null;
  outcome: GameOutcome;
  resultReason: string;
  initialFen: string;
  finalFen: string;
  movesSan: string[];
  plyCount: number;
  moveCount: number;
  /** Remaining clock seconds per 1-based ply, when {[%clk ...]} comments exist. */
  clockSecondsByPly: Record<number, number>;
  /** Deduplication fingerprint: normalized players + date + move SAN sequence. */
  fingerprint: string;
}

export interface SkippedImportGame {
  index: number; // 1-based game index in file/paste
  label: string;
  reason: string;
  isVariant?: boolean;
}

export interface PgnBatchParseResult {
  valid: ParsedImportGame[];
  skipped: SkippedImportGame[];
  truncatedByLimit: boolean;
}

/**
 * Strips control characters, collapses whitespace, and caps length for any
 * external string (usernames, event names, openings, comments).
 */
export function sanitizeExternalText(
  raw: unknown,
  maxLength: number = 80,
): string {
  if (typeof raw !== 'string') return '';
  let cleaned = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) {
      cleaned += ' ';
    } else {
      cleaned += raw[i];
    }
  }
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

export function sanitizeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString().slice(0, 300);
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeUrlForDedup(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

export function computeGameFingerprint(params: {
  whiteName: string;
  blackName: string;
  dateIso: string;
  movesSan: string[];
}): string {
  const w = params.whiteName.trim().toLowerCase();
  const b = params.blackName.trim().toLowerCase();
  const day = params.dateIso.slice(0, 10);
  const moves = params.movesSan.join(' ');
  return `${w}|${b}|${day}|${moves}`;
}

/**
 * Splits a multi-game PGN document into individual raw PGN strings.
 * Handles UTF-8 BOM, Windows CRLF/CR line endings, blank lines inside headers
 * or between games, and header-less bare movetext.
 */
export function splitPgnGames(rawInput: string): string[] {
  const cleaned = rawInput.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  const games: string[] = [];
  let current: string[] = [];
  let hasSeenMovetext = false;

  const isHeaderLine = (line: string) =>
    /^\s*\[[A-Za-z0-9_]+\s+"(?:\\.|[^"\\])*"\]\s*$/.test(line);

  for (const line of lines) {
    const trimmed = line.trim();
    if (isHeaderLine(line)) {
      if (hasSeenMovetext && current.length > 0) {
        const block = current.join('\n').trim();
        if (block) games.push(block);
        current = [line];
        hasSeenMovetext = false;
      } else {
        current.push(line);
      }
    } else {
      if (trimmed.length > 0) {
        hasSeenMovetext = true;
      }
      current.push(line);
    }
  }

  const tail = current.join('\n').trim();
  if (tail) games.push(tail);

  return games;
}

export function parsePgnHeaders(rawGame: string): {
  headers: Record<string, string>;
  movetext: string;
} {
  const headers: Record<string, string> = {};
  const lines = rawGame.split('\n');
  const bodyLines: string[] = [];
  let inHeaders = true;

  for (const line of lines) {
    const match = /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]\s*$/.exec(line);
    if (inHeaders && match) {
      const key = match[1];
      const val = match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      headers[key] = sanitizeExternalText(val, 240);
    } else {
      if (line.trim().length > 0) {
        inHeaders = false;
      }
      if (!inHeaders) {
        bodyLines.push(line);
      }
    }
  }

  return {
    headers,
    movetext: bodyLines.join('\n').trim(),
  };
}

/**
 * Parses a PGN clock string like "0:09:58.4", "1:02:05", or "05:30" into seconds.
 */
export function parseClockTokenToSeconds(raw: string): number | null {
  const cleaned = raw.trim();
  const parts = cleaned.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 3) {
    return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 10) / 10;
  }
  if (parts.length === 2) {
    return Math.round((parts[0] * 60 + parts[1]) * 10) / 10;
  }
  if (parts.length === 1) {
    return Math.round(parts[0] * 10) / 10;
  }
  return null;
}

/**
 * Strips nested parenthesized variations `(...)` outside of `{...}` comments.
 */
function stripVariationsPreservingComments(movetext: string): string {
  let out = '';
  let inBrace = false;
  let parenDepth = 0;

  for (let i = 0; i < movetext.length; i += 1) {
    const ch = movetext[i];
    if (inBrace) {
      if (parenDepth === 0) out += ch;
      if (ch === '}') inBrace = false;
      continue;
    }
    if (ch === '{') {
      inBrace = true;
      if (parenDepth === 0) out += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth -= 1;
      continue;
    }
    if (parenDepth === 0) {
      out += ch;
    }
  }
  return out;
}

/**
 * Extracts mainline SAN tokens and optional {[%clk ...]} remaining seconds per ply.
 */
export function extractMainlineTokensAndClocks(movetext: string): {
  sanTokens: string[];
  clockSecondsByPly: Record<number, number>;
} {
  // Remove semicolon-to-EOL comments first
  const withoutSemi = movetext.replace(/;[^\n]*/g, ' ');
  const mainOnly = stripVariationsPreservingComments(withoutSemi);

  const sanTokens: string[] = [];
  const clockSecondsByPly: Record<number, number> = {};

  const tokenRegex = /\{[^}]*\}|\$\d+|\S+/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(mainOnly)) !== null) {
    const token = match[0];

    // Brace comment: inspect for [%clk ...] and attach to the last parsed ply
    if (token.startsWith('{')) {
      if (sanTokens.length > 0) {
        const clkMatch = /\[%clk\s+([0-9:.]+)\]/i.exec(token);
        if (clkMatch) {
          const secs = parseClockTokenToSeconds(clkMatch[1]);
          if (secs !== null) {
            clockSecondsByPly[sanTokens.length] = secs;
          }
        }
      }
      continue;
    }

    // NAG ($1, $2, etc.)
    if (token.startsWith('$')) continue;

    // Result tokens
    if (
      token === '1-0' ||
      token === '0-1' ||
      token === '1/2-1/2' ||
      token === '*'
    ) {
      continue;
    }

    // Move numbers like "1.", "12...", "1...e5" or "1.e4"
    const strippedMoveNum = token.replace(/^\d+\.{1,3}/, '');
    if (!strippedMoveNum) continue;

    // Strip trailing PGN annotation glyphs (!, ?, !!, ??, !?, ?!)
    const cleanedSan = strippedMoveNum.replace(/[!?]+$/g, '');
    if (!cleanedSan || /^\.{1,3}$/.test(cleanedSan)) continue;

    sanTokens.push(cleanedSan);
  }

  return { sanTokens, clockSecondsByPly };
}

export function detectUnsupportedVariant(
  headers: Record<string, string>,
  rulesField?: string,
): string | null {
  if (rulesField && rulesField.trim().toLowerCase() !== 'chess') {
    return sanitizeExternalText(rulesField, 40);
  }

  const variantHeader = (headers.Variant ?? '').trim();
  if (variantHeader) {
    const lower = variantHeader.toLowerCase();
    if (
      lower !== 'standard' &&
      lower !== 'chess' &&
      lower !== 'from position'
    ) {
      return sanitizeExternalText(variantHeader, 40);
    }
  }

  const eventHeader = (headers.Event ?? '').toLowerCase();
  const knownVariants: [string, string][] = [
    ['chess960', 'Chess960'],
    ['fischer random', 'Chess960'],
    ['crazyhouse', 'Crazyhouse'],
    ['bughouse', 'Bughouse'],
    ['threecheck', 'Three-Check'],
    ['three-check', 'Three-Check'],
    ['3check', 'Three-Check'],
    ['king of the hill', 'King of the Hill'],
    ['antichess', 'Antichess'],
    ['atomic', 'Atomic'],
    ['horde', 'Horde'],
    ['racing kings', 'Racing Kings'],
  ];
  for (const [needle, label] of knownVariants) {
    if (eventHeader.includes(needle)) return label;
  }

  return null;
}

export function parseTimeClassFromControl(
  timeControl?: string | null,
  explicitClass?: string | null,
): ImportTimeClass {
  if (explicitClass) {
    const lower = explicitClass.toLowerCase().trim();
    if (
      lower === 'bullet' ||
      lower === 'blitz' ||
      lower === 'rapid' ||
      lower === 'daily'
    ) {
      return lower;
    }
    if (lower === 'correspondence') return 'daily';
    if (lower === 'classical') return 'rapid';
    if (lower === 'ultrabullet') return 'bullet';
  }

  if (!timeControl) return 'unknown';
  const tc = timeControl.trim();
  if (!tc || tc === '-' || tc === '?') return 'unknown';
  if (tc.includes('/')) return 'daily';

  const [baseRaw, incRaw] = tc.split('+');
  const base = Number.parseInt(baseRaw ?? '', 10);
  const inc = Number.parseInt(incRaw ?? '0', 10) || 0;
  if (Number.isNaN(base) || base <= 0) return 'unknown';

  // Estimated 40-move game duration in seconds (standard FIDE/Lichess/chess.com heuristic)
  const estSeconds = base + inc * 40;
  if (estSeconds < 180) return 'bullet';
  if (estSeconds < 600) return 'blitz';
  if (estSeconds < 86400) return 'rapid';
  return 'daily';
}

export function mapChesscomResultReason(
  whiteResultRaw?: string,
  blackResultRaw?: string,
  resultHeader?: string,
  terminationHeader?: string,
): {
  winner: Color | null;
  resultTag: '1-0' | '0-1' | '1/2-1/2';
  outcome: GameOutcome;
  reason: string;
} {
  const wr = (whiteResultRaw ?? '').toLowerCase().trim();
  const br = (blackResultRaw ?? '').toLowerCase().trim();

  let winner: Color | null = null;
  if (wr === 'win' || resultHeader === '1-0') winner = 'w';
  else if (br === 'win' || resultHeader === '0-1') winner = 'b';

  const resultTag: '1-0' | '0-1' | '1/2-1/2' =
    winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2';

  const codes = [wr, br].filter(Boolean);
  const hasCode = (c: string) => codes.includes(c);

  if (hasCode('timevsinsufficient')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_insufficient',
      reason: 'Timeout vs insufficient material',
    };
  }
  if (hasCode('checkmated')) {
    return { winner, resultTag, outcome: 'checkmate', reason: 'Checkmate' };
  }
  if (hasCode('resigned')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Resignation' };
  }
  if (hasCode('timeout')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Timeout' };
  }
  if (hasCode('abandoned')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Abandoned' };
  }
  if (hasCode('stalemate')) {
    return { winner: null, resultTag: '1/2-1/2', outcome: 'stalemate', reason: 'Stalemate' };
  }
  if (hasCode('repetition')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_threefold',
      reason: 'Repetition',
    };
  }
  if (hasCode('agreed')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw',
      reason: 'Agreement',
    };
  }
  if (hasCode('insufficient')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_insufficient',
      reason: 'Insufficient material',
    };
  }
  if (hasCode('50move')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_fifty_move',
      reason: 'Fifty-move rule',
    };
  }

  // Fallback: inspect PGN Termination header
  const term = (terminationHeader ?? '').toLowerCase();
  if (term.includes('checkmate') || term.includes('mate')) {
    return { winner, resultTag, outcome: 'checkmate', reason: 'Checkmate' };
  }
  if (term.includes('resign')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Resignation' };
  }
  if (term.includes('time') && term.includes('insufficient')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_insufficient',
      reason: 'Timeout vs insufficient material',
    };
  }
  if (term.includes('time') || term.includes('forfeit')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Timeout' };
  }
  if (term.includes('abandon')) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Abandoned' };
  }
  if (term.includes('stalemate')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'stalemate',
      reason: 'Stalemate',
    };
  }
  if (term.includes('repetition')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_threefold',
      reason: 'Repetition',
    };
  }
  if (term.includes('agreement') || term.includes('agreed')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw',
      reason: 'Agreement',
    };
  }
  if (term.includes('insufficient')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_insufficient',
      reason: 'Insufficient material',
    };
  }
  if (term.includes('50') || term.includes('fifty')) {
    return {
      winner: null,
      resultTag: '1/2-1/2',
      outcome: 'draw_fifty_move',
      reason: 'Fifty-move rule',
    };
  }

  if (winner !== null) {
    return { winner, resultTag, outcome: 'resigned', reason: 'Win' };
  }
  return { winner: null, resultTag: '1/2-1/2', outcome: 'draw', reason: 'Draw' };
}

function parsePgnDateToIso(
  headers: Record<string, string>,
  fallbackEndTimeSec?: number,
): { dateIso: string; dateDisplay: string } {
  if (typeof fallbackEndTimeSec === 'number' && Number.isFinite(fallbackEndTimeSec)) {
    const d = new Date(fallbackEndTimeSec * 1000);
    if (!Number.isNaN(d.getTime())) {
      return {
        dateIso: d.toISOString(),
        dateDisplay: d.toISOString().slice(0, 10),
      };
    }
  }

  const rawDate = (headers.UTCDate || headers.Date || '').trim();
  const rawTime = (headers.UTCTime || '').trim();
  const match = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(rawDate);
  if (match) {
    const y = match[1];
    const m = match[2];
    const day = match[3];
    const timeStr = /^\d{2}:\d{2}:\d{2}$/.test(rawTime) ? rawTime : '12:00:00';
    const candidate = `${y}-${m}-${day}T${timeStr}Z`;
    if (!Number.isNaN(Date.parse(candidate))) {
      return {
        dateIso: new Date(candidate).toISOString(),
        dateDisplay: `${y}-${m}-${day}`,
      };
    }
  }

  const now = new Date();
  return {
    dateIso: now.toISOString(),
    dateDisplay: now.toISOString().slice(0, 10),
  };
}

function parseOptionalElo(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isNaN(parsed) && parsed > 0 && parsed < 5000) {
      return parsed;
    }
  }
  return null;
}

export interface ParseSinglePgnOptions {
  index: number;
  source: ImportSource;
  overrideUrl?: string | null;
  overrideRules?: string;
  overrideTimeClass?: string;
  overrideTimeControl?: string;
  overrideEndTimeSec?: number;
  overrideWhiteName?: string;
  overrideBlackName?: string;
  overrideWhiteRating?: number | null;
  overrideBlackRating?: number | null;
  overrideWhiteResult?: string;
  overrideBlackResult?: string;
}

export type ParseSinglePgnResult =
  | { ok: true; game: ParsedImportGame }
  | { ok: false; skipped: SkippedImportGame };

/**
 * Parses and validates one PGN game into a clean ParsedImportGame.
 */
export function parseSinglePgnGame(
  rawPgn: string,
  options: ParseSinglePgnOptions,
): ParseSinglePgnResult {
  const { headers, movetext } = parsePgnHeaders(rawPgn);
  const whiteName =
    sanitizeExternalText(options.overrideWhiteName ?? headers.White, 40) ||
    'White';
  const blackName =
    sanitizeExternalText(options.overrideBlackName ?? headers.Black, 40) ||
    'Black';
  const label = `Game ${options.index}: ${whiteName} vs ${blackName}`;

  const unsupportedVariant = detectUnsupportedVariant(
    headers,
    options.overrideRules,
  );
  if (unsupportedVariant) {
    return {
      ok: false,
      skipped: {
        index: options.index,
        label,
        reason: `${unsupportedVariant} variant cannot be reviewed (standard chess only).`,
        isVariant: true,
      },
    };
  }

  // Validate optional custom starting FEN
  const rawFenHeader = (headers.FEN ?? '').trim();
  const hasCustomFen =
    rawFenHeader.length > 0 &&
    (headers.SetUp === '1' || rawFenHeader !== DEFAULT_POSITION);
  let initialFen = DEFAULT_POSITION;

  const chess = new Chess();
  if (hasCustomFen) {
    try {
      chess.load(rawFenHeader);
      initialFen = chess.fen();
    } catch {
      return {
        ok: false,
        skipped: {
          index: options.index,
          label,
          reason: 'Invalid custom starting FEN.',
        },
      };
    }
  }

  const { sanTokens, clockSecondsByPly } = extractMainlineTokensAndClocks(movetext);

  if (sanTokens.length === 0) {
    return {
      ok: false,
      skipped: {
        index: options.index,
        label,
        reason: 'No valid chess moves found in PGN.',
      },
    };
  }

  // Play all extracted mainline SAN tokens on the Chess instance
  for (let i = 0; i < sanTokens.length; i += 1) {
    const token = sanTokens[i];
    try {
      chess.move(token);
    } catch {
      return {
        ok: false,
        skipped: {
          index: options.index,
          label,
          reason: `Could not parse move "${sanitizeExternalText(token, 16)}" at ply ${i + 1}.`,
        },
      };
    }
  }

  const movesSan = chess.history();
  if (movesSan.length < MIN_IMPORT_PLIES) {
    return {
      ok: false,
      skipped: {
        index: options.index,
        label,
        reason: `Too short to review (${movesSan.length} half-moves; need at least ${MIN_IMPORT_PLIES}).`,
      },
    };
  }

  const resultInfo = mapChesscomResultReason(
    options.overrideWhiteResult,
    options.overrideBlackResult,
    headers.Result,
    headers.Termination,
  );

  // Refine result if chess.js reached checkmate/stalemate on board and header was vague
  let winner = resultInfo.winner;
  let outcome = resultInfo.outcome;
  let resultReason = resultInfo.reason;
  let resultTag = resultInfo.resultTag;

  if (chess.isCheckmate()) {
    winner = chess.turn() === 'w' ? 'b' : 'w';
    resultTag = winner === 'w' ? '1-0' : '0-1';
    outcome = 'checkmate';
    resultReason = 'Checkmate';
  } else if (chess.isStalemate()) {
    winner = null;
    resultTag = '1/2-1/2';
    outcome = 'stalemate';
    resultReason = 'Stalemate';
  }

  const { dateIso, dateDisplay } = parsePgnDateToIso(
    headers,
    options.overrideEndTimeSec,
  );
  const whiteRating =
    options.overrideWhiteRating !== undefined
      ? parseOptionalElo(options.overrideWhiteRating)
      : parseOptionalElo(headers.WhiteElo);
  const blackRating =
    options.overrideBlackRating !== undefined
      ? parseOptionalElo(options.overrideBlackRating)
      : parseOptionalElo(headers.BlackElo);

  const timeControl =
    sanitizeExternalText(
      options.overrideTimeControl ?? headers.TimeControl ?? '',
      32,
    ) || null;
  const timeClass = parseTimeClassFromControl(
    timeControl,
    options.overrideTimeClass,
  );

  const url =
    sanitizeExternalUrl(options.overrideUrl) ??
    sanitizeExternalUrl(headers.Link) ??
    sanitizeExternalUrl(headers.Site);

  const openingFromHeader = sanitizeExternalText(headers.Opening ?? '', 80);
  const opening =
    openingFromHeader && openingFromHeader !== '?'
      ? openingFromHeader
      : detectOpeningName(movesSan);
  const eco = sanitizeExternalText(headers.ECO ?? '', 12) || null;

  // Rebuild clean standardized PGN string for storage
  const cleanPgnChess = new Chess();
  if (hasCustomFen) {
    cleanPgnChess.load(initialFen);
    cleanPgnChess.setHeader('SetUp', '1');
    cleanPgnChess.setHeader('FEN', initialFen);
  }
  cleanPgnChess.setHeader('Event', sanitizeExternalText(headers.Event || 'Imported Game', 80));
  cleanPgnChess.setHeader('Site', url ?? sanitizeExternalText(headers.Site || options.source, 80));
  cleanPgnChess.setHeader('Date', dateDisplay.replace(/-/g, '.'));
  cleanPgnChess.setHeader('White', whiteName);
  cleanPgnChess.setHeader('Black', blackName);
  if (whiteRating) cleanPgnChess.setHeader('WhiteElo', String(whiteRating));
  if (blackRating) cleanPgnChess.setHeader('BlackElo', String(blackRating));
  if (timeControl) cleanPgnChess.setHeader('TimeControl', timeControl);
  if (eco) cleanPgnChess.setHeader('ECO', eco);
  cleanPgnChess.setHeader('Opening', opening);
  cleanPgnChess.setHeader('Result', resultTag);
  for (const san of movesSan) {
    cleanPgnChess.move(san);
  }

  const fingerprint = computeGameFingerprint({
    whiteName,
    blackName,
    dateIso,
    movesSan,
  });

  return {
    ok: true,
    game: {
      tempId: `imp-${options.index}-${fingerprint.slice(0, 24)}-${movesSan.length}`,
      source: options.source,
      url,
      pgn: cleanPgnChess.pgn(),
      headers,
      whiteName,
      blackName,
      whiteRating,
      blackRating,
      dateIso,
      dateDisplay,
      opening,
      eco,
      timeClass,
      timeControl,
      resultTag,
      winner,
      outcome,
      resultReason,
      initialFen,
      finalFen: chess.fen(),
      movesSan,
      plyCount: movesSan.length,
      moveCount: Math.ceil(movesSan.length / 2),
      clockSecondsByPly,
      fingerprint,
    },
  };
}

/**
 * Splits and parses a multi-game PGN blob cleanly, skipping invalid/variant/short
 * games without blocking the valid ones.
 */
export function parsePgnBatch(
  rawText: string,
  source: ImportSource,
  maxGames: number = MAX_UPLOAD_GAMES,
): PgnBatchParseResult {
  const chunks = splitPgnGames(rawText);
  const truncatedByLimit = chunks.length > maxGames;
  const slice = chunks.slice(0, maxGames);

  const valid: ParsedImportGame[] = [];
  const skipped: SkippedImportGame[] = [];

  slice.forEach((chunk, idx) => {
    const res = parseSinglePgnGame(chunk, {
      index: idx + 1,
      source,
    });
    if (res.ok) {
      valid.push(res.game);
    } else {
      skipped.push(res.skipped);
    }
  });

  return { valid, skipped, truncatedByLimit };
}
