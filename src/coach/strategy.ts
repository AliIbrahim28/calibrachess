import { Chess, type Color, type Square } from 'chess.js';
import { oppositeColor, PIECE_NAMES, PIECE_VALUES } from '../chess/pieces';
import { findLoosePieces } from './patterns';
import type { GamePhase, StrategyPlan, StrategyTip } from './types';

const FILES = 'abcdefgh';

/** Rooks, knights and bishops left on both sides together. */
const ENDGAME_MAX_PIECES = 6;
/** A king walking out is only safe advice against this little: a rook and a minor piece. */
const SAFE_FOR_KING_MAX = 8;

/** The opponent has no queen and too few pieces to hunt a king in the open. */
function isSafeToActivateKing(chess: Chess, opponent: Color): boolean {
  let material = 0;
  for (const cell of chess.board().flat()) {
    if (!cell || cell.color !== opponent || cell.type === 'k' || cell.type === 'p') continue;
    if (cell.type === 'q') return false;
    material += PIECE_VALUES[cell.type];
  }
  return material <= SAFE_FOR_KING_MAX;
}

export function detectGamePhase(fen: string): GamePhase {
  const chess = new Chess(fen);
  let whiteQueens = 0;
  let blackQueens = 0;
  let totalNonPawnMaterial = 0;
  let pieces = 0;

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k' || cell.type === 'p') continue;
      totalNonPawnMaterial += PIECE_VALUES[cell.type];
      pieces += 1;
      if (cell.type === 'q') {
        if (cell.color === 'w') whiteQueens += 1;
        else blackQueens += 1;
      }
    }
  }

  // An early queen trade is not an endgame yet: most pieces have to be gone too.
  const queensOff = whiteQueens === 0 && blackQueens === 0;
  if ((queensOff && pieces <= ENDGAME_MAX_PIECES) || totalNonPawnMaterial <= 20) {
    return 'endgame';
  }

  const moveNumber = chess.moveNumber();
  if (moveNumber <= 10) {
    return 'opening';
  }

  return 'middlegame';
}

function findPassedPawns(chess: Chess, color: Color): Square[] {
  const opponentPawns: [number, number][] = [];
  const playerPawns: { square: Square; file: number; rank: number }[] = [];

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type !== 'p') continue;
      const file = cell.square.charCodeAt(0) - 97;
      const rank = Number(cell.square[1]) - 1;
      if (cell.color === color) {
        playerPawns.push({ square: cell.square, file, rank });
      } else {
        opponentPawns.push([file, rank]);
      }
    }
  }

  const passed: Square[] = [];
  for (const pawn of playerPawns) {
    const blocked = opponentPawns.some(([of, or]) => {
      if (Math.abs(of - pawn.file) > 1) return false;
      return color === 'w' ? or > pawn.rank : or < pawn.rank;
    });
    if (!blocked) {
      passed.push(pawn.square);
    }
  }

  return passed;
}

function findOpenFiles(chess: Chess, color: Color): string[] {
  const openFiles: string[] = [];
  for (let file = 0; file < 8; file += 1) {
    let hasOwnPawn = false;
    let hasOwnRook = false;
    for (let rank = 1; rank <= 8; rank += 1) {
      const sq = `${FILES[file]}${rank}` as Square;
      const occ = chess.get(sq);
      if (occ?.color === color && occ.type === 'p') hasOwnPawn = true;
      if (occ?.color === color && occ.type === 'r') hasOwnRook = true;
    }
    if (!hasOwnPawn && !hasOwnRook) {
      openFiles.push(FILES[file]);
    }
  }
  return openFiles;
}

function hasIntactPawnShield(chess: Chess, color: Color): boolean {
  const kingSq = chess.findPiece({ type: 'k', color })[0];
  if (!kingSq) return true;

  const kf = kingSq.charCodeAt(0) - 97;
  const kr = Number(kingSq[1]) - 1;
  const backRank = color === 'w' ? 0 : 7;
  if (kr !== backRank || (kf >= 3 && kf <= 5)) {
    return true; // Not castled on a wing
  }

  const shieldRank = color === 'w' ? 2 : 7;
  let shieldPawns = 0;
  for (let df = -1; df <= 1; df += 1) {
    const f = kf + df;
    if (f < 0 || f > 7) continue;
    const sq = `${FILES[f]}${shieldRank}` as Square;
    const occ = chess.get(sq);
    if (occ?.color === color && occ.type === 'p') {
      shieldPawns += 1;
    }
  }

  return shieldPawns >= 2;
}

export function generateStrategyPlan(
  fen: string,
  playerColor: Color,
  evalCpFromPlayer: number,
): StrategyPlan {
  const chess = new Chess(fen);
  const phase = detectGamePhase(fen);
  const opponent = oppositeColor(playerColor);
  const tips: StrategyTip[] = [];

  if (phase === 'opening') {
    const startMinors: Square[] =
      playerColor === 'w'
        ? ['b1', 'c1', 'f1', 'g1']
        : ['b8', 'c8', 'f8', 'g8'];
    const undeveloped = startMinors.filter((sq) => {
      const p = chess.get(sq);
      return p?.color === playerColor && (p.type === 'n' || p.type === 'b');
    }).length;

    const kingHome: Square = playerColor === 'w' ? 'e1' : 'e8';
    const kingSq = chess.findPiece({ type: 'k', color: playerColor })[0];
    const castlingRights = chess.getCastlingRights(playerColor);
    const canStillCastle = castlingRights.k || castlingRights.q;

    const centerSquares: Square[] = ['d4', 'e4', 'd5', 'e5'];
    const hasCenterPawn = centerSquares.some((sq) => {
      const p = chess.get(sq);
      return p?.color === playerColor && p.type === 'p';
    });

    const queenHome: Square = playerColor === 'w' ? 'd1' : 'd8';
    const queenSq = chess.findPiece({ type: 'q', color: playerColor })[0];
    const queenOutEarly = queenSq && queenSq !== queenHome && undeveloped >= 2;

    if (!hasCenterPawn) {
      tips.push({
        icon: '🎯',
        text: 'Fight for the center with your d- or e-pawn.',
      });
    }

    if (undeveloped > 0) {
      tips.push({
        icon: '♞',
        text: `Develop your knights and bishops (${undeveloped} still on the starting rank).`,
      });
    }

    if (kingSq === kingHome && canStillCastle) {
      tips.push({
        icon: '🏰',
        text: 'You have not castled yet and your king is still in the center.',
      });
    }

    if (queenOutEarly && tips.length < 3) {
      tips.push({
        icon: '♛',
        text: 'Avoid moving your queen repeatedly while minor pieces are undeveloped.',
      });
    }

    if (tips.length < 2) {
      tips.push({
        icon: '🔗',
        text: 'Connect your rooks and prepare a central pawn break.',
      });
    }
  } else if (phase === 'middlegame') {
    const opponentLoose = findLoosePieces(fen, opponent).filter(
      (lp) => PIECE_VALUES[lp.piece] >= 3,
    );
    const ownLoose = findLoosePieces(fen, playerColor).filter(
      (lp) => PIECE_VALUES[lp.piece] >= 3,
    );

    if (opponentLoose.length > 0) {
      const target = opponentLoose[0];
      tips.push({
        icon: '⚡',
        text: `Look for tactics against your opponent's loose ${PIECE_NAMES[target.piece]} on ${target.square}.`,
      });
    } else if (ownLoose.length > 0) {
      const target = ownLoose[0];
      tips.push({
        icon: '🛡',
        text: `Keep an eye on your undefended ${PIECE_NAMES[target.piece]} on ${target.square}.`,
      });
    }

    if (!hasIntactPawnShield(chess, playerColor)) {
      tips.push({
        icon: '👑',
        text: 'Watch your king safety: the pawns in front of your king have gaps.',
      });
    }

    const openFiles = findOpenFiles(chess, playerColor);
    const hasRook = chess.findPiece({ type: 'r', color: playerColor }).length > 0;
    if (hasRook && openFiles.length > 0) {
      tips.push({
        icon: '♜',
        text: `Aim to place a rook on the open or half-open ${openFiles[0]}-file.`,
      });
    }

    const ownBishops = chess.findPiece({ type: 'b', color: playerColor }).length;
    const oppBishops = chess.findPiece({ type: 'b', color: opponent }).length;
    if (ownBishops >= 2 && oppBishops < 2 && tips.length < 3) {
      tips.push({
        icon: '♗',
        text: 'You hold the bishop pair, so look for pawn breaks to open diagonals.',
      });
    }

    if (tips.length < 2) {
      tips.push({
        icon: '♞',
        text: 'Look for strong outposts for your knights and coordinate a pawn break.',
      });
    }
  } else {
    // Endgame
    const kingSq = chess.findPiece({ type: 'k', color: playerColor })[0];
    if (kingSq) {
      const rank = Number(kingSq[1]);
      const kingPassive =
        (playerColor === 'w' && rank <= 2) ||
        (playerColor === 'b' && rank >= 7);
      if (kingPassive && isSafeToActivateKing(chess, opponent)) {
        tips.push({
          icon: '👑',
          text: 'Activate your king and bring it toward the center to help your pawns.',
        });
      }
    }

    const passedPawns = findPassedPawns(chess, playerColor);
    if (passedPawns.length > 0) {
      tips.push({
        icon: '⬆',
        text: `Push your passed pawn on ${passedPawns[0]} and support its advance.`,
      });
    }

    const hasRook = chess.findPiece({ type: 'r', color: playerColor }).length > 0;
    if (hasRook && (passedPawns.length > 0 || findPassedPawns(chess, opponent).length > 0)) {
      tips.push({
        icon: '♜',
        text: 'Place your rook behind passed pawns to support yours or stop your opponent’s.',
      });
    }

    if (tips.length < 2) {
      tips.push({
        icon: '♟',
        text: 'Keep your pawns connected and fight for king opposition.',
      });
    }
  }

  let evalTip: StrategyTip;
  if (evalCpFromPlayer >= 150) {
    evalTip = {
      icon: '⚖',
      text: 'Because you are ahead, simplify and trade pieces into a clean winning endgame.',
    };
  } else if (evalCpFromPlayer <= -150) {
    evalTip = {
      icon: '⚖',
      text: 'Because you are behind, keep pieces on the board and create complications.',
    };
  } else {
    evalTip = {
      icon: '⚖',
      text: 'Because the evaluation is equal, improve your least active piece.',
    };
  }

  return {
    phase,
    tips: tips.slice(0, 3),
    evalTip,
  };
}
