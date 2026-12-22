import { Chess, DEFAULT_POSITION, type Color, type Square } from 'chess.js';
import {
  isGoodOrBetter,
  isStandout,
  type MoveClass,
  type MoveRecord as ClassifiedMoveRecord,
} from '../analysis/types';
import {
  computeAverageAccuracy,
  formatEvalNumber,
} from '../coach/explain';
import {
  buildWarningLesson,
  type LessonColor,
  type LessonStep,
} from '../coach/lessons';
import { summarizeSpokenLine } from '../coach/lineExtend';
import {
  detectPrimaryPattern,
  PATTERN_LABELS,
  PIECE_NAMES,
  PIECE_VALUES,
} from '../coach/patterns';
import {
  captureOutcome,
  isDeveloping,
  onlyMoveOutcome,
  rooksAreConnected,
} from '../coach/moveFacts';
import { detectGamePhase } from '../coach/strategy';
import type {
  CoachWarning,
  ExplanationStyle,
  GamePhase,
  LessonLength,
  ReviewCommentOn,
  ReviewOpponentComments,
  TacticalPattern,
} from '../coach/types';
import type { MoveRecord as GameMove } from '../game/types';
import type { SavedGame } from '../history/storage';
import {
  normalizeFenForPractice,
  type PracticePosition,
  type SolvedPracticeMap,
} from '../stats/practiceQueue';
import { cleanCommentary } from '../voice/cleanCommentary';
import {
  buildCoachSuggestionArrowDescriptor,
  buildPlayedMoveArrowDescriptor,
  buildThreatArrowDescriptor,
  formatCoachSuggestsSentence,
  formatPlayedSentence,
} from './arrowDescriptors';

export type WalkthroughStepKind =
  | 'intro'
  | 'player-move'
  | 'opponent-move'
  | 'phase-change'
  | 'turning-point'
  | 'summary';

export interface WalkthroughStep {
  id: string;
  kind: WalkthroughStepKind;
  ply: number;
  title: string;
  moveClass?: MoveClass;
  isMistake?: boolean;
  isTurningPoint?: boolean;
  lessonSteps: LessonStep[];
  record?: ClassifiedMoveRecord;
  /** Full spoken line text when a continuation exceeds 4 plies. */
  readFullLineText?: string;
}

export interface ReviewTimelinePoint {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  /** Centipawns from the reviewed player's perspective (or White for Watch). */
  perspectiveCp: number;
  mate: number | null;
  moveClass: MoveClass | null;
  isMistake: boolean;
  isPlayerMove: boolean;
  isTurningPoint: boolean;
}

export interface WalkthroughBuildOptions {
  savedGame: SavedGame;
  history: GameMove[];
  recordsByPly: Record<number, ClassifiedMoveRecord>;
  style: ExplanationStyle;
  movesAhead: number;
  lessonLength: LessonLength;
  commentOn: ReviewCommentOn;
  explainOpponent: ReviewOpponentComments;
  extendedLinesByPly?: Record<number, string[]>;
}

export interface ReviewSummaryMetrics {
  accuracy: number | null;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  worstPhase: GamePhase | null;
  topPattern: TacticalPattern | null;
  turningPointPly: number | null;
  turningPointSwingWinPct: number;
}

const OPENING_AIMS: { match: string; aim: string }[] = [
  {
    match: 'ruy lopez',
    aim: 'aims for lasting central pressure and smooth development against e5',
  },
  {
    match: 'italian',
    aim: 'aims for fast piece development, early castling, and pressure toward f7',
  },
  {
    match: 'scotch',
    aim: 'opens the center right away to gain active piece play',
  },
  {
    match: 'sicilian',
    aim: 'fights for the center asymmetrically and creates sharp counterplay on the queenside',
  },
  {
    match: 'french',
    aim: 'builds a solid pawn chain and counterattacks the white center',
  },
  {
    match: 'caro-kann',
    aim: 'aims for a rock-solid structure and healthy endgame pawns',
  },
  {
    match: 'scandinavian',
    aim: 'challenges the e4 pawn immediately to open lines for the pieces',
  },
  {
    match: "queen's gambit",
    aim: 'fights for central space with c4 and active minor pieces',
  },
  {
    match: 'slav',
    aim: 'defends d5 firmly while keeping the light-squared bishop free',
  },
  {
    match: 'london',
    aim: 'builds a sturdy pyramid around d4 with reliable piece development',
  },
  {
    match: "king's indian",
    aim: 'lets White build a broad center first before striking back with a kingside attack',
  },
  {
    match: 'english',
    aim: 'controls the d5 square from the flank and stays flexible',
  },
  {
    match: 'petrov',
    aim: 'counterattacks the e4 pawn immediately for a balanced game',
  },
  {
    match: 'four knights',
    aim: 'develops both sides quickly toward a balanced central battle',
  },
  {
    match: 'vienna',
    aim: 'prepares a sharp kingside pawn break while keeping the center firm',
  },
  {
    match: "king's gambit",
    aim: 'sacrifices a wing pawn to open the f-file for an early attack',
  },
  {
    match: 'wayward queen',
    aim: 'tries for a quick attack on e5 and f7, though the queen can become a target',
  },
  {
    match: 'barnes',
    aim: 'weakens the kingside diagonal early and demands careful defense',
  },
];

function getOpeningAim(openingName: string): string {
  const lower = openingName.toLowerCase();
  for (const entry of OPENING_AIMS) {
    if (lower.includes(entry.match)) return entry.aim;
  }
  return 'fights for central control and early piece development';
}

export function isReviewMistakeClass(record: ClassifiedMoveRecord): boolean {
  return (
    record.class === 'inaccuracy' ||
    record.class === 'mistake' ||
    record.class === 'blunder' ||
    record.flags.missedOpportunity
  );
}

/**
 * Replays a SavedGame's PGN cleanly into our standard GameMove[] array.
 */
export function parseSavedGameMoves(savedGame: SavedGame): {
  initialFen: string;
  history: GameMove[];
  fensByPly: string[];
} {
  const initialFen =
    savedGame.startFen ||
    savedGame.watchMeta?.initialFen ||
    savedGame.importMeta?.initialFen ||
    DEFAULT_POSITION;
  const chess = new Chess();
  let loaded = false;

  if (savedGame.pgn.trim()) {
    try {
      chess.loadPgn(savedGame.pgn);
      loaded = true;
    } catch {
      loaded = false;
    }
  }

  if (!loaded) {
    try {
      chess.load(savedGame.finalFen || initialFen);
    } catch {
      chess.reset();
    }
  }

  const verbose = chess.history({ verbose: true });
  const startParts = initialFen.trim().split(/\s+/);
  const startTurn: Color = startParts[1] === 'b' ? 'b' : 'w';
  const startMoveNum = Number.parseInt(startParts[5] ?? '1', 10) || 1;

  const history: GameMove[] = verbose.map((mv, idx) => {
    const offset = startTurn === 'b' ? idx + 1 : idx;
    return {
      ply: idx + 1,
      moveNumber: startMoveNum + Math.floor(offset / 2),
      color: mv.color,
      from: mv.from,
      to: mv.to,
      san: mv.san,
      fenBefore: mv.before,
      fenAfter: mv.after,
      piece: mv.piece,
      captured: mv.captured,
      promotion: mv.promotion,
    };
  });

  const resolvedInitialFen = history[0]?.fenBefore ?? initialFen;
  const fensByPly = [resolvedInitialFen, ...history.map((m) => m.fenAfter)];

  return {
    initialFen: resolvedInitialFen,
    history,
    fensByPly,
  };
}

function getPerspectiveCpForRecord(
  record: ClassifiedMoveRecord,
  perspectiveColor: Color,
): { cp: number; mate: number | null } {
  const sameSide = record.color === perspectiveColor;
  return {
    cp: sameSide ? record.evalAfterCp : -record.evalAfterCp,
    mate:
      record.mateAfter !== null
        ? sameSide
          ? record.mateAfter
          : -record.mateAfter
        : null,
  };
}

/**
 * Finds the single ply with the biggest win% swing across the game.
 */
export function findTurningPointPly(
  history: GameMove[],
  recordsByPly: Record<number, ClassifiedMoveRecord>,
): { ply: number | null; swingWinPct: number } {
  let bestPly: number | null = null;
  let bestSwing = 0;

  for (const mv of history) {
    const rec = recordsByPly[mv.ply];
    if (!rec) continue;
    const swing = Math.abs(rec.winPctBefore - rec.winPctAfter);
    if (swing > bestSwing) {
      bestSwing = swing;
      bestPly = mv.ply;
    }
  }

  // Only treat as a notable turning point if swing >= 8 win%
  if (bestSwing < 8) {
    return { ply: null, swingWinPct: bestSwing };
  }
  return { ply: bestPly, swingWinPct: Math.round(bestSwing) };
}

/**
 * Ordered list of mistake plies for Next/Previous Mistake navigation and "Mistake X of Y".
 */
export function buildReviewMistakePlies(
  history: GameMove[],
  recordsByPly: Record<number, ClassifiedMoveRecord>,
  playerColor: Color,
  isWatch: boolean,
): number[] {
  const plies: number[] = [];
  for (const mv of history) {
    if (!isWatch && mv.color !== playerColor) continue;
    const rec = recordsByPly[mv.ply];
    if (rec && isReviewMistakeClass(rec)) {
      plies.push(mv.ply);
    }
  }
  return plies;
}

/**
 * Builds timeline points for Timeline.tsx and the Eval Graph.
 */
export function buildReviewTimelinePoints(
  history: GameMove[],
  recordsByPly: Record<number, ClassifiedMoveRecord>,
  playerColor: Color,
  isWatch: boolean,
): ReviewTimelinePoint[] {
  const perspectiveColor: Color = isWatch ? 'w' : playerColor;
  const { ply: turningPointPly } = findTurningPointPly(history, recordsByPly);
  let lastCp = 0;
  let lastMate: number | null = null;

  return history.map((mv) => {
    const rec = recordsByPly[mv.ply];
    if (rec) {
      const evalPos = getPerspectiveCpForRecord(rec, perspectiveColor);
      lastCp = evalPos.cp;
      lastMate = evalPos.mate;
    }
    const isPlayerMove = isWatch ? true : mv.color === playerColor;
    return {
      ply: mv.ply,
      moveNumber: mv.moveNumber,
      color: mv.color,
      san: mv.san,
      perspectiveCp: lastCp,
      mate: lastMate,
      moveClass: rec && isPlayerMove ? rec.class : null,
      isMistake: Boolean(rec && isPlayerMove && isReviewMistakeClass(rec)),
      isPlayerMove,
      isTurningPoint: mv.ply === turningPointPly,
    };
  });
}

function buildCoachWarningFromRecord(
  record: ClassifiedMoveRecord,
): CoachWarning {
  const bestMoveFrom =
    record.bestMoveUci.length >= 4
      ? (record.bestMoveUci.slice(0, 2) as Square)
      : null;
  const bestMoveTo =
    record.bestMoveUci.length >= 4
      ? (record.bestMoveUci.slice(2, 4) as Square)
      : null;

  let opponentReplySan: string | null = null;
  let opponentReplyTargetPiece: keyof typeof PIECE_NAMES | null = null;
  let opponentReplyTargetSquare: Square | null = null;

  if (record.opponentReplyUci && record.opponentReplyUci.length >= 4) {
    try {
      const chessAfter = new Chess(record.fenAfter);
      const from = record.opponentReplyUci.slice(0, 2) as Square;
      const to = record.opponentReplyUci.slice(2, 4) as Square;
      const promo =
        record.opponentReplyUci.length >= 5
          ? (record.opponentReplyUci[4] as 'q' | 'r' | 'b' | 'n')
          : undefined;
      const moved = chessAfter.move({ from, to, promotion: promo });
      opponentReplySan = moved.san;
      if (moved.captured) {
        opponentReplyTargetPiece = moved.captured;
        opponentReplyTargetSquare = moved.to;
      }
    } catch {
      opponentReplySan = record.opponentReplyUci;
    }
  }

  const pattern = detectPrimaryPattern(record);

  return {
    ply: record.ply,
    moveRecord: record,
    hintLevel: 0,
    bestMoveFrom,
    bestMoveTo,
    opponentReplySan,
    opponentReplyTargetPiece,
    opponentReplyTargetSquare,
    pattern,
  };
}

function describeGoodMoveSentence(
  mv: GameMove,
  rec: ClassifiedMoveRecord,
  isWatch: boolean,
  actorLabel: string,
  playerColor: Color,
  previous: GameMove | undefined,
): string {
  let detail: string;
  const ahead = rec.winPctAfter >= 50;
  if (rec.class === 'brilliant' && rec.sacrificed) {
    detail = `It gave up a ${PIECE_NAMES[rec.sacrificed]} on purpose, and it worked.`;
  } else if (mv.san.includes('#')) {
    detail = 'It delivered checkmate.';
  } else if (rec.class === 'great') {
    detail = isWatch
      ? 'It was the only strong move here.'
      : `It was the only strong move here, and it ${onlyMoveOutcome(rec.winPctAfter)}.`;
  } else if (mv.san === 'O-O' || mv.san === 'O-O-O') {
    detail = rooksAreConnected(mv.fenAfter, mv.color)
      ? 'It tucked the king away safely and connected the rooks.'
      : 'It tucked the king away safely.';
  } else if (mv.captured) {
    const piece = PIECE_NAMES[mv.captured];
    detail = {
      won: `It won a ${piece}.`,
      'took-back': `It took back on ${mv.to}.`,
      traded: `It took the ${piece} as part of a trade.`,
      took: `It took the ${piece} on ${mv.to}.`,
    }[captureOutcome(mv, rec.opponentReplyUci, previous)];
  } else if (mv.san.includes('+')) {
    detail = ahead
      ? 'It gave check and kept the opponent on the back foot.'
      : 'It gave check, so the opponent had to answer it.';
  } else if (rec.class === 'best') {
    detail = "It was the engine's top move.";
  } else if (rec.winPctAfter < 25) {
    detail = 'It cost nothing in a difficult position.';
  } else {
    detail = 'It kept the position solid and on track.';
  }
  return formatPlayedSentence({
    san: mv.san,
    moveColor: mv.color,
    playerColor,
    isStudyBothSides: isWatch,
    actorName: actorLabel,
    suffix: detail,
  });
}

function describeOpponentMoveSentence(
  mv: GameMove,
  prevPlayerRecord: ClassifiedMoveRecord | undefined,
  oppRecord: ClassifiedMoveRecord | undefined,
  previous: GameMove | undefined,
): { isKey: boolean; isPunishment: boolean; text: string; color: LessonColor } {
  const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
  const outcome = mv.captured
    ? captureOutcome(mv, oppRecord?.opponentReplyUci, previous)
    : null;
  // The engine's own reply, or a capture that won something without a slip.
  const punishedMistake =
    prevPlayerRecord !== undefined &&
    isReviewMistakeClass(prevPlayerRecord) &&
    (prevPlayerRecord.opponentReplyUci === uci ||
      (outcome === 'won' && oppRecord !== undefined && isGoodOrBetter(oppRecord.class)));

  if (mv.san.includes('#')) {
    return {
      isKey: true,
      isPunishment: true,
      text: `In the game, your opponent played ${mv.san} for checkmate.`,
      color: 'red',
    };
  }

  if (punishedMistake) {
    if (mv.captured) {
      return {
        isKey: true,
        isPunishment: true,
        text: `In the game, your opponent played ${mv.san}, punishing the previous mistake by capturing your ${PIECE_NAMES[mv.captured]} on ${mv.to}.`,
        color: 'red',
      };
    }
    return {
      isKey: true,
      isPunishment: true,
      text: `In the game, your opponent played ${mv.san}, punishing the previous mistake right away.`,
      color: 'red',
    };
  }

  if (mv.captured && PIECE_VALUES[mv.captured] >= 3) {
    return {
      isKey: true,
      isPunishment: false,
      text: `In the game, your opponent played ${mv.san}, capturing your ${PIECE_NAMES[mv.captured]} on ${mv.to}.`,
      color: 'red',
    };
  }

  if (mv.san.includes('+')) {
    return {
      isKey: true,
      isPunishment: false,
      text: `In the game, your opponent played ${mv.san} with check, forcing an immediate response.`,
      color: 'orange',
    };
  }

  if (oppRecord && oppRecord.winPctLoss >= 12) {
    return {
      isKey: true,
      isPunishment: false,
      text:
        oppRecord.winPctAfter > 65
          ? `In the game, your opponent played ${mv.san}, a slip, though they were still ahead.`
          : `In the game, your opponent played ${mv.san}, slipping and giving you a fresh chance.`,
      color: 'green',
    };
  }

  if (mv.san === 'O-O' || mv.san === 'O-O-O') {
    return {
      isKey: false,
      isPunishment: false,
      text: `In the game, your opponent played ${mv.san} to get their king safe.`,
      color: 'blue',
    };
  }

  if (mv.captured) {
    return {
      isKey: false,
      isPunishment: false,
      text: `In the game, your opponent played ${mv.san}, ${
        outcome === 'won'
          ? `winning your pawn on ${mv.to}`
          : outcome === 'took-back'
            ? `taking back on ${mv.to}`
            : outcome === 'traded'
              ? `trading on ${mv.to}`
              : `taking your pawn on ${mv.to}`
      }.`,
      color: 'blue',
    };
  }

  if (mv.piece === 'n' || mv.piece === 'b') {
    const verb = isDeveloping(mv) ? 'developing' : 'moving';
    return {
      isKey: false,
      isPunishment: false,
      text: `In the game, your opponent played ${mv.san}, ${verb} their ${PIECE_NAMES[mv.piece]} to ${mv.to}.`,
      color: 'blue',
    };
  }

  return {
    isKey: false,
    isPunishment: false,
    text: `In the game, your opponent played ${mv.san}, aiming to improve piece activity around ${mv.to}.`,
    color: 'blue',
  };
}

function summarizePhaseState(
  fen: string,
  phase: GamePhase,
  perspectiveColor: Color,
): string {
  const chess = new Chess(fen);
  let myMat = 0;
  let oppMat = 0;
  let myUndeveloped = 0;

  const board = chess.board();
  const homeRank = perspectiveColor === 'w' ? 7 : 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;
      const val = PIECE_VALUES[piece.type] ?? 0;
      if (piece.color === perspectiveColor) {
        myMat += val;
        if (r === homeRank && (piece.type === 'n' || piece.type === 'b')) {
          myUndeveloped += 1;
        }
      } else {
        oppMat += val;
      }
    }
  }

  const diff = myMat - oppMat;
  const matText =
    diff >= 2
      ? `You are up ${diff} points of material`
      : diff <= -2
        ? `You are down ${Math.abs(diff)} points of material`
        : 'Material is roughly equal';

  const myKingSq = chess.findPiece({ type: 'k', color: perspectiveColor })[0];
  const kingFile = myKingSq ? myKingSq[0] : 'e';
  const kingSafe = kingFile === 'g' || kingFile === 'h' || kingFile === 'b' || kingFile === 'c';
  const kingText =
    phase === 'endgame'
      ? 'bring your king toward the center to help your pawns'
      : kingSafe
        ? 'your king is tucked safely aside'
        : 'your king is still in the center';

  const activityText =
    phase === 'endgame'
      ? 'every tempo and passed pawn counts now'
      : myUndeveloped > 0
        ? 'finish bringing your remaining minor pieces into play'
        : 'your pieces are ready for active play';

  const phaseTitle = phase === 'middlegame' ? 'middlegame' : 'endgame';
  return `Entering the ${phaseTitle}: ${matText}, ${kingText}, and ${activityText}.`;
}

function getPracticeTipForPattern(
  pattern: TacticalPattern | null,
  worstPhase: GamePhase | null,
): string {
  switch (pattern) {
    case 'loose-piece':
      return 'Before each move, scan every piece to make sure none is left undefended.';
    case 'mate':
      return 'Check your opponent’s checks and back-rank threats before attacking.';
    case 'fork':
      return 'Watch for knight and queen forks on your king and undefended pieces.';
    case 'pin':
      return 'Notice pieces lined up with your king or queen before moving their shield.';
    case 'back-rank':
      return 'Make a small escape square for your castled king when rooks stay on the board.';
    case 'skewer':
      return 'Keep valuable pieces off the same open line as your king.';
    case 'overloaded-piece':
      return 'Avoid asking one defender to guard two targets at once.';
    default:
      if (worstPhase === 'opening') {
        return 'Focus on developing minor pieces and castling before starting side attacks.';
      }
      if (worstPhase === 'endgame') {
        return 'Practice activating your king and counting pawn races carefully in endgames.';
      }
      return 'Pause one extra second before moving to check your opponent’s sharpest reply.';
  }
}

export function computeReviewSummaryMetrics(
  history: GameMove[],
  recordsByPly: Record<number, ClassifiedMoveRecord>,
  playerColor: Color,
  isWatch: boolean,
): ReviewSummaryMetrics {
  const relevant = Object.values(recordsByPly)
    .filter((r) => (isWatch ? true : r.color === playerColor))
    .sort((a, b) => a.ply - b.ply);

  const accuracy = computeAverageAccuracy(relevant);
  let blunders = 0;
  let mistakes = 0;
  let inaccuracies = 0;
  const phaseLoss: Record<GamePhase, number> = {
    opening: 0,
    middlegame: 0,
    endgame: 0,
  };
  const patternCounts = new Map<TacticalPattern, number>();

  for (const rec of relevant) {
    if (rec.class === 'blunder') blunders += 1;
    else if (rec.class === 'mistake') mistakes += 1;
    else if (rec.class === 'inaccuracy') inaccuracies += 1;

    const phase = detectGamePhase(rec.fenBefore);
    phaseLoss[phase] += Math.max(0, rec.winPctLoss);

    if (isReviewMistakeClass(rec)) {
      const p = detectPrimaryPattern(rec);
      if (p) {
        patternCounts.set(p, (patternCounts.get(p) ?? 0) + 1);
      }
    }
  }

  let worstPhase: GamePhase | null = null;
  let maxPhaseLoss = 0;
  (['opening', 'middlegame', 'endgame'] as GamePhase[]).forEach((ph) => {
    if (phaseLoss[ph] > maxPhaseLoss) {
      maxPhaseLoss = phaseLoss[ph];
      worstPhase = ph;
    }
  });

  let topPattern: TacticalPattern | null = null;
  let maxPatternCount = 0;
  for (const [pat, count] of patternCounts.entries()) {
    if (count > maxPatternCount) {
      maxPatternCount = count;
      topPattern = pat;
    }
  }

  const { ply: turningPointPly, swingWinPct: turningPointSwingWinPct } =
    findTurningPointPly(history, recordsByPly);

  return {
    accuracy,
    blunders,
    mistakes,
    inaccuracies,
    worstPhase,
    topPattern,
    turningPointPly,
    turningPointSwingWinPct,
  };
}

/**
 * Builds the complete ordered Coach Walkthrough step list for any saved/finished game.
 */
export function buildWalkthroughSteps(
  options: WalkthroughBuildOptions,
): WalkthroughStep[] {
  const {
    savedGame,
    history,
    recordsByPly,
    style,
    movesAhead,
    lessonLength,
    commentOn,
    explainOpponent,
    extendedLinesByPly = {},
  } = options;

  const isStudyBoth =
    savedGame.mode === 'watch' ||
    (savedGame.mode === 'imported' &&
      savedGame.importMeta?.sideChoice === 'neither');
  const isWatch = isStudyBoth;
  const playerColor: Color = isStudyBoth ? 'w' : savedGame.playerColor;
  const botRatings =
    savedGame.mode === 'watch' && savedGame.watchMeta
      ? [savedGame.watchMeta.whiteRating, savedGame.watchMeta.blackRating]
      : [];
  const sanitize = (raw: string) =>
    cleanCommentary(raw, {
      botRatings,
    });

  const whiteName =
    savedGame.watchMeta?.whiteName ||
    savedGame.importMeta?.whiteName ||
    'White';
  const blackName =
    savedGame.watchMeta?.blackName ||
    savedGame.importMeta?.blackName ||
    'Black';

  const steps: WalkthroughStep[] = [];
  const metrics = computeReviewSummaryMetrics(
    history,
    recordsByPly,
    playerColor,
    isWatch,
  );

  // 1. INTRO (once)
  const openingName = savedGame.opening || 'this opening';
  const openingAim = getOpeningAim(openingName);
  const openingEndPly = Math.min(history.length, 10);
  let openingEvalNote = 'Both sides came out of the opening with balanced chances.';
  for (let p = openingEndPly; p >= 1; p -= 1) {
    const rec = recordsByPly[p];
    if (rec) {
      const ev = getPerspectiveCpForRecord(rec, playerColor);
      if (ev.cp >= 120) {
        openingEvalNote = isWatch
          ? `${whiteName} came out of the opening with the advantage (${formatEvalNumber(ev.cp, ev.mate)}).`
          : `You came out of the opening ahead (${formatEvalNumber(ev.cp, ev.mate)}).`;
      } else if (ev.cp <= -120) {
        openingEvalNote = isWatch
          ? `${blackName} came out of the opening with the advantage (${formatEvalNumber(ev.cp, ev.mate)}).`
          : `Your opponent had the edge after the opening (${formatEvalNumber(ev.cp, ev.mate)}).`;
      } else {
        openingEvalNote = 'Both sides came out of the opening roughly level.';
      }
      break;
    }
  }

  const introAnchor: Square = (history[0]?.to as Square | undefined) ?? 'e4';
  const introText = sanitize(
    `This game featured the ${openingName}, which ${openingAim}. ${openingEvalNote}`,
  );
  steps.push({
    id: 'walkthrough-intro',
    kind: 'intro',
    ply: Math.min(history.length, history.length >= 2 ? 2 : history.length),
    title: `Opening: ${openingName}`,
    lessonSteps: [
      {
        id: 'walkthrough-intro-0',
        text: introText,
        arrows: [],
        highlights: [{ square: introAnchor, color: 'blue' }],
        bubbleSquare: introAnchor,
        bubbleColor: 'blue',
      },
    ],
  });

  // Track phase transitions (opening -> middlegame -> endgame)
  let currentPhase: GamePhase = 'opening';
  let announcedMiddlegame = false;
  let announcedEndgame = false;

  for (let i = 0; i < history.length; i += 1) {
    const mv = history[i];
    const rec = recordsByPly[mv.ply];
    const isMyMove = isWatch ? true : mv.color === playerColor;
    const isTurningPoint = mv.ply === metrics.turningPointPly;
    const actorLabel = mv.color === 'w' ? whiteName : blackName;

    // 4. Phase change check
    const nextPhase = detectGamePhase(mv.fenAfter);
    if (nextPhase !== currentPhase) {
      if (nextPhase === 'middlegame' && !announcedMiddlegame && mv.ply >= 8) {
        announcedMiddlegame = true;
        const phaseText = sanitize(
          summarizePhaseState(mv.fenAfter, 'middlegame', playerColor),
        );
        steps.push({
          id: `walkthrough-phase-mid-${mv.ply}`,
          kind: 'phase-change',
          ply: mv.ply,
          title: 'Entering the middlegame',
          lessonSteps: [
            {
              id: `walkthrough-phase-mid-${mv.ply}-0`,
              text: phaseText,
              arrows: [],
              highlights: [{ square: mv.to as Square, color: 'blue' }],
              bubbleSquare: mv.to as Square,
              bubbleColor: 'blue',
            },
          ],
        });
      } else if (nextPhase === 'endgame' && !announcedEndgame) {
        announcedEndgame = true;
        const phaseText = sanitize(
          summarizePhaseState(mv.fenAfter, 'endgame', playerColor),
        );
        steps.push({
          id: `walkthrough-phase-end-${mv.ply}`,
          kind: 'phase-change',
          ply: mv.ply,
          title: 'Entering the endgame',
          lessonSteps: [
            {
              id: `walkthrough-phase-end-${mv.ply}-0`,
              text: phaseText,
              arrows: [],
              highlights: [{ square: mv.to as Square, color: 'blue' }],
              bubbleSquare: mv.to as Square,
              bubbleColor: 'blue',
            },
          ],
        });
      }
      currentPhase = nextPhase;
    }

    if (isMyMove) {
      const playedArrow = buildPlayedMoveArrowDescriptor({
        from: mv.from as Square,
        to: mv.to as Square,
        san: mv.san,
        moveColor: mv.color,
        playerColor,
        isStudyBothSides: isWatch,
        owner: 'walkthrough',
      });

      if (!rec) {
        if (commentOn === 'every-move') {
          const text = sanitize(
            formatPlayedSentence({
              san: mv.san,
              moveColor: mv.color,
              playerColor,
              isStudyBothSides: isWatch,
              actorName: actorLabel,
              suffix: `That happened on move ${mv.moveNumber}.`,
            }),
          );
          steps.push({
            id: `walkthrough-move-${mv.ply}`,
            kind: 'player-move',
            ply: mv.ply,
            title: `${mv.moveNumber}.${mv.color === 'b' ? '..' : ''} ${mv.san}`,
            lessonSteps: [
              {
                id: `walkthrough-move-${mv.ply}-0`,
                text,
                arrows: [playedArrow],
                highlights: [{ square: mv.to as Square, color: 'blue' }],
                bubbleSquare: mv.to as Square,
                bubbleColor: 'blue',
              },
            ],
          });
        }
        continue;
      }

      const isMistake = isReviewMistakeClass(rec);
      const isKeyGood =
        !isMistake &&
        (isTurningPoint ||
          isStandout(rec.class) ||
          mv.san.includes('#') ||
          Boolean(mv.captured && PIECE_VALUES[mv.captured] >= 5) ||
          Math.abs(rec.winPctBefore - rec.winPctAfter) >= 12);

      const shouldInclude =
        commentOn === 'every-move'
          ? true
          : commentOn === 'mistakes-and-key'
            ? isMistake || isKeyGood
            : isMistake || isTurningPoint;

      if (!shouldInclude) continue;

      if (isMistake) {
        const warning = buildCoachWarningFromRecord(rec);
        const extendedPv = extendedLinesByPly[mv.ply];
        const rawLesson = buildWarningLesson(warning, style, null, {
          movesAhead,
          lessonLength,
          extendedLineUci: extendedPv,
        });

        const bestPromo =
          rec.bestMoveUci.length >= 5
            ? (rec.bestMoveUci[4] as 'q' | 'r' | 'b' | 'n')
            : undefined;
        const bestSuggestionArrow =
          warning.bestMoveFrom && warning.bestMoveTo
            ? buildCoachSuggestionArrowDescriptor({
                fen: rec.fenBefore,
                from: warning.bestMoveFrom,
                to: warning.bestMoveTo,
                san: rec.bestMoveSan,
                promotion: bestPromo,
                owner: 'walkthrough',
              })
            : null;
        const threatArrow =
          rec.opponentReplyUci &&
          rec.opponentReplyUci.length >= 4 &&
          warning.opponentReplySan
            ? buildThreatArrowDescriptor({
                from: rec.opponentReplyUci.slice(0, 2) as Square,
                to: rec.opponentReplyUci.slice(2, 4) as Square,
                san: warning.opponentReplySan,
                kind: 'threat',
                owner: 'walkthrough',
              })
            : null;

        const playedSubject = isWatch ? actorLabel : 'you';

        const cleanSteps: LessonStep[] = rawLesson.map((ls, idx) => {
          let txt = ls.text;
          let styledArrows = ls.arrows;

          if (ls.id.endsWith('-played') || ls.id.endsWith('-short-wrong')) {
            // Rewrite "You played X..." -> "In the game, you played X..."
            txt = txt.replace(
              /^You played\b/,
              `In the game, ${playedSubject} played`,
            );
            styledArrows = threatArrow && ls.id.endsWith('-short-wrong')
              ? [playedArrow, threatArrow]
              : [playedArrow];
          } else if (ls.id.endsWith('-refutation')) {
            styledArrows = threatArrow ? [playedArrow, threatArrow] : [playedArrow];
          } else if (ls.id.endsWith('-best') || ls.id.endsWith('-short-best')) {
            // Rewrite "A better move was X. ..." -> "The coach suggests X instead. ..."
            const afterBestLead = txt
              .replace(/^A better move was\s+\S+\.\s*/i, '')
              .trim();
            txt = formatCoachSuggestsSentence({
              bestSan: rec.bestMoveSan,
              reason: afterBestLead,
              isInstead: true,
            });
            styledArrows = bestSuggestionArrow
              ? [playedArrow, bestSuggestionArrow]
              : [playedArrow];
          } else if (ls.id.endsWith('-alts')) {
            txt = txt.replace(
              /^Other strong options in that position were\b/i,
              'The coach also considered',
            );
            styledArrows = bestSuggestionArrow ? [bestSuggestionArrow] : [];
          } else if (ls.id.includes('-pv-')) {
            txt = txt
              .replace(/^After that, the game could continue\b/i, "In the coach's line, it continues")
              .replace(/^After\s+/i, "In the coach's line, after ")
              .replace(/^Then\s+/i, "In the coach's line, then ");
            // Style PV arrows as dashed blue coach arrows with ghost piece
            const prevStepFen =
              idx > 0 ? rawLesson[idx - 1]?.previewFen ?? rec.fenBefore : rec.fenBefore;
            styledArrows = ls.arrows.map((a) =>
              buildCoachSuggestionArrowDescriptor({
                fen: prevStepFen,
                from: a.from,
                to: a.to,
                san: a.to,
                owner: 'walkthrough',
                label: "Coach's line",
              }),
            );
          } else if (ls.id.endsWith('-why') || ls.id.endsWith('-takeaway')) {
            styledArrows = [playedArrow];
          }

          if (isTurningPoint && idx === 0) {
            txt = `This was the turning point. ${txt}`;
          }
          return {
            ...ls,
            arrows: styledArrows,
            text: sanitize(txt),
          };
        });

        const pvForRead =
          extendedPv && extendedPv.length > 0
            ? extendedPv
            : (rec.topLines[0]?.pv ?? []);
        const spokenSummary =
          pvForRead.length > 0
            ? summarizeSpokenLine({
                baseFen: rec.fenBefore,
                lineUci: pvForRead,
                perspectiveColor: rec.color,
                targetPlies: movesAhead,
                finalEvalCp: rec.evalBeforeCp,
                finalMate: rec.mateBefore,
              })
            : null;

        steps.push({
          id: `walkthrough-mistake-${mv.ply}`,
          kind: isTurningPoint ? 'turning-point' : 'player-move',
          ply: mv.ply,
          title: `${mv.moveNumber}.${mv.color === 'b' ? '..' : ''} ${mv.san}${isTurningPoint ? ' · Turning point' : ''}`,
          moveClass: rec.class,
          isMistake: true,
          isTurningPoint,
          lessonSteps: cleanSteps,
          record: rec,
          readFullLineText: spokenSummary?.fullReadText
            ? sanitize(spokenSummary.fullReadText)
            : undefined,
        });
      } else {
        const rawGood = describeGoodMoveSentence(
          mv,
          rec,
          isWatch,
          actorLabel,
          playerColor,
          history[i - 1],
        );
        const fullText = sanitize(
          isTurningPoint ? `This was the turning point. ${rawGood}` : rawGood,
        );
        const color: LessonColor = rec.class === 'good' ? 'green' : 'blue';
        steps.push({
          id: `walkthrough-good-${mv.ply}`,
          kind: isTurningPoint ? 'turning-point' : 'player-move',
          ply: mv.ply,
          title: `${mv.moveNumber}.${mv.color === 'b' ? '..' : ''} ${mv.san}${isTurningPoint ? ' · Turning point' : ''}`,
          moveClass: rec.class,
          isMistake: false,
          isTurningPoint,
          lessonSteps: [
            {
              id: `walkthrough-good-${mv.ply}-0`,
              text: fullText,
              arrows: [playedArrow],
              highlights: [{ square: mv.to as Square, color }],
              bubbleSquare: mv.to as Square,
              bubbleColor: color,
            },
          ],
          record: rec,
        });
      }
    } else if (explainOpponent !== 'off') {
      // Opponent's move (Play / Imported with chosen side)
      const prevPlayerRecord = i > 0 ? recordsByPly[history[i - 1].ply] : undefined;
      const oppInfo = describeOpponentMoveSentence(mv, prevPlayerRecord, rec, history[i - 1]);
      const shouldIncludeOpp =
        explainOpponent === 'every-move' || oppInfo.isKey || isTurningPoint;

      if (!shouldIncludeOpp) continue;

      const text = sanitize(
        isTurningPoint
          ? `This was the turning point. ${oppInfo.text}`
          : oppInfo.text,
      );
      const oppArrow = oppInfo.isPunishment
        ? buildThreatArrowDescriptor({
            from: mv.from as Square,
            to: mv.to as Square,
            san: mv.san,
            kind: 'punishment',
            owner: 'walkthrough',
          })
        : buildPlayedMoveArrowDescriptor({
            from: mv.from as Square,
            to: mv.to as Square,
            san: mv.san,
            moveColor: mv.color,
            playerColor,
            isStudyBothSides: false,
            owner: 'walkthrough',
          });
      steps.push({
        id: `walkthrough-opp-${mv.ply}`,
        kind: isTurningPoint ? 'turning-point' : 'opponent-move',
        ply: mv.ply,
        title: `Opponent: ${mv.moveNumber}.${mv.color === 'b' ? '..' : ''} ${mv.san}`,
        isTurningPoint,
        lessonSteps: [
          {
            id: `walkthrough-opp-${mv.ply}-0`,
            text,
            arrows: [oppArrow],
            highlights: [{ square: mv.to as Square, color: oppInfo.color }],
            bubbleSquare: mv.to as Square,
            bubbleColor: oppInfo.color,
          },
        ],
        record: rec,
      });
    }
  }

  // 6. ENDING SUMMARY
  const resultWord = isWatch
    ? savedGame.resultMessage || 'The match ended.'
    : savedGame.result === 'win'
      ? 'You won this game'
      : savedGame.result === 'loss'
        ? savedGame.outcome === 'resigned'
          ? 'You resigned this game'
          : 'You lost this game'
        : 'This game ended in a draw';

  const accPart =
    metrics.accuracy !== null
      ? `with ${Math.round(metrics.accuracy)}% accuracy`
      : '';
  const errorPart =
    metrics.blunders > 0 || metrics.mistakes > 0
      ? `${metrics.blunders} ${metrics.blunders === 1 ? 'blunder' : 'blunders'} and ${metrics.mistakes} ${metrics.mistakes === 1 ? 'mistake' : 'mistakes'}`
      : 'no blunders or major mistakes';
  const phasePart = metrics.worstPhase
    ? `Most advantage was lost in the ${metrics.worstPhase}.`
    : '';
  const patternPart = metrics.topPattern
    ? `The main recurring theme was ${PATTERN_LABELS[metrics.topPattern].toLowerCase()}.`
    : '';
  const practiceTip = getPracticeTipForPattern(
    metrics.topPattern,
    metrics.worstPhase,
  );
  const isFastControl =
    savedGame.mode === 'imported' &&
    (savedGame.importMeta?.timeClass === 'bullet' ||
      savedGame.importMeta?.timeClass === 'blitz');
  const fastNote = isFastControl
    ? 'Fast games often hide time-pressure mistakes.'
    : '';

  const summaryText = sanitize(
    [
      `${resultWord} ${accPart}${accPart ? ' and ' : 'with '}${errorPart}.`.replace(
        /\s+/g,
        ' ',
      ),
      phasePart,
      patternPart,
      fastNote,
      `To practice next: ${practiceTip}`,
    ]
      .filter(Boolean)
      .join(' '),
  );

  const finalSquare: Square =
    (history[history.length - 1]?.to as Square | undefined) ?? 'e4';
  steps.push({
    id: 'walkthrough-summary',
    kind: 'summary',
    ply: history.length,
    title: 'Game Summary',
    lessonSteps: [
      {
        id: 'walkthrough-summary-0',
        text: summaryText,
        arrows: [],
        highlights: [{ square: finalSquare, color: 'blue' }],
        bubbleSquare: finalSquare,
        bubbleColor: 'blue',
      },
    ],
  });

  return steps;
}

/**
 * Builds a practice queue scoped to the mistakes from THIS reviewed game,
 * so the summary button "Practice my mistakes from this game" launches cleanly.
 */
export function buildGamePracticePositions(
  savedGame: SavedGame,
  recordsByPly: Record<number, ClassifiedMoveRecord>,
  solvedMap: SolvedPracticeMap,
): PracticePosition[] {
  const isWatch = savedGame.mode === 'watch';
  const list: PracticePosition[] = [];
  const seen = new Set<string>();

  const records = Object.values(recordsByPly)
    .filter((rec) => {
      if (!isWatch && rec.color !== savedGame.playerColor) return false;
      return isReviewMistakeClass(rec);
    })
    .sort((a, b) => b.winPctLoss - a.winPctLoss);

  for (const rec of records) {
    const fenKey = normalizeFenForPractice(rec.fenBefore);
    if (seen.has(fenKey)) continue;
    seen.add(fenKey);
    const solvedEntry = solvedMap[fenKey];
    list.push({
      id: `${savedGame.id}-ply-${rec.ply}`,
      fenKey,
      fen: rec.fenBefore,
      playerColor: rec.color,
      playedSan: rec.san,
      playedClass: rec.class,
      bestMoveSan: rec.bestMoveSan,
      bestMoveUci: rec.bestMoveUci,
      winPctLoss: rec.winPctLoss,
      opening: savedGame.opening,
      gameDateIso: savedGame.dateIso,
      solved: Boolean(solvedEntry),
      solvedAt: solvedEntry?.solvedAt ?? null,
    });
  }

  return list;
}
