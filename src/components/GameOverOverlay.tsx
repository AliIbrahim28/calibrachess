import type { Color } from 'chess.js';
import type { GameStatus } from '../game/types';
import { describeGameOver } from './play/gameOverModel';
import { Button } from './ui/Button';

interface GameOverOverlayProps {
  gameStatus: GameStatus;
  playerColor: Color;
  skillLevel: number;
  plyCount: number;
  lastMoveNumber?: number;
  accuracy?: number | null;
  onReviewGame: () => void;
  onNewGame: () => void;
  onRematch: () => void;
  onViewBoard: () => void;
}

/**
 * End-of-game card, drawn over the board (never in the page flow). A big
 * verdict, one sentence on how it ended, then Review game (primary),
 * New game and Rematch.
 */
export function GameOverOverlay({
  gameStatus,
  playerColor,
  skillLevel,
  plyCount,
  lastMoveNumber,
  accuracy = null,
  onReviewGame,
  onNewGame,
  onRematch,
  onViewBoard,
}: GameOverOverlayProps) {
  const text = describeGameOver({
    gameStatus,
    playerColor,
    skillLevel,
    plyCount,
    lastMoveNumber,
    accuracy,
  });

  return (
    <div
      className="gameover-backdrop"
      role="dialog"
      aria-labelledby="gameover-verdict"
      aria-describedby="gameover-summary"
      data-gameover-tone={text.tone}
    >
      <div className={`gameover-card gameover-card--${text.tone}`}>
        <p className="gameover-card__kicker">Game over</p>
        <h2 id="gameover-verdict" className="gameover-card__title">
          {text.verdict}
        </h2>
        <p id="gameover-summary" className="gameover-card__subtitle">
          {text.summary}
        </p>
        <div className="gameover-card__actions">
          <Button id="gameover-review-game-btn" variant="primary" onClick={onReviewGame} autoFocus>
            Review game
          </Button>
          <Button id="gameover-new-game-btn" onClick={onNewGame}>
            New game
          </Button>
          <Button id="gameover-rematch-btn" onClick={onRematch}>
            Rematch
          </Button>
        </div>
        <button id="gameover-view-board-btn" type="button" className="gameover-card__link" onClick={onViewBoard}>
          View the board
        </button>
      </div>
    </div>
  );
}
