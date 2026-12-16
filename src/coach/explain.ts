import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCp, uciPvToSan, winPct } from '../analysis/classify';
import type { MoveClass, MoveRecord } from '../analysis/types';
import type { AnalysisLine } from '../engine/types';
import {
  PATTERN_LABELS,
  PIECE_NAMES,
  PIECE_VALUES,
} from './patterns';
import {
  truncateLineAtLimitAndTerminal,
  type LineTermination,
} from './lineExtend';
import { detectGamePhase } from './strategy';
import {
  clampMovesAhead,
  MOVES_AHEAD_DEFAULT,
  type BestMoveAdvice,
  type DetectedThreat,
  type ExplanationStyle,
  type TacticalPattern,
} from './types';

export function computeMoveAccuracy(winPctLoss: number): number {
  const raw = 103.1668 * Math.exp(-0.04354 * Math.max(0, winPctLoss)) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

export function computeAverageAccuracy(records: MoveRecord[]): number | null {
  if (records.length === 0) return null;
  const total = records.reduce(
    (sum, rec) => sum + computeMoveAccuracy(rec.winPctLoss),
    0,
  );
  return total / records.length;
}

export function formatEvalNumber(cp: number, mate: number | null): string {
  if (mate !== null) {
    if (mate === 0) return 'Mate';
    const abs = Math.abs(mate);
    return mate > 0 ? `+M${abs}` : `-M${abs}`;
  }
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}

export function describeEvalPlain(evalCp: number, mate: number | null): string {
  if (mate !== null) {
    if (mate > 0) return `Forced checkmate for you in ${mate}`;
    if (mate < 0) return `Opponent has forced checkmate in ${Math.abs(mate)}`;
    return 'Checkmate';
  }

  if (evalCp >= 300) return 'Winning for you';
  if (evalCp >= 150) return 'You are clearly better';
  if (evalCp >= 50) return 'You are slightly better';
  if (evalCp > -50) return 'Equal';
  if (evalCp > -150) return 'You are slightly worse';
  if (evalCp > -300) return 'You are clearly worse';
  return 'Winning for your opponent';
}

export function getPraiseMessage(moveClass: MoveClass): string {
  if (moveClass === 'great') return 'Great find!';
  if (moveClass === 'best') return 'Best move!';
  return 'Solid move';
}

function netMaterialGainInPv(
  fen: string,
  pvUci: string[],
  playerColor: Color,
  maxPlies: number = 4,
): { netPawns: number; biggestWonPiece: PieceSymbol | null } {
  const chess = new Chess(fen);
  let netPawns = 0;
  let biggestWonPiece: PieceSymbol | null = null;
  let biggestVal = 0;

  for (const uci of pvUci.slice(0, maxPlies)) {
    if (uci.length < 4) break;
    try {
      const moved = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion:
          uci.length >= 5
            ? (uci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });
      if (moved.captured) {
        const val = PIECE_VALUES[moved.captured];
        if (moved.color === playerColor) {
          netPawns += val;
          if (val > biggestVal) {
            biggestVal = val;
            biggestWonPiece = moved.captured;
          }
        } else {
          netPawns -= val;
        }
      }
    } catch {
      break;
    }
  }

  return { netPawns, biggestWonPiece };
}

function describeWonMaterial(
  netPawns: number,
  biggestWonPiece: PieceSymbol | null,
): string {
  if (netPawns >= 8) return 'wins a queen';
  if (netPawns >= 5) return 'wins a rook';
  if (netPawns >= 3) {
    if (biggestWonPiece === 'n') return 'wins a knight';
    if (biggestWonPiece === 'b') return 'wins a bishop';
    return 'wins a minor piece';
  }
  if (netPawns === 2) return 'wins the exchange';
  return 'wins a pawn';
}

export interface BuildBestMoveAdviceInput {
  fen: string;
  playerColor: Color;
  lines: AnalysisLine[];
  threat: DetectedThreat | null;
  style: ExplanationStyle;
  movesAhead?: number;
  overrideLineUci?: string[];
}

/**
 * Pure rule-based generator for the Best Move card (swappable with Gemini in Stage 6).
 */
export function buildBestMoveAdvice(
  input: BuildBestMoveAdviceInput,
): BestMoveAdvice | null {
  const { fen, playerColor, lines, threat, style } = input;
  const targetPlies = clampMovesAhead(input.movesAhead ?? MOVES_AHEAD_DEFAULT);
  const top = lines[0];
  if (!top || top.move.length < 4) {
    return null;
  }

  const from = top.move.slice(0, 2) as Square;
  const to = top.move.slice(2, 4) as Square;
  const promotion =
    top.move.length >= 5
      ? (top.move[4] as 'q' | 'r' | 'b' | 'n')
      : undefined;

  const evalCp = scoreToCp(top, false);
  const second = lines[1];
  const secondCp = second ? scoreToCp(second, false) : null;

  const winGap =
    secondCp !== null ? winPct(evalCp) - winPct(secondCp) : 0;
  const cpGap = secondCp !== null ? evalCp - secondCp : 0;
  const isOnlyMove = second !== undefined && winGap >= 15;
  const hasOpportunity = second !== undefined && cpGap >= 150;

  const sourcePv =
    input.overrideLineUci && input.overrideLineUci.length > 0
      ? input.overrideLineUci
      : top.pv;
  const truncated = truncateLineAtLimitAndTerminal(fen, sourcePv, targetPlies);
  const lineUci = truncated.uci;
  const lineSan = truncated.san;
  const termination: LineTermination = truncated.termination;
  const terminationNote = truncated.terminationNote;
  const moveSan = lineSan[0] ?? top.move;

  const reasons: string[] = [];
  const chess = new Chess(fen);
  const phase = detectGamePhase(fen);

  let playedMove: ReturnType<Chess['move']> | null = null;
  let fenAfterBest = fen;
  try {
    playedMove = chess.move({ from, to, promotion });
    fenAfterBest = chess.fen();
  } catch {
    return null;
  }

  const { netPawns, biggestWonPiece } = netMaterialGainInPv(
    fen,
    top.pv,
    playerColor,
    4,
  );

  // Rule checks on the engine line
  if (top.mate !== null && top.mate > 0) {
    reasons.push(`forces checkmate in ${top.mate}`);
  } else if (netPawns >= 1) {
    reasons.push(describeWonMaterial(netPawns, biggestWonPiece));
  }

  if (chess.isCheck() && !(top.mate !== null && top.mate > 0)) {
    reasons.push('gives check and seizes the initiative');
  }

  // Threat defense check
  if (threat?.hasThreat && threat.targetSquare) {
    if (from === threat.targetSquare) {
      reasons.push(
        `moves your threatened ${PIECE_NAMES[playedMove.piece]} to safety`,
      );
    } else if (threat.from && to === threat.from) {
      reasons.push('captures the threatening piece');
    } else {
      const afterChess = new Chess(fenAfterBest);
      if (afterChess.attackers(threat.targetSquare, playerColor).length > 0) {
        const pieceWord = threat.targetPiece
          ? PIECE_NAMES[threat.targetPiece]
          : 'piece';
        reasons.push(`defends your threatened ${pieceWord} on ${threat.targetSquare}`);
      } else {
        reasons.push('neutralizes your opponent’s threat');
      }
    }
  }

  // Castling / king safety / endgame king activation
  if (playedMove.isKingsideCastle() || playedMove.isQueensideCastle()) {
    reasons.push('castles your king to safety and brings a rook into play');
  } else if (playedMove.piece === 'k' && phase === 'endgame') {
    reasons.push('activates your king for the endgame');
  }

  // Development off starting rank
  const backRank = playerColor === 'w' ? '1' : '8';
  if (
    (playedMove.piece === 'n' || playedMove.piece === 'b') &&
    from[1] === backRank
  ) {
    reasons.push(`develops your ${PIECE_NAMES[playedMove.piece]} into the game`);
  }

  // Center control
  if (['d4', 'e4', 'd5', 'e5'].includes(to)) {
    reasons.push(`claims central control on ${to}`);
  }

  // Rook to open file
  if (playedMove.piece === 'r') {
    const file = to[0];
    let hasOwnPawnOnFile = false;
    for (let r = 1; r <= 8; r += 1) {
      const p = chess.get(`${file}${r}` as Square);
      if (p?.color === playerColor && p.type === 'p') hasOwnPawnOnFile = true;
    }
    if (!hasOwnPawnOnFile) {
      reasons.push(`places your rook on the open ${file}-file`);
    }
  }

  // Bishop pair gain
  if (playedMove.captured === 'b') {
    const ownBishops = chess.findPiece({ type: 'b', color: playerColor }).length;
    if (ownBishops === 2) {
      reasons.push('wins the bishop pair');
    }
  }

  // Only-move emphasis
  if (isOnlyMove) {
    reasons.push('is the only move that holds your position together');
  }

  if (reasons.length === 0) {
    reasons.push('improves piece coordination and keeps your position solid');
  }

  // Format Simple (1–2 sentences) vs Detailed (up to 4 sentences)
  const primaryReasons = reasons.slice(0, 2).join(' and ');
  let explanation = `${moveSan} ${primaryReasons}.`;

  if (style === 'detailed') {
    const extraSentences: string[] = [];
    if (reasons.length > 2) {
      extraSentences.push(`It also ${reasons[2]}.`);
    }
    if (isOnlyMove) {
      extraSentences.push(
        'Alternative moves drop significant winning chances here, so precision matters.',
      );
    } else if (phase === 'opening') {
      extraSentences.push(
        'Plan: keep developing smoothly and watch for central pawn breaks.',
      );
    } else if (phase === 'middlegame') {
      extraSentences.push(
        'Plan: coordinate your pieces around this square and look for tactical targets.',
      );
    } else {
      extraSentences.push(
        'Plan: stay active with your king and support any passed pawns.',
      );
    }
    explanation = [explanation, ...extraSentences.slice(0, 3)].join(' ');
  }

  // Future-of-this-move summary sentence
  const evalFormatted = formatEvalNumber(evalCp, top.mate);
  let lineSummary: string;
  if (termination !== 'none' && terminationNote) {
    lineSummary = terminationNote;
  } else if (top.mate !== null && top.mate > 0) {
    lineSummary = `This line forces checkmate in ${top.mate}.`;
  } else if (top.mate !== null && top.mate < 0) {
    lineSummary = `This is the most resilient defense against a forced mate in ${Math.abs(top.mate)}.`;
  } else if (netPawns >= 1) {
    lineSummary = `This line ${describeWonMaterial(netPawns, biggestWonPiece)} and leaves you at ${evalFormatted}.`;
  } else if (phase === 'endgame') {
    lineSummary = `This line guides you into a steady endgame evaluated at ${evalFormatted}.`;
  } else {
    lineSummary = `This line keeps the position well-balanced around ${evalFormatted}.`;
  }

  const alternatives = lines.slice(1, 3).map((line) => {
    const altSan = uciPvToSan(fen, [line.move], 1)[0] ?? line.move;
    return {
      moveSan: altSan,
      moveUci: line.move,
      evalCp: scoreToCp(line, false),
      mate: line.mate,
    };
  });

  return {
    moveUci: top.move,
    moveSan,
    from,
    to,
    evalCp,
    mate: top.mate,
    isOnlyMove,
    hasOpportunity,
    reasons,
    explanation,
    lineSan,
    lineUci,
    lineSummary,
    alternatives,
  };
}

export interface WarningExplanationInput {
  record: MoveRecord;
  opponentReplySan: string | null;
  opponentReplyTargetPiece: PieceSymbol | null;
  opponentReplyTargetSquare: Square | null;
  pattern: TacticalPattern | null;
  style: ExplanationStyle;
}

export interface WarningExplanationText {
  headline: string;
  body: string;
  patternLabel: string | null;
  nextTimeTip: string | null;
}

/**
 * Pure rule-based explanation for post-move warnings (swappable with Gemini in Stage 6).
 */
export function buildWarningExplanation(
  input: WarningExplanationInput,
): WarningExplanationText {
  const {
    record,
    opponentReplySan,
    opponentReplyTargetPiece,
    opponentReplyTargetSquare,
    pattern,
    style,
  } = input;

  const swingPawns = Math.min(
    99,
    Math.abs(record.evalBeforeCp - record.evalAfterCp) / 100,
  ).toFixed(1);

  let headline: string;
  if (record.class === 'inaccuracy') {
    headline = `Inaccuracy: you gave away a little advantage (${swingPawns} pawns)`;
  } else if (record.class === 'mistake') {
    headline = `Mistake: you lost about ${swingPawns} pawns of advantage`;
  } else if (record.flags.allowedMate) {
    headline = 'Blunder! This allows your opponent a forced checkmate';
  } else if (record.flags.missedMate) {
    headline = 'Blunder! You missed a forced checkmate';
  } else {
    headline = `Blunder! You lost about ${swingPawns} pawns of advantage`;
  }

  let body: string;
  if (
    record.flags.hungPiece &&
    opponentReplyTargetPiece &&
    opponentReplyTargetSquare &&
    opponentReplySan
  ) {
    const pieceName = PIECE_NAMES[opponentReplyTargetPiece];
    body = `Your ${pieceName} on ${opponentReplyTargetSquare} can now be captured by ${opponentReplySan}.`;
  } else if (record.flags.allowedMate) {
    const mateIn = record.mateAfter !== null ? Math.abs(record.mateAfter) : null;
    body = mateIn
      ? `This lets your opponent force checkmate in ${mateIn}.`
      : 'This lets your opponent force checkmate.';
  } else if (record.flags.missedMate) {
    const mateIn = record.mateBefore ?? null;
    body = mateIn
      ? `You had a forced checkmate in ${mateIn} starting with ${record.bestMoveSan}.`
      : `You had a forced checkmate starting with ${record.bestMoveSan}.`;
  } else if (record.flags.missedOpportunity) {
    let missedPiece = 'material';
    try {
      const chessBefore = new Chess(record.fenBefore);
      const bestMove = chessBefore.move({
        from: record.bestMoveUci.slice(0, 2) as Square,
        to: record.bestMoveUci.slice(2, 4) as Square,
        promotion:
          record.bestMoveUci.length >= 5
            ? (record.bestMoveUci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined,
      });
      if (bestMove.captured) {
        missedPiece = `a ${PIECE_NAMES[bestMove.captured]}`;
      }
    } catch {
      // keep generic "material"
    }
    body = `You could have won ${missedPiece} with ${record.bestMoveSan}.`;
  } else {
    body = `Playing ${record.bestMoveSan} instead keeps your pieces better coordinated and avoids giving your opponent the initiative.`;
  }

  const patternLabel = pattern ? PATTERN_LABELS[pattern] : null;
  let nextTimeTip: string | null = null;

  if (style === 'detailed') {
    if (record.flags.hungPiece || pattern === 'loose-piece') {
      nextTimeTip =
        'Before moving, scan the destination square and your loose pieces to make sure everything stays defended.';
    } else if (pattern === 'fork') {
      nextTimeTip =
        'Watch for enemy knights or queens that can attack two of your valuable pieces at once.';
    } else if (pattern === 'pin' || pattern === 'skewer') {
      nextTimeTip =
        'Check diagonals and files where your king or queen lines up with another piece.';
    } else if (pattern === 'back-rank') {
      nextTimeTip =
        'Give your castled king a breathing square (luft) or keep a rook guarding the back rank.';
    } else if (record.flags.allowedMate) {
      nextTimeTip =
        'Always check your opponent’s checks and mate threats before pushing pawns near your king.';
    } else if (record.flags.missedMate || record.flags.missedOpportunity) {
      nextTimeTip =
        'Check all forcing moves first — checks, captures, and threats — before settling on a quiet move.';
    } else {
      nextTimeTip =
        'Compare your candidate move against your opponent’s sharpest reply before playing it.';
    }
  }

  return {
    headline,
    body,
    patternLabel: style === 'detailed' ? patternLabel : null,
    nextTimeTip,
  };
}
