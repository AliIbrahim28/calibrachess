import type { Color } from 'chess.js';
import type { GameStatus } from '../game/types';
import { Icon } from './Icons';

interface GameOverOverlayProps {
  gameStatus: GameStatus;
  playerColor: Color;
  skillLevel: number;
  plyCount: number;
  lastMoveNumber?: number;
  canUndo: boolean;
  onReviewGame: () => void;
  onNewGame: () => void;
  onReviewBoard: () => void;
  onUndo: () => void;
}

export function GameOverOverlay({
  gameStatus,
  playerColor,
  skillLevel,
  plyCount,
  lastMoveNumber,
  canUndo,
  onReviewGame,
  onNewGame,
  onReviewBoard,
  onUndo,
}: GameOverOverlayProps) {
  const fullMoves = Math.max(1, Math.ceil(plyCount / 2));
  const endedOnMove = lastMoveNumber ?? fullMoves;
  const moveWord = fullMoves === 1 ? 'move' : 'moves';

  let tone: 'win' | 'loss' | 'draw';
  let title: string;
  let subtitle: string;

  if (gameStatus.winner === playerColor) {
    tone = 'win';
    title = 'Checkmate — You Win!';
    subtitle = `You defeated Stockfish (Lvl ${skillLevel}) in ${fullMoves} ${moveWord}.`;
  } else if (gameStatus.winner !== null) {
    tone = 'loss';
    if (gameStatus.outcome === 'resigned') {
      title = 'You Resigned — Stockfish Wins';
      subtitle = `Game ended by resignation on move ${endedOnMove}.`;
    } else {
      title = 'Checkmate — Stockfish Wins';
      subtitle = `You were checkmated on move ${endedOnMove}.`;
    }
  } else {
    tone = 'draw';
    title = 'Draw';
    switch (gameStatus.outcome) {
      case 'stalemate':
        subtitle = `Stalemate on move ${endedOnMove} — no legal moves available.`;
        break;
      case 'draw_threefold':
        subtitle = `Draw by threefold repetition on move ${endedOnMove}.`;
        break;
      case 'draw_insufficient':
        subtitle = 'Draw by insufficient material to force checkmate.';
        break;
      case 'draw_fifty_move':
        subtitle = 'Draw by the 50-move rule.';
        break;
      default:
        subtitle = `Game ended in a draw on move ${endedOnMove}.`;
        break;
    }
  }

  return (
    <div
      className="gameover-backdrop"
      role="dialog"
      aria-label={title}
      data-gameover-tone={tone}
    >
      <div className={`gameover-card gameover-card--${tone}`}>
        <div className="gameover-card__icon" aria-hidden="true">
          <Icon
            name={
              tone === 'win' ? 'crown' : tone === 'loss' ? 'flag' : 'scale'
            }
            size={20}
          />
        </div>

        <h2 className="gameover-card__title">{title}</h2>
        <p className="gameover-card__subtitle">{subtitle}</p>

        <div className="gameover-card__actions">
          <button
            id="gameover-review-game-btn"
            type="button"
            className="btn btn--accent btn--sm"
            onClick={onReviewGame}
          >
            <Icon name="coach" size={14} />
            <span>Review game</span>
          </button>

          <button
            id="gameover-new-game-btn"
            type="button"
            className="btn btn--sm"
            onClick={onNewGame}
          >
            <Icon name="plus" size={14} />
            <span>New Game</span>
          </button>

          <button
            id="gameover-view-board-btn"
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onReviewBoard}
          >
            <Icon name="eye" size={14} />
            <span>View board</span>
          </button>

          {canUndo && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={onUndo}
            >
              <Icon name="undo" size={14} />
              <span>Undo</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
