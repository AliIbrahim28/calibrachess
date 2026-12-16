/**
 * Dev-only timing for the live coach: how long from the player's move input
 * (piece drop / square click) until the first coach feedback is on screen,
 * and until the classified message replaces it.
 *
 * Every function is a no-op in production builds (`import.meta.env.DEV` is
 * statically false there, so the bodies are tree-shaken).
 */

export interface CoachTimingSample {
  moveId: string;
  /** ms from input to the "thinking" message being painted */
  firstFeedbackMs: number | null;
  /** ms from input to the classified message being painted */
  classifiedMs: number | null;
}

declare global {
  interface Window {
    __coachTiming?: CoachTimingSample[];
  }
}

let lastInputAt: number | null = null;
const inputAtByMove = new Map<string, number>();

function afterPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    setTimeout(callback, 0);
  });
}

function samples(): CoachTimingSample[] {
  if (!window.__coachTiming) {
    window.__coachTiming = [];
  }
  return window.__coachTiming;
}

/** Call when the player drops a piece or clicks a destination square. */
export function markMoveInput(): void {
  if (!import.meta.env.DEV) return;
  lastInputAt = performance.now();
}

/** Call when a new thinking message for `moveId` has been committed to the DOM. */
export function reportFirstFeedback(moveId: string): void {
  if (!import.meta.env.DEV) return;
  const inputAt = lastInputAt;
  lastInputAt = null;
  if (inputAt === null) return;
  inputAtByMove.set(moveId, inputAt);
  afterPaint(() => {
    const ms = performance.now() - inputAt;
    samples().push({ moveId, firstFeedbackMs: ms, classifiedMs: null });
    console.info(`[coach-timing] ${moveId}: first feedback ${ms.toFixed(1)}ms`);
  });
}

/** Call when the message for `moveId` switched from thinking to classified. */
export function reportClassified(moveId: string): void {
  if (!import.meta.env.DEV) return;
  const inputAt = inputAtByMove.get(moveId);
  if (inputAt === undefined) return;
  inputAtByMove.delete(moveId);
  afterPaint(() => {
    const ms = performance.now() - inputAt;
    const sample = samples().find((s) => s.moveId === moveId);
    if (sample) {
      sample.classifiedMs = ms;
    }
    console.info(`[coach-timing] ${moveId}: classified ${ms.toFixed(1)}ms`);
  });
}
