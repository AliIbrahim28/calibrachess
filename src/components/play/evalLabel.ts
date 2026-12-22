import type { Color } from 'chess.js';
import type { EngineEvaluation } from '../../engine/types';

/**
 * Short eval text for the LCD window, from White's side: "+0.3", "-0.9",
 * "0.0", "M3", "-M2", or the result once the game is decided by mate.
 */
export function formatLcdEval(
  evaluation: Pick<EngineEvaluation, 'cp' | 'mate'>,
  checkmateWinner: Color | null = null,
): string {
  if (checkmateWinner === 'w') return '1-0';
  if (checkmateWinner === 'b') return '0-1';
  if (evaluation.mate !== null && evaluation.mate !== undefined) {
    if (evaluation.mate > 0) return `M${evaluation.mate}`;
    if (evaluation.mate < 0) return `-M${Math.abs(evaluation.mate)}`;
    return '0.0';
  }
  const pawns = (evaluation.cp ?? 0) / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  const clamped = Math.max(-99.9, Math.min(99.9, pawns));
  return clamped > 0 ? `+${clamped.toFixed(1)}` : clamped.toFixed(1);
}

/** Words for screen readers, since the LCD digits are decoration. */
export function describeLcdEval(label: string): string {
  if (label === '1-0') return 'White won';
  if (label === '0-1') return 'Black won';
  if (label.startsWith('M')) return `White mates in ${label.slice(1)}`;
  if (label.startsWith('-M')) return `Black mates in ${label.slice(2)}`;
  if (label === '0.0') return 'Level position';
  const value = Number(label);
  return value > 0
    ? `White is ahead by ${Math.abs(value)} pawns`
    : `Black is ahead by ${Math.abs(value)} pawns`;
}
