import {
  PUZZLE_LEVELS,
  type PuzzleIndexJson,
  type PuzzleLevelId,
  type PuzzleSelectableLevel,
} from '../puzzles/types';
import { Icon } from './Icons';

interface LevelCardsProps {
  selectedLevel: PuzzleSelectableLevel;
  myRating: number;
  index: PuzzleIndexJson | null;
  solvedByLevel: Record<PuzzleLevelId, number>;
  totalSolved: number;
  onSelectLevel: (level: PuzzleSelectableLevel) => void;
}

export function LevelCards({
  selectedLevel,
  myRating,
  index,
  solvedByLevel,
  totalSolved,
  onSelectLevel,
}: LevelCardsProps) {
  return (
    <div
      className="puzzle-level-grid"
      role="radiogroup"
      aria-label="Puzzle difficulty level"
    >
      <button
        id="puzzle-level-auto"
        type="button"
        role="radio"
        aria-checked={selectedLevel === 'auto'}
        className={`puzzle-level-card ${
          selectedLevel === 'auto' ? 'puzzle-level-card--active' : ''
        }`}
        onClick={() => onSelectLevel('auto')}
      >
        <div className="puzzle-level-card__top">
          <span className="puzzle-level-card__name">
            <Icon name="compass" size={13} />
            <span>Auto</span>
          </span>
          <span className="puzzle-level-card__badge">Adaptive</span>
        </div>
        <span className="puzzle-level-card__range">
          Around {myRating} (±100)
        </span>
        <span className="puzzle-level-card__solved">
          {totalSolved} solved
        </span>
      </button>

      {PUZZLE_LEVELS.map((lvl) => {
        const available = index?.levels[lvl.id]?.count ?? 0;
        const solved = solvedByLevel[lvl.id] ?? 0;
        const isDisabled = index !== null && available === 0;
        return (
          <button
            key={lvl.id}
            id={`puzzle-level-${lvl.id}`}
            type="button"
            role="radio"
            aria-checked={selectedLevel === lvl.id}
            disabled={isDisabled}
            className={`puzzle-level-card ${
              selectedLevel === lvl.id ? 'puzzle-level-card--active' : ''
            }`}
            onClick={() => onSelectLevel(lvl.id)}
          >
            <div className="puzzle-level-card__top">
              <span className="puzzle-level-card__name">{lvl.label}</span>
              {available > 0 && (
                <span className="puzzle-level-card__count">{available}</span>
              )}
            </div>
            <span className="puzzle-level-card__range">{lvl.rangeLabel}</span>
            <span className="puzzle-level-card__solved">
              {solved} solved
            </span>
          </button>
        );
      })}
    </div>
  );
}
