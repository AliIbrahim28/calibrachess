import type { Color } from 'chess.js';
import { formatApproxRating } from '../../engine/strength';
import type { GameStatus } from '../../game/types';

export type GameOverTone = 'win' | 'loss' | 'draw';

export interface GameOverText {
  tone: GameOverTone;
  /** Big verdict line, a few words. */
  verdict: string;
  /** One sentence: how it ended, on which move, against which level. */
  summary: string;
}

/** Words for the game-over card. Pure, so it is tested without a board. */
export function describeGameOver(input: {
  gameStatus: Pick<GameStatus, 'winner' | 'outcome'>;
  playerColor: Color;
  botRating: number;
  plyCount: number;
  lastMoveNumber?: number;
  accuracy?: number | null;
}): GameOverText {
  const fullMoves = Math.max(1, Math.ceil(input.plyCount / 2));
  const onMove = input.lastMoveNumber ?? fullMoves;
  const bot = `the Coach bot (${formatApproxRating(input.botRating)})`;
  const accuracy =
    typeof input.accuracy === 'number' && Number.isFinite(input.accuracy)
      ? ` Your accuracy was ${Math.round(input.accuracy)}%.`
      : '';
  const { winner, outcome } = input.gameStatus;

  if (winner === input.playerColor) {
    return {
      tone: 'win',
      verdict: 'You won.',
      summary: `Checkmate on move ${onMove} against ${bot}.${accuracy}`,
    };
  }
  if (winner !== null && winner !== undefined) {
    return {
      tone: 'loss',
      verdict: outcome === 'resigned' ? 'You resigned.' : 'Coach bot won.',
      summary:
        outcome === 'resigned'
          ? `The game ended on move ${onMove} against ${bot}.${accuracy}`
          : `Checkmate on move ${onMove} against ${bot}.${accuracy}`,
    };
  }

  let how: string;
  switch (outcome) {
    case 'stalemate':
      how = `Stalemate on move ${onMove}: the side to move had no legal move.`;
      break;
    case 'draw_threefold':
      how = `The same position came up three times, on move ${onMove}.`;
      break;
    case 'draw_insufficient':
      how = 'Neither side had enough pieces left to checkmate.';
      break;
    case 'draw_fifty_move':
      how = 'Fifty moves passed with no capture and no pawn move.';
      break;
    default:
      how = `The game was drawn on move ${onMove}.`;
  }
  return { tone: 'draw', verdict: 'Draw.', summary: `${how}${accuracy}` };
}
