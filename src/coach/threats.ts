import { Chess, type Square } from 'chess.js';
import { scoreToCp } from '../analysis/classify';
import type { AnalysisLine } from '../engine/types';
import {
  detectFork,
  oppositeColor,
  PIECE_NAMES,
  PIECE_VALUES,
} from './patterns';
import type { DetectedThreat } from './types';

const THREAT_CP_THRESHOLD = 150;

/**
 * Builds a null-move FEN (swaps side to move, clears en-passant square) so
 * Stockfish can evaluate what the opponent threatens if given a free move.
 * Returns null if the side to move is currently in check (illegal null move).
 */
export function buildNullMoveFen(fen: string): string | null {
  try {
    const chess = new Chess(fen);
    if (chess.isCheck() || chess.isGameOver()) {
      return null;
    }
  } catch {
    return null;
  }

  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return null;

  const [placement, turn, castling, , halfmove = '0', fullmove = '1'] = parts;
  const swappedTurn = turn === 'w' ? 'b' : 'w';
  return `${placement} ${swappedTurn} ${castling} - ${halfmove} ${fullmove}`;
}

export function createNoThreat(): DetectedThreat {
  return {
    hasThreat: false,
    moveUci: null,
    moveSan: null,
    from: null,
    to: null,
    targetPiece: null,
    targetSquare: null,
    kind: null,
    cpGain: 0,
    mateIn: null,
    summary: 'No immediate threat from your opponent',
  };
}

/**
 * Evaluates opponent's null-move lines (from opponent's perspective) to
 * identify whether there is a genuine tactical threat on the board.
 */
export function detectThreat(
  currentFen: string,
  nullMoveLines: AnalysisLine[],
): DetectedThreat {
  const nullFen = buildNullMoveFen(currentFen);
  if (!nullFen || nullMoveLines.length === 0) {
    return createNoThreat();
  }

  const top = nullMoveLines[0];
  if (!top || top.move.length < 4) {
    return createNoThreat();
  }

  const second = nullMoveLines[1];
  const topCp = scoreToCp(top, false);
  const secondCp = second ? scoreToCp(second, false) : 0;
  const cpGain = second ? Math.max(0, topCp - secondCp) : Math.max(0, topCp);

  const from = top.move.slice(0, 2) as Square;
  const to = top.move.slice(2, 4) as Square;
  const promotion =
    top.move.length >= 5
      ? (top.move[4] as 'q' | 'r' | 'b' | 'n')
      : undefined;

  let moveSan = top.move;
  let capturedPiece: ReturnType<Chess['move']>['captured'];
  let movingPieceValue = 0;
  let capturedUndefended = false;
  let givesCheck = false;
  let fenAfterThreat = '';
  const currentChess = new Chess(currentFen);
  const playerColor = currentChess.turn();
  const opponentColor = oppositeColor(playerColor);

  try {
    const nullChess = new Chess(nullFen);
    const targetBefore = nullChess.get(to);
    if (targetBefore && targetBefore.color === playerColor) {
      capturedUndefended =
        nullChess.attackers(to, playerColor).length === 0;
    }

    const executed = nullChess.move({ from, to, promotion });
    moveSan = executed.san;
    capturedPiece = executed.captured;
    movingPieceValue = PIECE_VALUES[executed.piece];
    givesCheck = nullChess.isCheck();
    fenAfterThreat = nullChess.fen();
  } catch {
    return createNoThreat();
  }

  // 1. Mate threat
  if (top.mate !== null && top.mate > 0) {
    return {
      hasThreat: true,
      moveUci: top.move,
      moveSan,
      from,
      to,
      targetPiece: capturedPiece ?? null,
      targetSquare: capturedPiece ? to : null,
      kind: 'mate',
      cpGain,
      mateIn: top.mate,
      summary: `Threat: your opponent threatens checkmate in ${top.mate} with ${moveSan}`,
    };
  }

  // 2. Capture of an undefended or higher-value piece
  if (capturedPiece) {
    const capturedVal = PIECE_VALUES[capturedPiece];
    const winsExchange = capturedVal > movingPieceValue;
    const capturesUndefended = capturedUndefended && capturedVal >= 1;
    const significantCapture =
      capturedVal >= 3 && (cpGain >= THREAT_CP_THRESHOLD || topCp >= THREAT_CP_THRESHOLD);

    if (winsExchange || capturesUndefended || significantCapture) {
      const pieceName = PIECE_NAMES[capturedPiece];
      return {
        hasThreat: true,
        moveUci: top.move,
        moveSan,
        from,
        to,
        targetPiece: capturedPiece,
        targetSquare: to,
        kind: 'capture',
        cpGain,
        mateIn: null,
        summary: `Threat: your ${pieceName} on ${to} can be captured by ${moveSan}`,
      };
    }
  }

  // 3. Fork threat
  const fork = detectFork(fenAfterThreat, to, opponentColor);
  if (fork.isFork && (cpGain >= 100 || topCp >= THREAT_CP_THRESHOLD)) {
    return {
      hasThreat: true,
      moveUci: top.move,
      moveSan,
      from,
      to,
      targetPiece: fork.targets[0]?.piece ?? null,
      targetSquare: fork.targets[0]?.square ?? null,
      kind: 'fork',
      cpGain,
      mateIn: null,
      summary: `Threat: your opponent threatens a fork with ${moveSan}`,
    };
  }

  // 4. Check that wins material / tactical swing >= 150 cp
  if (givesCheck && cpGain >= THREAT_CP_THRESHOLD) {
    return {
      hasThreat: true,
      moveUci: top.move,
      moveSan,
      from,
      to,
      targetPiece: null,
      targetSquare: null,
      kind: 'check-win',
      cpGain,
      mateIn: null,
      summary: `Threat: ${moveSan} gives check and wins material`,
    };
  }

  // 5. General tactical threat winning >= 150 cp over alternatives
  if (cpGain >= THREAT_CP_THRESHOLD) {
    return {
      hasThreat: true,
      moveUci: top.move,
      moveSan,
      from,
      to,
      targetPiece: capturedPiece ?? null,
      targetSquare: capturedPiece ? to : null,
      kind: 'tactical',
      cpGain,
      mateIn: null,
      summary: capturedPiece
        ? `Threat: your ${PIECE_NAMES[capturedPiece]} on ${to} can be captured by ${moveSan}`
        : `Threat: your opponent has a strong tactical threat with ${moveSan}`,
    };
  }

  return createNoThreat();
}
