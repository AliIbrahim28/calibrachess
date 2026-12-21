import { Chess } from 'chess.js';
import { isStandout, type MoveRecord as ClassifiedMoveRecord } from '../analysis/types';
import { PIECE_NAMES, PIECE_VALUES } from '../coach/patterns';
import type { MoveRecord as GameMove } from '../game/types';
import { cleanCommentary } from '../voice/cleanCommentary';
import { resolveCommentaryActorName, type SayNamesMode } from './names';

export interface PunishResult {
  kind: 'punished' | 'missed';
  sentence: string;
}

/**
 * Checks whether `currentMove` punished `previousRecord` (a mistake or blunder)
 * or missed the punishment. Uses short bot names at most once each (or color /
 * neutral wording according to `sayNamesMode`) and sanitizes with cleanCommentary.
 */
export function detectPunishment(params: {
  previousMove: GameMove;
  previousRecord: ClassifiedMoveRecord;
  previousBotName: string;
  currentMove: GameMove;
  currentRecord: ClassifiedMoveRecord;
  currentBotName: string;
  sayNamesMode?: SayNamesMode;
  botRatings?: readonly number[];
}): PunishResult | null {
  const {
    previousMove,
    previousRecord,
    previousBotName,
    currentMove,
    currentRecord,
    currentBotName,
    sayNamesMode = 'name',
    botRatings = [],
  } = params;

  if (
    previousRecord.class !== 'mistake' &&
    previousRecord.class !== 'blunder'
  ) {
    return null;
  }

  if (previousMove.color === currentMove.color) {
    return null;
  }

  const blunderer = resolveCommentaryActorName({
    side: previousMove.color,
    customName: previousBotName,
    mode: sayNamesMode,
  });
  const punisher = resolveCommentaryActorName({
    side: currentMove.color,
    customName: currentBotName,
    mode: sayNamesMode,
  });
  const dedupeNames = [blunderer, punisher].filter((n): n is string =>
    Boolean(n),
  );

  const currentUci = `${currentMove.from}${currentMove.to}${currentMove.promotion ?? ''}`;
  const playedEngineBest =
    currentUci === currentRecord.bestMoveUci ||
    isStandout(currentRecord.class) ||
    currentRecord.class === 'best' ||
    currentRecord.class === 'excellent';
  const capturedMaterial = Boolean(currentMove.captured);
  const capturedPieceName = currentMove.captured
    ? PIECE_NAMES[currentMove.captured]
    : null;
  const capturedValue = currentMove.captured
    ? PIECE_VALUES[currentMove.captured]
    : 0;

  let expectedTargetPiece: string | null = null;
  if (
    previousRecord.opponentReplyUci &&
    previousRecord.opponentReplyUci.length >= 4
  ) {
    try {
      const afterPrev = new Chess(previousRecord.fenAfter);
      const targetCell = afterPrev.get(
        previousRecord.opponentReplyUci.slice(2, 4) as GameMove['to'],
      );
      if (targetCell) {
        expectedTargetPiece = PIECE_NAMES[targetCell.type];
      }
    } catch {
      expectedTargetPiece = null;
    }
  }

  const missedBadly =
    currentRecord.class === 'blunder' ||
    currentRecord.class === 'mistake' ||
    currentRecord.class === 'inaccuracy' ||
    currentRecord.winPctLoss >= 10;

  // Case 1: Opponent captured hanging/loose material or won material right away
  if (
    capturedMaterial &&
    capturedPieceName &&
    !missedBadly &&
    (previousRecord.flags.hungPiece || capturedValue >= 3 || playedEngineBest)
  ) {
    let raw: string;
    if (previousRecord.flags.hungPiece) {
      raw =
        blunderer && punisher
          ? `${blunderer} left the ${capturedPieceName} undefended and ${punisher} took it.`
          : `The ${capturedPieceName} was left undefended and taken with ${currentMove.san}.`;
    } else {
      raw = punisher
        ? `${punisher} punished the ${previousRecord.class} right away, winning the ${capturedPieceName} with ${currentMove.san}.`
        : `${currentMove.san} punishes the ${previousRecord.class} and wins the ${capturedPieceName}.`;
    }
    return {
      kind: 'punished',
      sentence: cleanCommentary(raw, { botRatings, dedupeNames }),
    };
  }

  // Case 2: Opponent played the engine's best punishing move
  if (playedEngineBest && !missedBadly) {
    const raw =
      punisher && blunderer
        ? `${punisher} punished ${blunderer}'s ${previousRecord.class} immediately with ${currentMove.san}.`
        : `${currentMove.san} punishes the ${previousRecord.class} right away.`;
    return {
      kind: 'punished',
      sentence: cleanCommentary(raw, { botRatings, dedupeNames }),
    };
  }

  // Case 3: Opponent missed the punishment
  if (missedBadly) {
    const betterSan = currentRecord.bestMoveSan;
    let raw: string;
    if (previousRecord.flags.hungPiece && expectedTargetPiece && betterSan) {
      raw =
        blunderer && punisher
          ? `${blunderer} left the ${expectedTargetPiece} undefended, but ${punisher} missed ${betterSan}.`
          : `The undefended ${expectedTargetPiece} went unpunished; ${betterSan} won it.`;
    } else if (betterSan && betterSan !== currentMove.san) {
      raw = punisher
        ? `${punisher} missed the chance to punish the ${previousRecord.class}; ${betterSan} was stronger.`
        : `Missed punishment after the ${previousRecord.class}; ${betterSan} was stronger.`;
    } else {
      raw =
        punisher && blunderer
          ? `${punisher} let ${blunderer} off the hook after the ${previousRecord.class}.`
          : `The ${previousRecord.class} went unpunished.`;
    }
    return {
      kind: 'missed',
      sentence: cleanCommentary(raw, { botRatings, dedupeNames }),
    };
  }

  return null;
}
