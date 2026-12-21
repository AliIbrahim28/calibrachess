import type { Color } from 'chess.js';
import { isGoodOrBetter, isStandout, type MoveFlags, type MoveMark } from '../../analysis/types';

/** One played move with its (optional) classification, as Review knows it. */
export interface MomentSourceMove {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  record: { class: MoveMark; flags: MoveFlags } | null;
}

export type MomentKind =
  | 'mistake'
  | 'opponent-blunder'
  | 'great'
  | 'turning-point'
  | 'current';

export interface ReviewMoment {
  ply: number;
  moveNumber: number;
  color: Color;
  san: string;
  /** null while the move has no analysis yet. */
  moveClass: MoveMark | null;
  kind: MomentKind;
  /** Short plain reason for the scoresheet row. */
  reason: string;
  isPlayerMove: boolean;
}

export interface BuildMomentsOptions {
  playerColor: Color;
  /** Watch, imported games with neither side mine, custom both-sides. */
  bothSides: boolean;
  turningPointPly: number | null;
}

const isMistake = (mark: MoveMark) => mark !== 'book' && !isGoodOrBetter(mark);

/** Reason shown on a scoresheet row. Display only, from the stored flags. */
export function momentReason(moveClass: MoveMark | null, flags: MoveFlags | null, kind: MomentKind): string {
  if (moveClass && isMistake(moveClass) && flags) {
    if (flags.allowedMate) return 'Allowed a forced mate';
    if (flags.missedMate) return 'Missed a forced mate';
    if (flags.hungPiece) return 'Left a piece hanging';
    if (flags.missedOpportunity) return 'Missed a chance';
  }
  if (kind === 'opponent-blunder') return 'Opponent slipped here';
  if (kind === 'turning-point' && (!moveClass || !isMistake(moveClass))) {
    return 'The game turned here';
  }
  switch (moveClass) {
    case 'blunder':
      return 'Big swing in the evaluation';
    case 'mistake':
      return 'Gave away part of the edge';
    case 'inaccuracy':
      return 'A small slip';
    case 'brilliant':
      return 'A sacrifice that works';
    case 'great':
      return 'The only strong move';
    case 'best':
      return "The engine's top pick";
    case 'excellent':
      return 'As good as the top pick';
    case 'book':
      return 'A known opening move';
    case 'good':
      return 'A solid move';
    default:
      return kind === 'current' ? 'Not analyzed yet' : 'The game turned here';
  }
}

/**
 * Picks the key moments of a game for the Review scoresheet, in move
 * order: my inaccuracies, mistakes and blunders (both sides when the
 * review covers both), the opponent's blunders, great moves and the
 * turning point.
 */
export function buildReviewMoments(moves: MomentSourceMove[], options: BuildMomentsOptions): ReviewMoment[] {
  const moments: ReviewMoment[] = [];
  for (const mv of moves) {
    const isPlayerMove = options.bothSides || mv.color === options.playerColor;
    const moveClass = mv.record?.class ?? null;
    const isTurning = options.turningPointPly !== null && mv.ply === options.turningPointPly;
    let kind: MomentKind | null = null;
    if (moveClass && isMistake(moveClass) && isPlayerMove) kind = 'mistake';
    else if (moveClass === 'blunder' && !isPlayerMove) kind = 'opponent-blunder';
    else if (moveClass && isStandout(moveClass)) kind = 'great';
    else if (isTurning) kind = 'turning-point';
    if (kind === null) continue;
    moments.push({
      ply: mv.ply,
      moveNumber: mv.moveNumber,
      color: mv.color,
      san: mv.san,
      moveClass,
      kind,
      reason: momentReason(moveClass, mv.record?.flags ?? null, kind),
      isPlayerMove,
    });
  }
  return moments;
}

/**
 * The rows the scoresheet shows: the moments, plus the move on the board
 * when it is not one of them, inserted in move order so that it can be
 * expanded in place. Ply 0 (start position) adds no row.
 */
export function momentRows(
  moments: ReviewMoment[],
  currentPly: number,
  moves: MomentSourceMove[],
  options: BuildMomentsOptions,
): ReviewMoment[] {
  if (currentPly <= 0 || moments.some((m) => m.ply === currentPly)) return moments;
  const mv = moves.find((m) => m.ply === currentPly);
  if (!mv) return moments;
  const moveClass = mv.record?.class ?? null;
  const current: ReviewMoment = {
    ply: mv.ply,
    moveNumber: mv.moveNumber,
    color: mv.color,
    san: mv.san,
    moveClass,
    kind: 'current',
    reason: momentReason(moveClass, mv.record?.flags ?? null, 'current'),
    isPlayerMove: options.bothSides || mv.color === options.playerColor,
  };
  const idx = moments.findIndex((m) => m.ply > currentPly);
  if (idx === -1) return [...moments, current];
  return [...moments.slice(0, idx), current, ...moments.slice(idx)];
}

/** "12." for White, "12…" for Black, as on a scoresheet. */
export function momentMoveLabel(moveNumber: number, color: Color): string {
  return color === 'w' ? `${moveNumber}.` : `${moveNumber}…`;
}

/** Counts for the Moments header line, e.g. "2 mistakes · 1 blunder". */
export function momentCounts(moments: ReviewMoment[]): string {
  const counts = { blunder: 0, mistake: 0, inaccuracy: 0 };
  for (const m of moments) {
    if (m.kind === 'mistake' && m.moveClass && m.moveClass in counts) {
      counts[m.moveClass as keyof typeof counts] += 1;
    }
  }
  const parts: string[] = [];
  const word = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (counts.blunder) parts.push(word(counts.blunder, 'blunder', 'blunders'));
  if (counts.mistake) parts.push(word(counts.mistake, 'mistake', 'mistakes'));
  if (counts.inaccuracy) parts.push(word(counts.inaccuracy, 'inaccuracy', 'inaccuracies'));
  return parts.length > 0 ? parts.join(' · ') : 'No mistakes found';
}
