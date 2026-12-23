import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { scoreToCp, uciPvToSan, winPct } from '../analysis/classify';
import type { MoveClass, MoveRecord } from '../analysis/types';
import { oppositeColor, PIECE_NAMES } from '../chess/pieces';
import type { AnalysisLine } from '../engine/types';
import { PATTERN_LABELS } from './patterns';
import { isHanging } from '../analysis/exchange';
import { describeSwing, swingOfLine } from './material';
import { fileFor, headsForCenter, isDeveloping } from './moveFacts';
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
  if (moveClass === 'brilliant') return 'Brilliant!';
  if (moveClass === 'great') return 'Great find!';
  if (moveClass === 'best') return 'Best move!';
  if (moveClass === 'excellent') return 'Excellent!';
  return 'Solid move';
}

/** Who a score favours, in words. `cp` is from `mover`'s side. */
function describeBalance(cp: number, mover: Color): string {
  const size = Math.abs(cp);
  if (size < 50) return 'keeps the game level';
  const side = cp > 0 === (mover === 'w') ? 'White' : 'Black';
  if (size < 150) return `leaves ${side} slightly better`;
  if (size < 300) return `leaves ${side} clearly better`;
  return `leaves ${side} winning`;
}

/** Your side is better from here up, and lost from here down (pawns x100). */
const EDGE_CP = 150;

function describeOnlyMove(evalCp: number, secondCp: number): string {
  if (evalCp <= -EDGE_CP) return 'puts up the toughest fight';
  if (evalCp < EDGE_CP) return 'is the only move that holds your position together';
  return secondCp < EDGE_CP
    ? 'is the only move that keeps your advantage'
    : 'is clearly the strongest move';
}

/** Both of your bishops against one, still true after the reply. */
function winsBishopPair(fen: string, lineUci: string[], player: Color): boolean {
  const chess = new Chess(fen);
  try {
    for (const uci of lineUci.slice(0, 2)) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    }
  } catch {
    return false;
  }
  const bishops = (color: Color) => chess.findPiece({ type: 'b', color }).length;
  return bishops(player) === 2 && bishops(oppositeColor(player)) < 2;
}

/** How a move deals with a threat, or null when it is an answer in some other way. */
function answerToThreat(threat: DetectedThreat, move: Move, player: Color): string | null {
  const target = threat.targetSquare;
  if (!threat.hasThreat || !threat.from) return null;
  if (move.to === threat.from) return 'captures the threatening piece';
  if (!target) return null;

  const opponent = oppositeColor(player);
  const piece = PIECE_NAMES[threat.targetPiece ?? 'p'];
  if (move.from === target) {
    return isHanging(move.after, move.to, opponent)
      ? null
      : `moves your threatened ${piece} to safety`;
  }
  if (threat.kind !== 'capture' || isHanging(move.after, target, opponent)) return null;
  const defends = new Chess(move.after).attackers(target, player).includes(move.to);
  return defends
    ? `defends your threatened ${piece} on ${target}`
    : `keeps your ${piece} on ${target} safe`;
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
 * Pure rule-based generator for the Best Move card (Gemini may reword it).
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

  const wins = describeSwing(swingOfLine(fen, top.pv, playerColor));

  // Rule checks on the engine line
  if (top.mate !== null && top.mate > 0) {
    reasons.push(`forces checkmate in ${top.mate}`);
  } else if (wins) {
    reasons.push(wins);
  }

  if (chess.isCheck() && !(top.mate !== null && top.mate > 0)) {
    reasons.push('gives check');
  }

  const threatAnswer = threat ? answerToThreat(threat, playedMove, playerColor) : null;
  if (threatAnswer) reasons.push(threatAnswer);

  // Castling / king safety / endgame king activation
  if (playedMove.isKingsideCastle() || playedMove.isQueensideCastle()) {
    reasons.push('castles your king to safety and brings a rook into play');
  } else if (playedMove.piece === 'k' && phase === 'endgame' && headsForCenter(from, to)) {
    reasons.push('activates your king for the endgame');
  }

  if (isDeveloping(playedMove)) {
    reasons.push(`develops your ${PIECE_NAMES[playedMove.piece]} into the game`);
  }

  // Center control
  if (['d4', 'e4', 'd5', 'e5'].includes(to)) {
    reasons.push(`claims central control on ${to}`);
  }

  // A rook changing files for one without its own pawns
  const file = playedMove.piece === 'r' && from[0] !== to[0] ? fileFor(fenAfterBest, to, playerColor) : null;
  if (file) reasons.push(`places your rook on the ${file} ${to[0]}-file`);

  if (playedMove.captured === 'b' && winsBishopPair(fen, top.pv, playerColor)) {
    reasons.push('wins the bishop pair');
  }

  // Only-move emphasis
  if (isOnlyMove) reasons.push(describeOnlyMove(evalCp, secondCp ?? 0));

  if (reasons.length === 0) {
    reasons.push(
      evalCp <= -EDGE_CP
        ? 'makes it hardest for your opponent'
        : "is the engine's first choice here",
    );
  }

  // Format Simple (1–2 sentences) vs Detailed (up to 4 sentences)
  const primaryReasons = reasons.slice(0, 2).join(' and ');
  let explanation = `${moveSan} ${primaryReasons}.`;

  if (style === 'detailed') {
    const extraSentences: string[] = [];
    if (reasons.length > 2) {
      extraSentences.push(`It also ${reasons[2]}.`);
    }
    if (top.mate !== null) {
      // A forced mate needs no plan beyond itself.
    } else if (isOnlyMove) {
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
  } else {
    const balance = describeBalance(evalCp, playerColor);
    lineSummary = `This line ${wins ? `${wins} and ` : ''}${balance} (${evalFormatted}).`;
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

/** "Mistake: you lost about 1.8 pawns of advantage" and its relatives. */
function describeSlip(record: MoveRecord): string {
  const label =
    record.class === 'blunder'
      ? 'Blunder!'
      : record.class === 'mistake'
        ? 'Mistake:'
        : record.class === 'inaccuracy'
          ? 'Inaccuracy:'
          : null;
  // Good moves get here when they passed up something better.
  if (!label) {
    return record.flags.missedMate ? 'There was a forced checkmate here' : 'There was something stronger here';
  }
  const say = (text: string) =>
    `${label} ${label.endsWith('!') ? text[0].toUpperCase() + text.slice(1) : text}`;

  if (record.flags.missedMate) {
    return say(record.class === 'inaccuracy' ? 'there was a forced checkmate here' : 'you missed a forced checkmate');
  }
  if (record.flags.allowedMate) return say('this allows your opponent a forced checkmate');
  const lost = Math.abs(record.evalBeforeCp - record.evalAfterCp) / 100;
  // The engine's numbers near a mate mean "completely lost", not pawns.
  if (lost >= 15) return say('this gives the whole game away');
  const pawns = lost.toFixed(1);
  return say(
    record.class === 'inaccuracy'
      ? `you gave away a little advantage (${pawns} pawns)`
      : `you lost about ${pawns} pawns of advantage`,
  );
}

/** "Better was d4, then c5 e4.": the engine's move and what it expects next. */
export function betterMove(record: Pick<MoveRecord, 'bestMoveSan' | 'bestLineSan'>): string {
  const next = (record.bestLineSan ?? []).slice(1, 3).join(' ');
  return `Better was ${record.bestMoveSan}${next ? `, then ${next}` : ''}.`;
}

/**
 * Pure rule-based explanation for post-move warnings (Gemini may reword it).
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

  const headline = describeSlip(record);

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
    const line = record.topLines[0]?.pv ?? [record.bestMoveUci];
    const missed = describeSwing(swingOfLine(record.fenBefore, line, record.color));
    body = missed
      ? `Better was ${record.bestMoveSan}, which ${missed}.`
      : betterMove(record);
  } else {
    body = betterMove(record);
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
        'Give your king a breathing square (luft) or keep a rook guarding the back rank.';
    } else if (record.flags.allowedMate) {
      nextTimeTip =
        'Always check your opponent’s checks and mate threats before pushing pawns near your king.';
    } else if (record.flags.missedMate || record.flags.missedOpportunity) {
      nextTimeTip =
        'Check all forcing moves first (checks, captures, and threats) before settling on a quiet move.';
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
