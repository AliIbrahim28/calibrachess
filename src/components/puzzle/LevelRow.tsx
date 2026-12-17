import {
  PUZZLE_LEVELS,
  type PuzzleIndexJson,
  type PuzzleLevelId,
  type PuzzleSelectableLevel,
} from '../../puzzles/types';

interface LevelRowProps {
  selectedLevel: PuzzleSelectableLevel;
  myRating: number;
  index: PuzzleIndexJson | null;
  solvedByLevel: Record<PuzzleLevelId, number>;
  totalSolved: number;
  onSelectLevel: (level: PuzzleSelectableLevel) => void;
}

/** Difficulty as one row of keys, with one line about the chosen level. */
export function LevelRow({
  selectedLevel,
  myRating,
  index,
  solvedByLevel,
  totalSolved,
  onSelectLevel,
}: LevelRowProps) {
  const picked = PUZZLE_LEVELS.find((l) => l.id === selectedLevel);
  const detail = picked
    ? `${picked.rangeLabel} · ${(index?.levels[picked.id]?.count ?? 0).toLocaleString()} puzzles · ${solvedByLevel[picked.id] ?? 0} solved`
    : `Around your rating, ${myRating} (±100) · ${totalSolved} solved`;

  return (
    <div className="plevel">
      <div className="plevel__row" role="radiogroup" aria-label="Puzzle difficulty level">
        {[{ id: 'auto' as const, label: 'Auto' }, ...PUZZLE_LEVELS].map((lvl) => {
          const empty = lvl.id !== 'auto' && index !== null && (index.levels[lvl.id]?.count ?? 0) === 0;
          return (
            <button
              key={lvl.id}
              id={`puzzle-level-${lvl.id}`}
              type="button"
              role="radio"
              aria-checked={selectedLevel === lvl.id}
              disabled={empty}
              className="plevel__key"
              onClick={() => onSelectLevel(lvl.id)}
            >
              {lvl.label}
            </button>
          );
        })}
      </div>
      <p className="plevel__detail" aria-live="polite">
        {detail}
      </p>
    </div>
  );
}
