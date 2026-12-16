import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type {
  GhostPieceDescriptor,
  LessonArrow,
  LessonArrowOwner,
} from '../coach/lessons';

export interface PlayedArrowInput {
  from: Square;
  to: Square;
  san: string;
  moveColor: Color;
  playerColor: Color;
  isStudyBothSides: boolean;
  owner?: LessonArrowOwner;
}

export interface CoachSuggestionArrowInput {
  fen: string;
  from: Square;
  to: Square;
  san: string;
  promotion?: PieceSymbol;
  owner?: LessonArrowOwner;
  /** Optional override chip label (defaults to "Coach suggests <san>"). */
  label?: string;
}

export interface ThreatArrowInput {
  from: Square;
  to: Square;
  san: string;
  kind?: 'threat' | 'punishment';
  owner?: LessonArrowOwner;
}

/**
 * Resolves the moving piece from `fen` at `from` so we can draw a translucent
 * ghost piece at `to` (using the promoted piece symbol if a promotion occurs).
 */
export function resolveMovingPieceForGhost(
  fen: string,
  from: Square,
  to: Square,
  promotion?: PieceSymbol,
): GhostPieceDescriptor | undefined {
  try {
    const chess = new Chess(fen);
    const piece = chess.get(from);
    if (!piece) return undefined;
    return {
      type: promotion ?? piece.type,
      color: piece.color,
      square: to,
    };
  } catch {
    return undefined;
  }
}

/**
 * Formats the played-move chip label:
 * - My move: "You played e3"
 * - Opponent move: "Opponent played Nxc6"
 * - Watch / Imported "Neither" study games: "White played e3" / "Black played Nxc6"
 */
export function formatPlayedMoveLabel(params: {
  san: string;
  moveColor: Color;
  playerColor: Color;
  isStudyBothSides: boolean;
}): string {
  const { san, moveColor, playerColor, isStudyBothSides } = params;
  if (isStudyBothSides) {
    return `${moveColor === 'w' ? 'White' : 'Black'} played ${san}`;
  }
  return moveColor === playerColor
    ? `You played ${san}`
    : `Opponent played ${san}`;
}

/**
 * Builds a solid dark-ink arrow descriptor for a real move played in the game.
 */
export function buildPlayedMoveArrowDescriptor(
  input: PlayedArrowInput,
): LessonArrow {
  const label = formatPlayedMoveLabel({
    san: input.san,
    moveColor: input.moveColor,
    playerColor: input.playerColor,
    isStudyBothSides: input.isStudyBothSides,
  });
  return {
    from: input.from,
    to: input.to,
    color: 'blue',
    style: 'played',
    owner: input.owner ?? 'played',
    label,
    ariaLabel: `Played in the game: ${label}`,
  };
}

/**
 * Builds a dashed blue arrow descriptor (plus destination ghost piece) for a
 * coach suggestion (best move, alternative, line preview, or hint).
 */
export function buildCoachSuggestionArrowDescriptor(
  input: CoachSuggestionArrowInput,
): LessonArrow {
  const label = input.label ?? `Coach suggests ${input.san}`;
  const ghostPiece = resolveMovingPieceForGhost(
    input.fen,
    input.from,
    input.to,
    input.promotion,
  );
  return {
    from: input.from,
    to: input.to,
    color: 'blue',
    style: 'coach',
    owner: input.owner ?? 'bestMove',
    label,
    ghostPiece,
    ariaLabel: `Coach suggestion: ${label}`,
  };
}

/**
 * Builds a dashed red arrow descriptor for an opponent threat or punishment reply.
 */
export function buildThreatArrowDescriptor(input: ThreatArrowInput): LessonArrow {
  const prefix = input.kind === 'punishment' ? 'Punishment' : 'Threat';
  const label = `${prefix}: ${input.san}`;
  return {
    from: input.from,
    to: input.to,
    color: 'red',
    style: 'threat',
    owner: input.owner ?? 'walkthrough',
    label,
    ariaLabel: `${prefix}: ${input.san}`,
  };
}

/**
 * Builds explicit, unmistakable Review lesson sentences that always separate
 * what was played in the game from what the coach suggests.
 */
export function formatPlayedSentence(params: {
  san: string;
  moveColor: Color;
  playerColor: Color;
  isStudyBothSides: boolean;
  actorName?: string;
  suffix?: string;
}): string {
  const { san, moveColor, playerColor, isStudyBothSides, actorName, suffix } =
    params;
  let subject: string;
  if (isStudyBothSides) {
    subject = actorName || (moveColor === 'w' ? 'White' : 'Black');
  } else if (moveColor === playerColor) {
    subject = 'you';
  } else {
    subject = 'your opponent';
  }
  const base = `In the game, ${subject} played ${san}.`;
  return suffix && suffix.trim() ? `${base} ${suffix.trim()}` : base;
}

export function formatCoachSuggestsSentence(params: {
  bestSan: string;
  reason?: string;
  isInstead?: boolean;
}): string {
  const { bestSan, reason, isInstead = true } = params;
  const base = isInstead
    ? `The coach suggests ${bestSan} instead.`
    : `The coach suggests ${bestSan}.`;
  return reason && reason.trim() ? `${base} ${reason.trim()}` : base;
}
