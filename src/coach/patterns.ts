import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { AnalysisLine } from '../engine/types';
import { bestCapture } from '../analysis/exchange';
import type { MoveRecord } from '../analysis/types';
import type { TacticalPattern } from './types';

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const PATTERN_LABELS: Record<TacticalPattern, string> = {
  fork: 'Fork',
  pin: 'Pin',
  skewer: 'Skewer',
  'loose-piece': 'Loose piece',
  'back-rank': 'Back-rank weakness',
  'overloaded-piece': 'Overloaded piece',
  mate: 'Checkmate pattern',
};

/** The same as something to look out for. */
export const PATTERN_WARNINGS: Record<TacticalPattern, string> = {
  fork: 'forks',
  pin: 'pins',
  skewer: 'skewers',
  'loose-piece': 'loose pieces',
  'back-rank': 'a weak back rank',
  'overloaded-piece': 'overloaded pieces',
  mate: 'checkmates',
};

export interface LoosePiece {
  square: Square;
  piece: PieceSymbol;
  isAttacked: boolean;
}

const FILES = 'abcdefgh';

function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

function squareToCoords(sq: Square): [number, number] {
  return [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
}

export function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

/**
 * Finds all non-king pieces of `color` that have zero friendly defenders.
 */
export function findLoosePieces(fen: string, color: Color): LoosePiece[] {
  const chess = new Chess(fen);
  const opponent = oppositeColor(color);
  const result: LoosePiece[] = [];

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color || cell.type === 'k') continue;
      const defenders = chess.attackers(cell.square, color);
      if (defenders.length === 0) {
        const isAttacked = chess.attackers(cell.square, opponent).length > 0;
        result.push({
          square: cell.square,
          piece: cell.type,
          isAttacked,
        });
      }
    }
  }

  return result;
}

/**
 * Computes all squares attacked by the single piece currently on `fromSquare`.
 */
function getSquaresAttackedByPiece(
  chess: Chess,
  fromSquare: Square,
): Square[] {
  const piece = chess.get(fromSquare);
  if (!piece) return [];

  const [f, r] = squareToCoords(fromSquare);
  const targets: Square[] = [];

  const addIfValid = (nf: number, nr: number) => {
    const sq = coordsToSquare(nf, nr);
    if (sq) targets.push(sq);
  };

  if (piece.type === 'p') {
    const dir = piece.color === 'w' ? 1 : -1;
    addIfValid(f - 1, r + dir);
    addIfValid(f + 1, r + dir);
    return targets;
  }

  if (piece.type === 'n') {
    const offsets = [
      [-2, -1],
      [-2, 1],
      [-1, -2],
      [-1, 2],
      [1, -2],
      [1, 2],
      [2, -1],
      [2, 1],
    ];
    for (const [df, dr] of offsets) addIfValid(f + df, r + dr);
    return targets;
  }

  if (piece.type === 'k') {
    for (let df = -1; df <= 1; df += 1) {
      for (let dr = -1; dr <= 1; dr += 1) {
        if (df === 0 && dr === 0) continue;
        addIfValid(f + df, r + dr);
      }
    }
    return targets;
  }

  const dirs: [number, number][] = [];
  if (piece.type === 'b' || piece.type === 'q') {
    dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
  }
  if (piece.type === 'r' || piece.type === 'q') {
    dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
  }

  for (const [df, dr] of dirs) {
    let nf = f + df;
    let nr = r + dr;
    while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
      const sq = coordsToSquare(nf, nr)!;
      targets.push(sq);
      if (chess.get(sq)) break;
      nf += df;
      nr += dr;
    }
  }

  return targets;
}

/**
 * Checks whether the piece sitting on `attackerSquare` (after moving there)
 * forks 2+ valuable or undefended enemy pieces (or the enemy king + a piece).
 */
export function detectFork(
  fenAfterMove: string,
  attackerSquare: Square,
  attackerColor: Color,
): { isFork: boolean; targets: { square: Square; piece: PieceSymbol }[] } {
  const chess = new Chess(fenAfterMove);
  const attacker = chess.get(attackerSquare);
  if (!attacker || attacker.color !== attackerColor) {
    return { isFork: false, targets: [] };
  }

  const defender = oppositeColor(attackerColor);
  // A piece that can simply be taken forks nothing.
  if ((bestCapture(fenAfterMove, attackerSquare, defender) ?? -1) >= 0) {
    return { isFork: false, targets: [] };
  }
  const attackerValue = PIECE_VALUES[attacker.type];
  const attackedSquares = getSquaresAttackedByPiece(chess, attackerSquare);

  const valuableTargets: { square: Square; piece: PieceSymbol }[] = [];

  for (const sq of attackedSquares) {
    const target = chess.get(sq);
    if (!target || target.color !== defender) continue;

    if (target.type === 'k') {
      valuableTargets.push({ square: sq, piece: target.type });
      continue;
    }

    const targetValue = PIECE_VALUES[target.type];
    const isUndefended = chess.attackers(sq, defender).length === 0;

    if (targetValue > attackerValue || (targetValue >= 3 && isUndefended)) {
      valuableTargets.push({ square: sq, piece: target.type });
    }
  }

  return {
    isFork: valuableTargets.length >= 2,
    targets: valuableTargets,
  };
}

export interface PinOrSkewer {
  type: 'pin' | 'skewer';
  attacker: Square;
  front: Square;
  back: Square;
}

/**
 * Every pin (a piece shielding the king or a more valuable piece) and skewer
 * (a more valuable piece in front of another) that `attackerColor` has.
 * Pinned pawns are left out: they are common and rarely the point.
 */
export function findPinsAndSkewers(fen: string, attackerColor: Color): PinOrSkewer[] {
  const chess = new Chess(fen);
  const valueWithKing = (p: PieceSymbol) => (p === 'k' ? 100 : PIECE_VALUES[p]);
  const found: PinOrSkewer[] = [];

  for (const cell of chess.board().flat()) {
    if (!cell || cell.color !== attackerColor) continue;
    if (cell.type !== 'b' && cell.type !== 'r' && cell.type !== 'q') continue;

    const dirs: [number, number][] = [];
    if (cell.type === 'b' || cell.type === 'q') {
      dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    }
    if (cell.type === 'r' || cell.type === 'q') {
      dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    }

    const [f, r] = squareToCoords(cell.square);
    for (const [df, dr] of dirs) {
      let first: { square: Square; type: PieceSymbol } | null = null;
      for (let step = 1; step < 8; step += 1) {
        const sq = coordsToSquare(f + df * step, r + dr * step);
        if (!sq) break;
        const occ = chess.get(sq);
        if (!occ) continue;
        if (occ.color === attackerColor) break;
        if (!first) {
          first = { square: sq, type: occ.type };
          continue;
        }
        const front = valueWithKing(first.type);
        const back = valueWithKing(occ.type);
        const line = { attacker: cell.square, front: first.square, back: sq };
        if (back > front && front >= 3 && back >= 5) found.push({ type: 'pin', ...line });
        else if (front > back && front >= 5 && back >= 3) found.push({ type: 'skewer', ...line });
        break;
      }
    }
  }

  return found;
}

/**
 * The pin or skewer a move is about: one made by the piece that just moved to
 * `movedTo`, or one it adds pressure to by attacking the pinned piece.
 */
export function pinOrSkewerFromMove(
  fenAfterMove: string,
  movedTo: Square,
  moverColor: Color,
): PinOrSkewer | null {
  const chess = new Chess(fenAfterMove);
  return (
    findPinsAndSkewers(fenAfterMove, moverColor).find(
      (line) =>
        line.attacker === movedTo || chess.attackers(line.front, moverColor).includes(movedTo),
    ) ?? null
  );
}

/**
 * Checks whether `defenderColor` suffers from a back-rank weakness:
 * king trapped on its back rank behind its own pawns while the opponent
 * has at least one rook or queen on the board.
 */
export function detectBackRankWeakness(
  fen: string,
  defenderColor: Color,
): boolean {
  const chess = new Chess(fen);
  const kingSq = chess.findPiece({ type: 'k', color: defenderColor })[0];
  if (!kingSq) return false;

  const [kf, kr] = squareToCoords(kingSq);
  const backRank = defenderColor === 'w' ? 0 : 7;
  if (kr !== backRank) return false;

  const opponent = oppositeColor(defenderColor);
  const opponentHasMajor =
    chess.findPiece({ type: 'r', color: opponent }).length > 0 ||
    chess.findPiece({ type: 'q', color: opponent }).length > 0;
  if (!opponentHasMajor) return false;

  const shieldRank = defenderColor === 'w' ? 1 : 6;
  let escapeSquares = 0;
  let blockedByOwnPawns = 0;

  for (let df = -1; df <= 1; df += 1) {
    const sq = coordsToSquare(kf + df, shieldRank);
    if (!sq) continue;
    escapeSquares += 1;
    const occ = chess.get(sq);
    if (occ && occ.color === defenderColor && occ.type === 'p') {
      blockedByOwnPawns += 1;
    }
  }

  return escapeSquares > 0 && blockedByOwnPawns === escapeSquares;
}

/**
 * Detects whether any single defending piece is the sole defender of 2+
 * attacked pieces of `defenderColor`.
 */
export function detectOverloadedPiece(
  fen: string,
  defenderColor: Color,
): Square | null {
  const chess = new Chess(fen);
  const opponent = oppositeColor(defenderColor);
  const soleDutyCounts = new Map<Square, number>();

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== defenderColor || cell.type === 'k') continue;
      const attackers = chess.attackers(cell.square, opponent);
      if (attackers.length === 0) continue;

      const defenders = chess.attackers(cell.square, defenderColor);
      if (defenders.length === 1) {
        const soleDefender = defenders[0];
        const count = (soleDutyCounts.get(soleDefender) ?? 0) + 1;
        soleDutyCounts.set(soleDefender, count);
        if (count >= 2) {
          return soleDefender;
        }
      }
    }
  }

  return null;
}

export function detectMateThreat(lines: AnalysisLine[]): boolean {
  return Boolean(lines[0] && lines[0].mate !== null && lines[0].mate > 0);
}

/**
 * The tactical pattern behind a blunder or mistake, from the side that made it.
 */
export function detectPrimaryPattern(
  record: Pick<MoveRecord, 'fenAfter' | 'color' | 'opponentReplyUci'> & {
    flags: Pick<MoveRecord['flags'], 'allowedMate' | 'missedMate' | 'hungPiece'>;
  },
): TacticalPattern | null {
  const { fenAfter, color: playerColor, opponentReplyUci, flags } = record;

  if (flags.allowedMate) {
    return detectBackRankWeakness(fenAfter, playerColor) ? 'back-rank' : 'mate';
  }
  // The mate that got away was the other king's.
  if (flags.missedMate) return 'mate';

  const opponentColor = oppositeColor(playerColor);

  if (opponentReplyUci && opponentReplyUci.length >= 4) {
    try {
      const chessAfterReply = new Chess(fenAfter);
      const reply = chessAfterReply.move({
        from: opponentReplyUci.slice(0, 2) as Square,
        to: opponentReplyUci.slice(2, 4) as Square,
        promotion:
          opponentReplyUci.length >= 5
            ? (opponentReplyUci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });

      const fork = detectFork(chessAfterReply.fen(), reply.to, opponentColor);
      if (fork.isFork) {
        return 'fork';
      }

      const pinOrSkewer = pinOrSkewerFromMove(chessAfterReply.fen(), reply.to, opponentColor);
      if (pinOrSkewer) {
        return pinOrSkewer.type;
      }
    } catch {
      // Ignore malformed reply UCI
    }
  }

  if (flags.hungPiece) {
    return 'loose-piece';
  }

  if (detectOverloadedPiece(fenAfter, playerColor)) {
    return 'overloaded-piece';
  }

  if (detectBackRankWeakness(fenAfter, playerColor)) {
    return 'back-rank';
  }

  const looseAttacked = findLoosePieces(fenAfter, playerColor).filter(
    (item) => item.isAttacked && PIECE_VALUES[item.piece] >= 3,
  );
  if (looseAttacked.length > 0) {
    return 'loose-piece';
  }

  return null;
}
