import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  buildFen,
  cloneEditorState,
  computeLegalEnPassantTargets,
  coordsToSquare,
  FILES,
  parseFenStrict,
  sanitizeCastlingRights,
  squareToCoords,
  type BoardPiecesMap,
  type EditorPositionState,
  type PieceOnSquare,
} from './fen';

/**
 * Strict Chess Position Legality Validator
 *
 * Checks structural legality, check rules, promotion budgets, pawn-capture counts,
 * en passant legality, and castling consistency.
 *
 * NOTE ON REACHABILITY LIMITATIONS:
 * Full retrograde proof of reachability from the starting position is PSPACE-hard
 * and intentionally NOT attempted here. Specifically, we reject clearly impossible
 * configurations (including impossible double checks such as two non-sliding
 * checkers or two checkers on the same/opposite collinear line, triple checks,
 * impossible promotion totals, and impossible doubled-pawn capture counts), while
 * allowing unusual-but-legal positions with an informational notice.
 */

export type ValidationSeverity = 'error' | 'notice';

export type ValidationFixKind =
  | 'switch-turn'
  | 'clear-ep'
  | 'fix-castling'
  | 'remove-illegal-pawns'
  | 'add-missing-king'
  | 'trim-extra-kings';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code: string;
  message: string;
  squares: Square[];
  fixLabel?: string;
  fixKind?: ValidationFixKind;
  fixColor?: Color;
}

export type TerminalPositionReason =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient'
  | null;

export interface PositionValidationResult {
  /** True when there are zero legality errors (checkmate/stalemate/insufficient are still legal). */
  isLegal: boolean;
  /** True when legal AND NOT already ended (not checkmate, stalemate, or dead insufficient material). */
  isPlayable: boolean;
  /** Reason play is blocked, if any. */
  playBlockedReason: string | null;
  terminalReason: TerminalPositionReason;
  errors: ValidationIssue[];
  notices: ValidationIssue[];
  /** All issues combined (errors first, then notices). */
  issues: ValidationIssue[];
  /** Cleaned FEN with invalid castling rights stripped if needed. */
  normalizedFen: string | null;
}

interface AttackerInfo {
  square: Square;
  piece: PieceOnSquare;
  /** Unit direction vector from the king to this attacker for sliding pieces, else null. */
  rayDir: { dx: number; dy: number } | null;
}

function isSlider(type: PieceSymbol): boolean {
  return type === 'r' || type === 'b' || type === 'q';
}

function getSquareColor(square: Square): 'light' | 'dark' {
  const { file, rank } = squareToCoords(square);
  return (file + rank) % 2 === 0 ? 'dark' : 'light';
}

/**
 * Pure attack detector on a raw BoardPiecesMap (works even when the board is illegal
 * and chess.js would refuse to load it).
 */
export function findAttackersOfSquare(
  pieces: BoardPiecesMap,
  target: Square,
  attackerColor: Color,
): AttackerInfo[] {
  const { file: tf, rank: tr } = squareToCoords(target);
  const attackers: AttackerInfo[] = [];

  // 1) Pawn attacks
  const pawnSourceRank = attackerColor === 'w' ? tr - 1 : tr + 1;
  for (const df of [-1, 1]) {
    const sq = coordsToSquare(tf + df, pawnSourceRank);
    if (!sq) continue;
    const p = pieces[sq];
    if (p && p.color === attackerColor && p.type === 'p') {
      attackers.push({ square: sq, piece: p, rayDir: null });
    }
  }

  // 2) Knight attacks
  const knightOffsets = [
    [-2, -1],
    [-2, 1],
    [-1, -2],
    [-1, 2],
    [1, -2],
    [1, 2],
    [2, -1],
    [2, 1],
  ];
  for (const [df, dr] of knightOffsets) {
    const sq = coordsToSquare(tf + df, tr + dr);
    if (!sq) continue;
    const p = pieces[sq];
    if (p && p.color === attackerColor && p.type === 'n') {
      attackers.push({ square: sq, piece: p, rayDir: null });
    }
  }

  // 3) King attacks (adjacent)
  for (let df = -1; df <= 1; df += 1) {
    for (let dr = -1; dr <= 1; dr += 1) {
      if (df === 0 && dr === 0) continue;
      const sq = coordsToSquare(tf + df, tr + dr);
      if (!sq) continue;
      const p = pieces[sq];
      if (p && p.color === attackerColor && p.type === 'k') {
        attackers.push({ square: sq, piece: p, rayDir: null });
      }
    }
  }

  // 4) Orthogonal sliders (R, Q)
  const orthoDirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of orthoDirs) {
    let f = tf + dx;
    let r = tr + dy;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSquare(f, r)!;
      const p = pieces[sq];
      if (p) {
        if (p.color === attackerColor && (p.type === 'r' || p.type === 'q')) {
          attackers.push({ square: sq, piece: p, rayDir: { dx, dy } });
        }
        break;
      }
      f += dx;
      r += dy;
    }
  }

  // 5) Diagonal sliders (B, Q)
  const diagDirs = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  for (const [dx, dy] of diagDirs) {
    let f = tf + dx;
    let r = tr + dy;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const sq = coordsToSquare(f, r)!;
      const p = pieces[sq];
      if (p) {
        if (p.color === attackerColor && (p.type === 'b' || p.type === 'q')) {
          attackers.push({ square: sq, piece: p, rayDir: { dx, dy } });
        }
        break;
      }
      f += dx;
      r += dy;
    }
  }

  return attackers;
}

/**
 * Checks clearly impossible double-check geometries:
 * 1. Two non-sliding checkers (pawn+pawn, knight+knight, pawn+knight): impossible because
 *    a double check requires one checker to be a discovered sliding check.
 * 2. Two checkers on the exact same direction vector from the king (impossible, blocked).
 * 3. Two sliding checkers on directly opposite collinear rays (dx1 = -dx2, dy1 = -dy2):
 *    impossible because moving off a ray cannot land on the opposite side of the same ray
 *    through the king.
 */
function checkDoubleCheckFeasibility(
  attackers: AttackerInfo[],
  kingSquare: Square,
  defenderName: string,
): ValidationIssue | null {
  if (attackers.length < 2) return null;

  if (attackers.length > 2) {
    return {
      id: 'triple-check',
      severity: 'error',
      code: 'triple-check',
      message: `${defenderName}'s king is in check from ${attackers.length} pieces (more than a double check is impossible).`,
      squares: [kingSquare, ...attackers.map((a) => a.square)],
    };
  }

  const [a, b] = attackers;
  const aSlider = isSlider(a.piece.type);
  const bSlider = isSlider(b.piece.type);

  // Two non-sliders cannot produce a discovered double check
  if (!aSlider && !bSlider) {
    const label =
      a.piece.type === 'p' && b.piece.type === 'p'
        ? 'two pawns'
        : a.piece.type === 'n' && b.piece.type === 'n'
          ? 'two knights'
          : 'a pawn and a knight';
    return {
      id: 'impossible-double-check-nonsliders',
      severity: 'error',
      code: 'impossible-double-check',
      message: `${defenderName}'s king cannot be in double check from ${label} at the same time.`,
      squares: [kingSquare, a.square, b.square],
    };
  }

  // Same line direction or opposite collinear directions between two sliders
  if (a.rayDir && b.rayDir) {
    const sameRay = a.rayDir.dx === b.rayDir.dx && a.rayDir.dy === b.rayDir.dy;
    const oppositeRay =
      a.rayDir.dx === -b.rayDir.dx && a.rayDir.dy === -b.rayDir.dy;
    if (sameRay || oppositeRay) {
      return {
        id: 'impossible-double-check-collinear',
        severity: 'error',
        code: 'impossible-double-check',
        message: `${defenderName}'s king cannot be in double check along the same line.`,
        squares: [kingSquare, a.square, b.square],
      };
    }
  }

  return null;
}

/**
 * Checks standard dead insufficient-material draws:
 * K vs K, K+B vs K, K+N vs K, and K+B vs K+B with bishops on the same square color.
 */
function isInsufficientMaterialPieces(pieces: BoardPiecesMap): boolean {
  const nonKings: { square: Square; piece: PieceOnSquare }[] = [];
  for (const [sq, p] of Object.entries(pieces)) {
    if (!p || p.type === 'k') continue;
    nonKings.push({ square: sq as Square, piece: p });
  }

  if (nonKings.length === 0) return true; // K vs K
  if (nonKings.length === 1) {
    const t = nonKings[0].piece.type;
    return t === 'b' || t === 'n'; // K+B vs K or K+N vs K
  }
  if (nonKings.length === 2) {
    const [first, second] = nonKings;
    if (
      first.piece.type === 'b' &&
      second.piece.type === 'b' &&
      first.piece.color !== second.piece.color
    ) {
      return getSquareColor(first.square) === getSquareColor(second.square);
    }
  }
  return false;
}

export function validatePositionState(
  state: EditorPositionState,
): PositionValidationResult {
  const errors: ValidationIssue[] = [];
  const notices: ValidationIssue[] = [];
  const { pieces, turn } = state;

  const counts: Record<
    Color,
    {
      total: number;
      p: number;
      n: number;
      b: number;
      r: number;
      q: number;
      k: number;
      kings: Square[];
      pawns: Square[];
      allSquares: Square[];
      pawnsByFile: Record<string, Square[]>;
    }
  > = {
    w: {
      total: 0,
      p: 0,
      n: 0,
      b: 0,
      r: 0,
      q: 0,
      k: 0,
      kings: [],
      pawns: [],
      allSquares: [],
      pawnsByFile: {},
    },
    b: {
      total: 0,
      p: 0,
      n: 0,
      b: 0,
      r: 0,
      q: 0,
      k: 0,
      kings: [],
      pawns: [],
      allSquares: [],
      pawnsByFile: {},
    },
  };

  const illegalRankPawns: Square[] = [];

  for (const [sqStr, p] of Object.entries(pieces)) {
    if (!p) continue;
    const sq = sqStr as Square;
    const side = counts[p.color];
    side.total += 1;
    side[p.type] += 1;
    side.allSquares.push(sq);

    if (p.type === 'k') {
      side.kings.push(sq);
    } else if (p.type === 'p') {
      side.pawns.push(sq);
      const file = sq[0];
      const rank = sq[1];
      if (!side.pawnsByFile[file]) side.pawnsByFile[file] = [];
      side.pawnsByFile[file].push(sq);
      if (rank === '1' || rank === '8') {
        illegalRankPawns.push(sq);
      }
    }
  }

  // 1. Exactly one king per side
  for (const color of ['w', 'b'] as const) {
    const label = color === 'w' ? 'White' : 'Black';
    const kingSquares = counts[color].kings;
    if (kingSquares.length === 0) {
      errors.push({
        id: `missing-king-${color}`,
        severity: 'error',
        code: 'missing-king',
        message: `${label} has no king.`,
        squares: [],
        fixLabel: `Add ${label} king`,
        fixKind: 'add-missing-king',
        fixColor: color,
      });
    } else if (kingSquares.length > 1) {
      errors.push({
        id: `extra-kings-${color}`,
        severity: 'error',
        code: 'extra-kings',
        message: `${label} has ${kingSquares.length === 2 ? 'two' : kingSquares.length} kings (must have exactly one).`,
        squares: kingSquares,
        fixLabel: `Keep one ${label} king`,
        fixKind: 'trim-extra-kings',
        fixColor: color,
      });
    }
  }

  // 2. Kings may not be on adjacent squares
  if (counts.w.kings.length === 1 && counts.b.kings.length === 1) {
    const wk = counts.w.kings[0];
    const bk = counts.b.kings[0];
    const wc = squareToCoords(wk);
    const bc = squareToCoords(bk);
    if (Math.abs(wc.file - bc.file) <= 1 && Math.abs(wc.rank - bc.rank) <= 1) {
      errors.push({
        id: 'adjacent-kings',
        severity: 'error',
        code: 'adjacent-kings',
        message: 'Kings cannot stand on adjacent squares.',
        squares: [wk, bk],
      });
    }
  }

  // 3. No pawns on rank 1 or 8
  if (illegalRankPawns.length > 0) {
    errors.push({
      id: 'pawn-back-rank',
      severity: 'error',
      code: 'pawn-back-rank',
      message: 'Pawns cannot stand on the first or last rank.',
      squares: illegalRankPawns,
      fixLabel: 'Remove pawns on rank 1/8',
      fixKind: 'remove-illegal-pawns',
    });
  }

  // 4. Max 8 pawns and max 16 pieces per side
  for (const color of ['w', 'b'] as const) {
    const label = color === 'w' ? 'White' : 'Black';
    const side = counts[color];
    if (side.p > 8) {
      errors.push({
        id: `too-many-pawns-${color}`,
        severity: 'error',
        code: 'too-many-pawns',
        message: `${label} has ${side.p} pawns (maximum is 8).`,
        squares: side.pawns,
      });
    }
    if (side.total > 16) {
      errors.push({
        id: `too-many-pieces-${color}`,
        severity: 'error',
        code: 'too-many-pieces',
        message: `${label} has ${side.total} pieces (maximum is 16).`,
        squares: side.allSquares,
      });
    }
  }

  // 5. Promotion budget rule: extraQ + extraR + extraB + extraN <= 8 - pawns
  for (const color of ['w', 'b'] as const) {
    const label = color === 'w' ? 'White' : 'Black';
    const side = counts[color];
    const extraQ = Math.max(0, side.q - 1);
    const extraR = Math.max(0, side.r - 2);
    const extraB = Math.max(0, side.b - 2);
    const extraN = Math.max(0, side.n - 2);
    const totalExtras = extraQ + extraR + extraB + extraN;
    const missingPawns = Math.max(0, 8 - side.p);
    if (totalExtras > missingPawns) {
      const extraSquares = side.allSquares.filter((sq) => {
        const p = pieces[sq];
        if (!p) return false;
        return (
          (p.type === 'q' && extraQ > 0) ||
          (p.type === 'r' && extraR > 0) ||
          (p.type === 'b' && extraB > 0) ||
          (p.type === 'n' && extraN > 0)
        );
      });
      errors.push({
        id: `impossible-promotions-${color}`,
        severity: 'error',
        code: 'impossible-promotions',
        message: `${label} has ${totalExtras} promoted piece${totalExtras === 1 ? '' : 's'}, but only ${missingPawns} pawn${missingPawns === 1 ? '' : 's'} could have promoted.`,
        squares: extraSquares,
      });
    }
  }

  // 8. Pawn captures rule: sum over files of max(0, pawnsOnFile - 1) <= missing enemy pieces (16 - enemyTotal)
  for (const color of ['w', 'b'] as const) {
    const label = color === 'w' ? 'White' : 'Black';
    const enemyColor: Color = color === 'w' ? 'b' : 'w';
    const enemyLabel = enemyColor === 'w' ? 'White' : 'Black';
    const side = counts[color];
    const enemyMissing = Math.max(0, 16 - counts[enemyColor].total);

    let doubledCapturesNeeded = 0;
    const doubledSquares: Square[] = [];
    for (const file of FILES) {
      const filePawns = side.pawnsByFile[file] ?? [];
      if (filePawns.length > 1) {
        doubledCapturesNeeded += filePawns.length - 1;
        doubledSquares.push(...filePawns);
      }
    }

    if (doubledCapturesNeeded > enemyMissing) {
      errors.push({
        id: `pawn-captures-${color}`,
        severity: 'error',
        code: 'pawn-captures',
        message: `${label}'s pawn structure would need more captures than ${enemyLabel} has lost pieces.`,
        squares: doubledSquares,
      });
    }
  }

  // 6 & 7. Check rules (requires both sides to have 1 king)
  let sideToMoveInCheck = false;
  if (counts.w.kings.length === 1 && counts.b.kings.length === 1) {
    const nonMover: Color = turn === 'w' ? 'b' : 'w';
    const moverLabel = turn === 'w' ? 'White' : 'Black';
    const nonMoverLabel = nonMover === 'w' ? 'White' : 'Black';

    const nonMoverKingSq = counts[nonMover].kings[0];
    const moverKingSq = counts[turn].kings[0];

    const attackersOnNonMover = findAttackersOfSquare(
      pieces,
      nonMoverKingSq,
      turn,
    );
    const attackersOnMover = findAttackersOfSquare(
      pieces,
      moverKingSq,
      nonMover,
    );

    if (attackersOnNonMover.length > 0) {
      const canFixBySwitch = attackersOnMover.length === 0;
      errors.push({
        id: 'opponent-in-check',
        severity: 'error',
        code: 'opponent-in-check',
        message: `${nonMoverLabel}'s king is in check, but it is ${moverLabel}'s turn.`,
        squares: [nonMoverKingSq, ...attackersOnNonMover.map((a) => a.square)],
        ...(canFixBySwitch
          ? {
              fixLabel: `Switch turn to ${nonMoverLabel}`,
              fixKind: 'switch-turn' as const,
            }
          : {}),
      });
    }

    if (attackersOnMover.length > 0) {
      sideToMoveInCheck = true;
      const doubleCheckIssue = checkDoubleCheckFeasibility(
        attackersOnMover,
        moverKingSq,
        moverLabel,
      );
      if (doubleCheckIssue) {
        errors.push(doubleCheckIssue);
      }
    }
  }

  // 9. En passant legality
  const legalEpTargets = computeLegalEnPassantTargets(pieces, turn);
  if (state.epSquare && !legalEpTargets.includes(state.epSquare)) {
    errors.push({
      id: 'invalid-en-passant',
      severity: 'error',
      code: 'invalid-en-passant',
      message: `En passant square ${state.epSquare} is not legal in this position.`,
      squares: [state.epSquare],
      fixLabel: 'Clear en passant',
      fixKind: 'clear-ep',
    });
  }

  // 10. Castling rights consistency (auto-correctable notice)
  const { castling: sanitizedCastling, cleared: clearedCastling } =
    sanitizeCastlingRights(pieces, state.castling);
  if (clearedCastling.length > 0) {
    notices.push({
      id: 'castling-mismatch',
      severity: 'notice',
      code: 'castling-mismatch',
      message: `Castling rights adjusted: ${clearedCastling.join(', ')} unavailable for this piece placement.`,
      squares: [],
      fixLabel: 'Clear invalid castling',
      fixKind: 'fix-castling',
    });
  }

  const normalizedState: EditorPositionState = {
    ...state,
    castling: sanitizedCastling,
    epSquare:
      state.epSquare && legalEpTargets.includes(state.epSquare)
        ? state.epSquare
        : null,
  };
  const normalizedFen = buildFen(normalizedState);

  // If any errors exist, stop before chess.js game-state inspection
  if (errors.length > 0) {
    return {
      isLegal: false,
      isPlayable: false,
      playBlockedReason: errors[0].message,
      terminalReason: null,
      errors,
      notices,
      issues: [...errors, ...notices],
      normalizedFen: null,
    };
  }

  // Inspect terminal / informational notices via chess.js
  let terminalReason: TerminalPositionReason = null;
  let playBlockedReason: string | null = null;
  const moverLabel = turn === 'w' ? 'White' : 'Black';

  try {
    const chess = new Chess(normalizedFen);

    if (chess.isCheckmate()) {
      terminalReason = 'checkmate';
      playBlockedReason = `Checkmate: ${moverLabel} is checkmated. There is no move to play.`;
      notices.push({
        id: 'notice-checkmate',
        severity: 'notice',
        code: 'checkmate',
        message: playBlockedReason,
        squares: counts[turn].kings,
      });
    } else if (chess.isStalemate()) {
      terminalReason = 'stalemate';
      playBlockedReason = `Stalemate: ${moverLabel} has no legal move but is not in check. This is a draw.`;
      notices.push({
        id: 'notice-stalemate',
        severity: 'notice',
        code: 'stalemate',
        message: playBlockedReason,
        squares: counts[turn].kings,
      });
    } else if (
      isInsufficientMaterialPieces(pieces) ||
      chess.isInsufficientMaterial()
    ) {
      terminalReason = 'insufficient';
      playBlockedReason = 'Neither side can checkmate. This is a draw.';
      notices.push({
        id: 'notice-insufficient',
        severity: 'notice',
        code: 'insufficient-material',
        message: playBlockedReason,
        squares: [],
      });
    } else if (sideToMoveInCheck) {
      notices.push({
        id: 'notice-in-check',
        severity: 'notice',
        code: 'in-check',
        message: `${moverLabel} is in check.`,
        squares: counts[turn].kings,
      });
    }
  } catch {
    errors.push({
      id: 'chessjs-reject',
      severity: 'error',
      code: 'engine-invalid',
      message: 'This position could not be loaded as a legal chess position.',
      squares: [],
    });
    return {
      isLegal: false,
      isPlayable: false,
      playBlockedReason: errors[0].message,
      terminalReason: null,
      errors,
      notices,
      issues: [...errors, ...notices],
      normalizedFen: null,
    };
  }

  // Unusual-but-legal gentle note (3+ queens or 0 pawns with 3+ promotions)
  for (const color of ['w', 'b'] as const) {
    const side = counts[color];
    const label = color === 'w' ? 'White' : 'Black';
    const extraPieces =
      Math.max(0, side.q - 1) +
      Math.max(0, side.r - 2) +
      Math.max(0, side.b - 2) +
      Math.max(0, side.n - 2);
    if (side.q >= 3) {
      notices.push({
        id: `unusual-queens-${color}`,
        severity: 'notice',
        code: 'unusual',
        message: `Unusual but legal: ${label} has ${side.q} queens.`,
        squares: [],
      });
    } else if (side.p === 0 && extraPieces >= 3) {
      notices.push({
        id: `unusual-promos-${color}`,
        severity: 'notice',
        code: 'unusual',
        message: `Unusual but legal: ${label} has no pawns left and ${extraPieces} promoted pieces.`,
        squares: [],
      });
    }
  }

  return {
    isLegal: true,
    isPlayable: terminalReason === null,
    playBlockedReason,
    terminalReason,
    errors,
    notices,
    issues: [...errors, ...notices],
    normalizedFen,
  };
}

/**
 * Validates any raw FEN string (syntax + legality + terminal notices).
 */
export function validateFen(rawFen: string): PositionValidationResult {
  const parsed = parseFenStrict(rawFen);
  if (!parsed.ok || !parsed.state) {
    const err: ValidationIssue = {
      id: 'syntax-error',
      severity: 'error',
      code: 'syntax',
      message: parsed.error ?? 'Invalid FEN string.',
      squares: [],
    };
    return {
      isLegal: false,
      isPlayable: false,
      playBlockedReason: err.message,
      terminalReason: null,
      errors: [err],
      notices: [],
      issues: [err],
      normalizedFen: null,
    };
  }
  return validatePositionState(parsed.state);
}

/**
 * Shared guard used by Play, Watch, Review, and Editor to reject illegal or finished FENs
 * with consistent plain-English messages.
 */
export function isPlayable(rawFen: string): {
  playable: boolean;
  reason: string | null;
  normalizedFen: string | null;
  validation: PositionValidationResult;
} {
  const validation = validateFen(rawFen);
  return {
    playable: validation.isPlayable,
    reason: validation.playBlockedReason,
    normalizedFen: validation.normalizedFen,
    validation,
  };
}

/**
 * Applies a one-click Fix action to an EditorPositionState cleanly.
 */
export function applyValidationFix(
  state: EditorPositionState,
  issue: ValidationIssue,
): EditorPositionState {
  const next = cloneEditorState(state);

  switch (issue.fixKind) {
    case 'switch-turn': {
      next.turn = next.turn === 'w' ? 'b' : 'w';
      const legalEp = computeLegalEnPassantTargets(next.pieces, next.turn);
      if (next.epSquare && !legalEp.includes(next.epSquare)) {
        next.epSquare = null;
      }
      return next;
    }

    case 'clear-ep': {
      next.epSquare = null;
      return next;
    }

    case 'fix-castling': {
      const { castling } = sanitizeCastlingRights(next.pieces, next.castling);
      next.castling = castling;
      return next;
    }

    case 'remove-illegal-pawns': {
      for (const [sq, p] of Object.entries(next.pieces)) {
        if (p && p.type === 'p' && (sq[1] === '1' || sq[1] === '8')) {
          delete next.pieces[sq as Square];
        }
      }
      return next;
    }

    case 'trim-extra-kings': {
      const targetColor = issue.fixColor ?? 'w';
      let kept = false;
      for (const [sq, p] of Object.entries(next.pieces)) {
        if (p && p.type === 'k' && p.color === targetColor) {
          if (!kept) {
            kept = true;
          } else {
            delete next.pieces[sq as Square];
          }
        }
      }
      const { castling } = sanitizeCastlingRights(next.pieces, next.castling);
      next.castling = castling;
      return next;
    }

    case 'add-missing-king': {
      const targetColor = issue.fixColor ?? 'w';
      const enemyColor: Color = targetColor === 'w' ? 'b' : 'w';
      const preferred: Square[] =
        targetColor === 'w'
          ? ['e1', 'g1', 'c1', 'd1', 'f1', 'h1', 'a1', 'e2', 'g2']
          : ['e8', 'g8', 'c8', 'd8', 'f8', 'h8', 'a8', 'e7', 'g7'];

      const enemyKings = Object.entries(next.pieces)
        .filter(([, p]) => p && p.type === 'k' && p.color === enemyColor)
        .map(([sq]) => sq as Square);

      const isSafeSquare = (sq: Square): boolean => {
        if (next.pieces[sq]) return false;
        const c = squareToCoords(sq);
        for (const ek of enemyKings) {
          const ec = squareToCoords(ek);
          if (Math.abs(c.file - ec.file) <= 1 && Math.abs(c.rank - ec.rank) <= 1) {
            return false;
          }
        }
        return findAttackersOfSquare(next.pieces, sq, enemyColor).length === 0;
      };

      let chosen: Square | null = preferred.find(isSafeSquare) ?? null;
      if (!chosen) {
        outer: for (let r = 0; r < 8; r += 1) {
          for (let f = 0; f < 8; f += 1) {
            const sq = coordsToSquare(f, r)!;
            if (isSafeSquare(sq)) {
              chosen = sq;
              break outer;
            }
          }
        }
      }
      if (!chosen) {
        // Fallback: any empty square
        outer2: for (let r = 0; r < 8; r += 1) {
          for (let f = 0; f < 8; f += 1) {
            const sq = coordsToSquare(f, r)!;
            if (!next.pieces[sq]) {
              chosen = sq;
              break outer2;
            }
          }
        }
      }

      if (chosen) {
        next.pieces[chosen] = { type: 'k', color: targetColor };
      }
      return next;
    }

    default:
      return next;
  }
}
