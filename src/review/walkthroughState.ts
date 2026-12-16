import type { Square } from 'chess.js';
import type {
  GhostPieceDescriptor,
  LessonArrow,
  LessonArrowOwner,
  LessonArrowStyle,
  LessonColor,
  LessonHighlight,
  LessonStep,
} from '../coach/lessons';
import type { WalkthroughStep } from './walkthrough';

export type WalkthroughPlayback = 'playing' | 'paused';
export type WalkthroughStatus = 'idle' | 'playing' | 'paused' | 'finished';
export type OverlayOwner = LessonArrowOwner;
export type ReviewBoardViewFilter = 'game' | 'coach';

export interface WalkthroughState {
  /** Independent playback flag: ONLY Play, Pause, Resume, Space, Finish, Stop, or Manual Nav change this. */
  playback: WalkthroughPlayback;
  /** Whether the user has started the walkthrough in this review session (for "Resume" vs "Coach walkthrough" label). */
  hasStarted: boolean;
  /** Non-null ONLY when a walkthrough step is currently presented on the board. Null guarantees zero walkthrough arrows. */
  activeStepId: string | null;
  stepIndex: number;
  subStepIndex: number;
  finished: boolean;
  waitingForNext: boolean;
  /** Monotonic nonce bumped ONLY when a step should be freshly presented / spoken once. */
  presentNonce: number;
}

export const INITIAL_WALKTHROUGH_STATE: WalkthroughState = {
  playback: 'paused',
  hasStarted: false,
  activeStepId: null,
  stepIndex: 0,
  subStepIndex: 0,
  finished: false,
  waitingForNext: false,
  presentNonce: 0,
};

export type WalkthroughAction =
  | { type: 'START_FROM_PLY'; ply: number; steps: WalkthroughStep[] }
  | { type: 'RESTART'; steps: WalkthroughStep[] }
  | { type: 'PAUSE' }
  | { type: 'RESUME'; steps: WalkthroughStep[] }
  | { type: 'STEP_NEXT'; steps: WalkthroughStep[] }
  | { type: 'STEP_PREV'; steps: WalkthroughStep[] }
  | { type: 'REPLAY'; steps: WalkthroughStep[] }
  | { type: 'ADVANCE_AUTO'; steps: WalkthroughStep[] }
  | { type: 'SET_WAITING_FOR_NEXT'; waiting: boolean }
  | { type: 'MANUAL_NAVIGATE' }
  | { type: 'STOP' };

export function deriveWalkthroughStatus(state: WalkthroughState): WalkthroughStatus {
  if (state.playback === 'playing') return 'playing';
  if (state.finished) return 'finished';
  if (state.hasStarted) return 'paused';
  return 'idle';
}

export function getActiveWalkthroughStep(
  state: WalkthroughState,
  steps: WalkthroughStep[],
): WalkthroughStep | null {
  if (state.activeStepId === null) return null;
  const candidate = steps[state.stepIndex];
  if (!candidate) return null;
  return candidate;
}

export function getActiveWalkthroughLessonStep(
  state: WalkthroughState,
  steps: WalkthroughStep[],
): LessonStep | null {
  const step = getActiveWalkthroughStep(state, steps);
  if (!step) return null;
  return step.lessonSteps[state.subStepIndex] ?? null;
}

/**
 * Pure reducer for the Review walkthrough state machine.
 *
 * Guarantees:
 * - STEP_NEXT, STEP_PREV, and REPLAY NEVER change `playback` from 'paused' to 'playing'.
 * - ADVANCE_AUTO is a strict no-op unless `playback === 'playing'`.
 * - MANUAL_NAVIGATE immediately sets `playback: 'paused'` and `activeStepId: null`
 *   in the same state transition so walkthrough arrows vanish on the same render.
 */
export function walkthroughReducer(
  state: WalkthroughState,
  action: WalkthroughAction,
): WalkthroughState {
  switch (action.type) {
    case 'START_FROM_PLY': {
      const { steps, ply } = action;
      if (steps.length === 0) return state;
      let targetIdx = steps.findIndex((s) => s.ply >= ply);
      if (targetIdx < 0) targetIdx = 0;
      const targetStep = steps[targetIdx];
      return {
        playback: 'playing',
        hasStarted: true,
        activeStepId: targetStep.id,
        stepIndex: targetIdx,
        subStepIndex: 0,
        finished: false,
        waitingForNext: false,
        presentNonce: state.presentNonce + 1,
      };
    }

    case 'RESTART': {
      const { steps } = action;
      if (steps.length === 0) return state;
      return {
        playback: 'playing',
        hasStarted: true,
        activeStepId: steps[0].id,
        stepIndex: 0,
        subStepIndex: 0,
        finished: false,
        waitingForNext: false,
        presentNonce: state.presentNonce + 1,
      };
    }

    case 'PAUSE': {
      if (state.playback === 'paused' && !state.waitingForNext) return state;
      return {
        ...state,
        playback: 'paused',
        waitingForNext: false,
      };
    }

    case 'RESUME': {
      const { steps } = action;
      if (steps.length === 0) return state;
      const safeStepIdx = Math.max(0, Math.min(steps.length - 1, state.stepIndex));
      const targetStep = steps[safeStepIdx];
      const safeSubIdx = Math.max(
        0,
        Math.min(targetStep.lessonSteps.length - 1, state.subStepIndex),
      );
      return {
        playback: 'playing',
        hasStarted: true,
        activeStepId: targetStep.id,
        stepIndex: safeStepIdx,
        subStepIndex: safeSubIdx,
        finished: false,
        waitingForNext: false,
        presentNonce: state.presentNonce + 1,
      };
    }

    case 'STEP_NEXT': {
      const { steps } = action;
      if (steps.length === 0) return state;
      const safeStepIdx = Math.max(0, Math.min(steps.length - 1, state.stepIndex));
      const curr = steps[safeStepIdx];

      if (curr && state.subStepIndex + 1 < curr.lessonSteps.length) {
        return {
          ...state,
          playback: state.playback,
          hasStarted: true,
          activeStepId: curr.id,
          stepIndex: safeStepIdx,
          subStepIndex: state.subStepIndex + 1,
          finished: false,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }

      if (safeStepIdx + 1 < steps.length) {
        const nextStep = steps[safeStepIdx + 1];
        return {
          ...state,
          playback: state.playback,
          hasStarted: true,
          activeStepId: nextStep.id,
          stepIndex: safeStepIdx + 1,
          subStepIndex: 0,
          finished: false,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }

      return {
        ...state,
        playback: 'paused',
        hasStarted: true,
        activeStepId: curr?.id ?? null,
        finished: true,
        waitingForNext: false,
      };
    }

    case 'STEP_PREV': {
      const { steps } = action;
      if (steps.length === 0) return state;
      const safeStepIdx = Math.max(0, Math.min(steps.length - 1, state.stepIndex));

      if (state.subStepIndex > 0) {
        const curr = steps[safeStepIdx];
        return {
          ...state,
          playback: state.playback,
          hasStarted: true,
          activeStepId: curr.id,
          stepIndex: safeStepIdx,
          subStepIndex: state.subStepIndex - 1,
          finished: false,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }

      if (safeStepIdx > 0) {
        const prevStep = steps[safeStepIdx - 1];
        return {
          ...state,
          playback: state.playback,
          hasStarted: true,
          activeStepId: prevStep.id,
          stepIndex: safeStepIdx - 1,
          subStepIndex: 0,
          finished: false,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }

      return state;
    }

    case 'REPLAY': {
      const { steps } = action;
      if (steps.length === 0) return state;
      const safeStepIdx = Math.max(0, Math.min(steps.length - 1, state.stepIndex));
      const curr = steps[safeStepIdx];
      if (!curr) return state;
      const safeSubIdx = Math.max(
        0,
        Math.min(curr.lessonSteps.length - 1, state.subStepIndex),
      );
      return {
        ...state,
        playback: state.playback,
        hasStarted: true,
        activeStepId: curr.id,
        stepIndex: safeStepIdx,
        subStepIndex: safeSubIdx,
        finished: false,
        waitingForNext: false,
        presentNonce: state.presentNonce + 1,
      };
    }

    case 'ADVANCE_AUTO': {
      if (state.playback !== 'playing') return state;
      const { steps } = action;
      if (steps.length === 0) {
        return {
          ...state,
          playback: 'paused',
          finished: true,
          waitingForNext: false,
        };
      }
      const safeStepIdx = Math.max(0, Math.min(steps.length - 1, state.stepIndex));
      const curr = steps[safeStepIdx];
      if (curr && state.subStepIndex + 1 < curr.lessonSteps.length) {
        return {
          ...state,
          playback: 'playing',
          activeStepId: curr.id,
          stepIndex: safeStepIdx,
          subStepIndex: state.subStepIndex + 1,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }
      if (safeStepIdx + 1 < steps.length) {
        const nextStep = steps[safeStepIdx + 1];
        return {
          ...state,
          playback: 'playing',
          activeStepId: nextStep.id,
          stepIndex: safeStepIdx + 1,
          subStepIndex: 0,
          waitingForNext: false,
          presentNonce: state.presentNonce + 1,
        };
      }
      return {
        ...state,
        playback: 'paused',
        finished: true,
        waitingForNext: false,
      };
    }

    case 'SET_WAITING_FOR_NEXT': {
      if (action.waiting && state.playback !== 'playing') return state;
      if (state.waitingForNext === action.waiting) return state;
      return { ...state, waitingForNext: action.waiting };
    }

    case 'MANUAL_NAVIGATE': {
      if (
        state.playback === 'paused' &&
        state.activeStepId === null &&
        !state.waitingForNext
      ) {
        return state;
      }
      return {
        ...state,
        playback: 'paused',
        activeStepId: null,
        waitingForNext: false,
      };
    }

    case 'STOP': {
      return { ...INITIAL_WALKTHROUGH_STATE };
    }
  }
}

export interface OwnedArrow extends LessonArrow {
  owner: OverlayOwner;
}

export interface OwnedHighlight extends LessonHighlight {
  owner: OverlayOwner;
}

export interface BestMoveArrowInput {
  from: Square;
  to: Square;
  /** Position key/FEN the arrow belongs to (used to animate cleanly on change). */
  key: string;
  label?: string;
  ghostPiece?: GhostPieceDescriptor;
  ariaLabel?: string;
}

export interface TryBetterOverlayInput {
  arrows: LessonArrow[];
  highlights: LessonHighlight[];
}

export interface OverlayVisibilityFilter {
  showPlayed: boolean;
  showCoach: boolean;
  showThreat: boolean;
}

export interface DeriveReviewOverlaysInput {
  /** Real played move arrow for the current ply (optional, solid dark ink). */
  playedMoveArrow?: LessonArrow | null;
  /** Active walkthrough step ONLY when walkthroughState.activeStepId !== null. */
  walkthroughStep: LessonStep | null;
  /** Active best-move arrow for the currently displayed position (or null). */
  bestMoveArrow: BestMoveArrowInput | null;
  /** Active Try-a-better-move hints/answer (or null). */
  tryBetter: TryBetterOverlayInput | null;
  /** When stepping through a temporary LinePreview, optionally show the coach's previewed ply arrow. */
  isLinePreviewActive: boolean;
  linePreviewArrow?: LessonArrow | null;
  /** Controls which visual styles are shown (e.g. Game vs Coach's idea toggle & "Show what I played"). */
  visibility?: OverlayVisibilityFilter;
}

export interface DerivedReviewOverlays {
  arrows: OwnedArrow[];
  highlights: OwnedHighlight[];
  /** Unified LessonStep passed to Board/LessonOverlay (animated SVG arrows + highlights; text goes to the side panel). */
  lessonStep: LessonStep | null;
  /** True ONLY for walkthrough steps. (The board no longer draws a speech bubble; coach text lives in the side panel.) */
  hasWalkthroughBubble: boolean;
}

function effectiveStyleOf(arrow: LessonArrow): LessonArrowStyle {
  if (arrow.style) return arrow.style;
  if (arrow.color === 'red') return 'threat';
  return 'coach';
}

function isStyleAllowed(
  style: LessonArrowStyle,
  vis: OverlayVisibilityFilter,
): boolean {
  if (style === 'played') return vis.showPlayed;
  if (style === 'threat') return vis.showThreat;
  return vis.showCoach;
}

/**
 * Applies a small perpendicular offset whenever a played arrow and a coach/threat
 * arrow share the exact same squares (either direction) so both stay clearly visible
 * side by side instead of covering each other.
 */
function applyParallelOffsets(arrows: OwnedArrow[]): OwnedArrow[] {
  const result = arrows.map((a) => ({ ...a }));
  const OFFSET_PX = 7;

  for (let i = 0; i < result.length; i += 1) {
    for (let j = i + 1; j < result.length; j += 1) {
      const a = result[i];
      const b = result[j];
      const samePair =
        (a.from === b.from && a.to === b.to) ||
        (a.from === b.to && a.to === b.from);
      if (!samePair) continue;

      const styleA = effectiveStyleOf(a);
      const styleB = effectiveStyleOf(b);
      if (styleA !== styleB) {
        a.parallelOffsetPx = -OFFSET_PX;
        b.parallelOffsetPx = OFFSET_PX;
      }
    }
  }

  return result;
}

/**
 * Pure derivation of ALL board arrows, ghost pieces, highlights, and bubbles in ReviewScreen.
 *
 * Every arrow carries an explicit owner ('played' | 'walkthrough' | 'bestMove' | 'tryBetter' | 'linePreview')
 * and visual style ('played' | 'coach' | 'threat').
 * - When `walkthroughStep` is null (`activeStepId === null`), zero walkthrough arrows exist.
 * - Two arrows of the SAME style on identical squares are deduplicated to one.
 * - A played arrow and a coach/threat arrow on the SAME squares are kept BOTH and offset side-by-side.
 */
export function deriveReviewOverlays({
  playedMoveArrow = null,
  walkthroughStep,
  bestMoveArrow,
  tryBetter,
  isLinePreviewActive,
  linePreviewArrow = null,
  visibility = { showPlayed: true, showCoach: true, showThreat: true },
}: DeriveReviewOverlaysInput): DerivedReviewOverlays {
  if (isLinePreviewActive) {
    if (linePreviewArrow) {
      const owned: OwnedArrow = {
        ...linePreviewArrow,
        style: 'coach',
        color: 'blue',
        owner: 'linePreview',
      };
      return {
        arrows: [owned],
        highlights: [],
        lessonStep: {
          id: `linePreview-${owned.from}-${owned.to}`,
          text: '',
          arrows: [owned],
          highlights: [],
          bubbleSquare: owned.to,
          bubbleColor: 'blue',
        },
        hasWalkthroughBubble: false,
      };
    }
    return {
      arrows: [],
      highlights: [],
      lessonStep: null,
      hasWalkthroughBubble: false,
    };
  }

  if (tryBetter) {
    const arrows: OwnedArrow[] = tryBetter.arrows.map((a) => ({
      ...a,
      color: 'blue',
      style: a.style ?? 'coach',
      owner: 'tryBetter',
    }));
    const highlights: OwnedHighlight[] = tryBetter.highlights.map((h) => ({
      ...h,
      owner: 'tryBetter',
    }));

    if (arrows.length === 0 && highlights.length === 0) {
      return {
        arrows: [],
        highlights: [],
        lessonStep: null,
        hasWalkthroughBubble: false,
      };
    }

    const anchor: Square =
      arrows[0]?.to ?? highlights[0]?.square ?? ('e4' as Square);
    return {
      arrows,
      highlights,
      lessonStep: {
        id: `tryBetter-${arrows.map((a) => `${a.from}${a.to}`).join('-')}-${highlights.map((h) => h.square).join('-')}`,
        text: '',
        arrows,
        highlights,
        bubbleSquare: anchor,
        bubbleColor: 'blue',
      },
      hasWalkthroughBubble: false,
    };
  }

  const rawArrows: OwnedArrow[] = [];
  const highlights: OwnedHighlight[] = [];
  // Deduplicate same-style arrows on identical from->to squares
  const seenStylePairs = new Set<string>();

  const pushArrow = (arrow: OwnedArrow) => {
    const style = effectiveStyleOf(arrow);
    if (!isStyleAllowed(style, visibility)) return;
    const dedupeKey = `${style}|${arrow.from}->${arrow.to}`;
    if (seenStylePairs.has(dedupeKey)) return;
    seenStylePairs.add(dedupeKey);
    rawArrows.push({ ...arrow, style });
  };

  // 1. Walkthrough arrows (preserve played, coach, and threat styles inside the step)
  let walkthroughHasPlayedArrow = false;
  if (walkthroughStep) {
    for (const a of walkthroughStep.arrows) {
      const style = effectiveStyleOf(a);
      if (style === 'played') walkthroughHasPlayedArrow = true;
      pushArrow({
        ...a,
        style,
        owner: a.owner ?? 'walkthrough',
      });
    }
    for (const h of walkthroughStep.highlights) {
      highlights.push({
        ...h,
        owner: 'walkthrough',
      });
    }
  }

  // 2. Played move arrow for the current position (when not already included by walkthrough)
  if (playedMoveArrow && !walkthroughHasPlayedArrow) {
    pushArrow({
      ...playedMoveArrow,
      style: 'played',
      owner: playedMoveArrow.owner ?? 'played',
    });
  }

  // 3. Best-move suggestion arrow (dashed blue + ghost piece)
  if (bestMoveArrow) {
    pushArrow({
      from: bestMoveArrow.from,
      to: bestMoveArrow.to,
      color: 'blue' as LessonColor,
      style: 'coach',
      owner: 'bestMove',
      label: bestMoveArrow.label,
      ghostPiece: bestMoveArrow.ghostPiece,
      ariaLabel: bestMoveArrow.ariaLabel ?? 'Coach suggestion',
    });
  }

  const arrows = applyParallelOffsets(rawArrows);

  if (walkthroughStep) {
    return {
      arrows,
      highlights,
      lessonStep: {
        ...walkthroughStep,
        arrows,
        highlights,
      },
      hasWalkthroughBubble: true,
    };
  }

  if (arrows.length > 0) {
    const first = arrows[0];
    const idParts = arrows
      .map((a) => `${a.owner}-${a.style}-${a.from}${a.to}`)
      .join('_');
    return {
      arrows,
      highlights,
      lessonStep: {
        id: `review-overlay-${bestMoveArrow?.key ?? ''}-${idParts}`,
        text: '',
        arrows,
        highlights,
        bubbleSquare: first.to,
        bubbleColor: first.color,
      },
      hasWalkthroughBubble: false,
    };
  }

  return {
    arrows: [],
    highlights: [],
    lessonStep: null,
    hasWalkthroughBubble: false,
  };
}
