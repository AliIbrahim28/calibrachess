export interface EngineEvaluation {
  /** Centipawn score (null when a forced mate score is reported) */
  cp: number | null;
  /** Moves until forced mate; positive = winning, negative = getting mated, 0 = already mated */
  mate: number | null;
}

export interface AnalysisLine {
  /** Best/first move of the PV in UCI notation (e.g. "e2e4", "e7e8q") */
  move: string;
  /** Centipawn score from side-to-move's perspective (null when mate is reported) */
  cp: number | null;
  /** Forced mate distance from side-to-move's perspective (null when cp is reported) */
  mate: number | null;
  /** Principal variation moves in UCI notation */
  pv: string[];
}

export interface AnalyzeOptions {
  depth?: number;
  multiPV?: number;
  timeoutMs?: number;
}

export type EngineLifecycleStatus = 'idle' | 'loading' | 'ready' | 'error';

export type StrengthTier =
  | 'Beginner'
  | 'Casual'
  | 'Club'
  | 'Strong'
  | 'Maximum';

export function getStrengthLabel(skillLevel: number): StrengthTier {
  if (skillLevel <= 4) return 'Beginner';
  if (skillLevel <= 9) return 'Casual';
  if (skillLevel <= 14) return 'Club';
  if (skillLevel <= 19) return 'Strong';
  return 'Maximum';
}

/**
 * Converts a side-to-move evaluation from UCI into White's perspective:
 * positive favors White, negative favors Black.
 */
export function toWhitePerspective(
  evaluation: EngineEvaluation,
  fen: string,
): EngineEvaluation {
  const sideToMove = fen.split(' ')[1];
  const sign = sideToMove === 'b' ? -1 : 1;

  return {
    cp: evaluation.cp !== null ? evaluation.cp * sign : null,
    mate: evaluation.mate !== null ? evaluation.mate * sign : null,
  };
}
