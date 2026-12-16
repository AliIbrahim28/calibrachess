import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_POSITION, type Square } from 'chess.js';
import {
  clearFenAnalysisCache,
  getCachedFenAnalysis,
  setCachedFenAnalysis,
} from '../analysis/fenCache';
import type { LessonStep } from '../coach/lessons';
import type { AnalysisLine } from '../engine/types';
import {
  buildBestMoveHereResult,
  formatBestMoveSideLabel,
  inspectPositionForBestMove,
  lookupCachedLinesForFen,
  resolveBestMoveArrowForPly,
} from './bestMoveHere';
import type { WalkthroughStep } from './walkthrough';
import {
  deriveReviewOverlays,
  deriveWalkthroughStatus,
  getActiveWalkthroughLessonStep,
  INITIAL_WALKTHROUGH_STATE,
  walkthroughReducer,
} from './walkthroughState';

function makeLessonStep(
  id: string,
  text: string,
  arrow?: { from: Square; to: Square; color: 'blue' | 'red' | 'green' },
): LessonStep {
  return {
    id,
    text,
    arrows: arrow ? [arrow] : [],
    highlights: [{ square: arrow?.to ?? 'e4', color: arrow?.color ?? 'blue' }],
    bubbleSquare: arrow?.to ?? 'e4',
    bubbleColor: arrow?.color ?? 'blue',
  };
}

function makeSteps(): WalkthroughStep[] {
  return [
    {
      id: 'step-intro',
      kind: 'intro',
      ply: 0,
      title: 'Opening',
      lessonSteps: [makeLessonStep('l-intro', 'Italian Game opening.')],
    },
    {
      id: 'step-mistake-1',
      kind: 'player-move',
      ply: 4,
      title: 'Move 2 — Blunder',
      isMistake: true,
      lessonSteps: [
        makeLessonStep('l-m1-a', 'You played g4.', {
          from: 'g2',
          to: 'g4',
          color: 'red',
        }),
        makeLessonStep('l-m1-b', 'Black can reply Qh4 checkmate.', {
          from: 'd8',
          to: 'h4',
          color: 'red',
        }),
        makeLessonStep('l-m1-c', 'Better was Nf3.', {
          from: 'g1',
          to: 'f3',
          color: 'blue',
        }),
      ],
    },
    {
      id: 'step-summary',
      kind: 'summary',
      ply: 4,
      title: 'Summary',
      lessonSteps: [makeLessonStep('l-sum', 'Game summary.')],
    },
  ];
}

describe('Walkthrough reducer (Bug 2: playback vs stepIndex separation)', () => {
  it('START_FROM_PLY and RESUME set playback to playing; PAUSE pauses it', () => {
    const steps = makeSteps();
    const started = walkthroughReducer(INITIAL_WALKTHROUGH_STATE, {
      type: 'START_FROM_PLY',
      ply: 0,
      steps,
    });
    expect(started.playback).toBe('playing');
    expect(started.activeStepId).toBe('step-intro');
    expect(deriveWalkthroughStatus(started)).toBe('playing');

    const paused = walkthroughReducer(started, { type: 'PAUSE' });
    expect(paused.playback).toBe('paused');
    expect(paused.activeStepId).toBe('step-intro');
    expect(paused.presentNonce).toBe(started.presentNonce);
    expect(deriveWalkthroughStatus(paused)).toBe('paused');

    const resumed = walkthroughReducer(paused, { type: 'RESUME', steps });
    expect(resumed.playback).toBe('playing');
    expect(resumed.presentNonce).toBe(paused.presentNonce + 1);
  });

  it('STEP_NEXT, STEP_PREV, and REPLAY while paused change stepIndex/subStepIndex ONLY and NEVER set playback to playing', () => {
    const steps = makeSteps();
    let state = walkthroughReducer(INITIAL_WALKTHROUGH_STATE, {
      type: 'START_FROM_PLY',
      ply: 0,
      steps,
    });
    state = walkthroughReducer(state, { type: 'PAUSE' });
    expect(state.playback).toBe('paused');

    // Step Next 4 times while paused
    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(1);
    expect(state.subStepIndex).toBe(0);
    expect(state.activeStepId).toBe('step-mistake-1');

    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(1);
    expect(state.subStepIndex).toBe(1);

    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(1);
    expect(state.subStepIndex).toBe(2);

    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(2);
    expect(state.subStepIndex).toBe(0);

    // Step Prev while paused
    state = walkthroughReducer(state, { type: 'STEP_PREV', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(1);
    expect(state.subStepIndex).toBe(0);

    // Replay while paused
    const nonceBefore = state.presentNonce;
    state = walkthroughReducer(state, { type: 'REPLAY', steps });
    expect(state.playback).toBe('paused');
    expect(state.presentNonce).toBe(nonceBefore + 1);
  });

  it('STEP_NEXT while playing skips ahead and stays playing; finishing always pauses', () => {
    const steps = makeSteps();
    let state = walkthroughReducer(INITIAL_WALKTHROUGH_STATE, {
      type: 'START_FROM_PLY',
      ply: 0,
      steps,
    });

    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('playing');
    expect(state.stepIndex).toBe(1);

    // Advance automatically to the very end
    state = walkthroughReducer(state, { type: 'ADVANCE_AUTO', steps });
    state = walkthroughReducer(state, { type: 'ADVANCE_AUTO', steps });
    state = walkthroughReducer(state, { type: 'ADVANCE_AUTO', steps });
    expect(state.stepIndex).toBe(2);
    expect(state.playback).toBe('playing');

    // Finishing the last step pauses playback
    state = walkthroughReducer(state, { type: 'ADVANCE_AUTO', steps });
    expect(state.playback).toBe('paused');
    expect(state.finished).toBe(true);
    expect(deriveWalkthroughStatus(state)).toBe('finished');
  });

  it('ADVANCE_AUTO (speech-end or timer callback) firing while paused is a strict no-op', () => {
    const steps = makeSteps();
    let state = walkthroughReducer(INITIAL_WALKTHROUGH_STATE, {
      type: 'START_FROM_PLY',
      ply: 0,
      steps,
    });
    state = walkthroughReducer(state, { type: 'PAUSE' });
    state = walkthroughReducer(state, { type: 'STEP_NEXT', steps });
    expect(state.playback).toBe('paused');
    expect(state.stepIndex).toBe(1);
    expect(state.subStepIndex).toBe(0);

    // Simulate a late speech onEnd or timer firing while paused
    const afterLateCallback = walkthroughReducer(state, {
      type: 'ADVANCE_AUTO',
      steps,
    });
    expect(afterLateCallback).toBe(state);
    expect(afterLateCallback.stepIndex).toBe(1);
    expect(afterLateCallback.subStepIndex).toBe(0);
    expect(afterLateCallback.playback).toBe('paused');
  });

  it('MANUAL_NAVIGATE pauses a playing walkthrough and clears activeStepId (zero walkthrough arrows)', () => {
    const steps = makeSteps();
    let state = walkthroughReducer(INITIAL_WALKTHROUGH_STATE, {
      type: 'START_FROM_PLY',
      ply: 4,
      steps,
    });
    expect(state.playback).toBe('playing');
    expect(getActiveWalkthroughLessonStep(state, steps)).not.toBeNull();

    state = walkthroughReducer(state, { type: 'MANUAL_NAVIGATE' });
    expect(state.playback).toBe('paused');
    expect(state.activeStepId).toBeNull();
    // Button label reflects Resume because walkthrough was started
    expect(deriveWalkthroughStatus(state)).toBe('paused');
    // Derived lesson step is strictly null -> zero walkthrough arrows exist
    const lessonStep = getActiveWalkthroughLessonStep(state, steps);
    expect(lessonStep).toBeNull();

    const overlays = deriveReviewOverlays({
      walkthroughStep: lessonStep,
      bestMoveArrow: null,
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(overlays.arrows).toHaveLength(0);
    expect(overlays.lessonStep).toBeNull();
  });
});

describe('Overlay ownership & arrow derivation (Bug 1 + Best Move Here)', () => {
  it('derives walkthrough-only arrows with owner "walkthrough" and bubble enabled', () => {
    const wStep = makeLessonStep('w1', 'Opponent threatens Qh4.', {
      from: 'd8',
      to: 'h4',
      color: 'red',
    });
    const out = deriveReviewOverlays({
      walkthroughStep: wStep,
      bestMoveArrow: null,
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(out.hasWalkthroughBubble).toBe(true);
    expect(out.arrows).toMatchObject([
      { from: 'd8', to: 'h4', color: 'red', owner: 'walkthrough', style: 'threat' },
    ]);
  });

  it('derives bestMove-only arrow in blue with owner "bestMove" and no bubble', () => {
    const out = deriveReviewOverlays({
      walkthroughStep: null,
      bestMoveArrow: { from: 'g1', to: 'f3', key: 'ply-2' },
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(out.hasWalkthroughBubble).toBe(false);
    expect(out.arrows).toMatchObject([
      { from: 'g1', to: 'f3', color: 'blue', owner: 'bestMove', style: 'coach' },
    ]);
    expect(out.lessonStep?.text).toBe('');
  });

  it('renders both walkthrough arrow (red) and best-move arrow (blue) together when squares differ', () => {
    const wStep = makeLessonStep('w2', 'Threat on h4.', {
      from: 'd8',
      to: 'h4',
      color: 'red',
    });
    const out = deriveReviewOverlays({
      walkthroughStep: wStep,
      bestMoveArrow: { from: 'g1', to: 'f3', key: 'ply-4' },
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(out.arrows).toHaveLength(2);
    expect(out.arrows[0]).toMatchObject({
      from: 'd8',
      to: 'h4',
      color: 'red',
      owner: 'walkthrough',
      style: 'threat',
    });
    expect(out.arrows[1]).toMatchObject({
      from: 'g1',
      to: 'f3',
      color: 'blue',
      owner: 'bestMove',
      style: 'coach',
    });
    expect(out.hasWalkthroughBubble).toBe(true);
  });

  it('deduplicates when walkthrough arrow and best-move arrow point to the exact same squares', () => {
    const wStep = makeLessonStep('w3', 'Better was Nf3.', {
      from: 'g1',
      to: 'f3',
      color: 'blue',
    });
    const out = deriveReviewOverlays({
      walkthroughStep: wStep,
      bestMoveArrow: { from: 'g1', to: 'f3', key: 'ply-4' },
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(out.arrows).toHaveLength(1);
    expect(out.arrows[0].from).toBe('g1');
    expect(out.arrows[0].to).toBe('f3');
  });

  it('clears tryBetter arrows immediately when tryBetter becomes null', () => {
    const active = deriveReviewOverlays({
      walkthroughStep: null,
      bestMoveArrow: null,
      tryBetter: {
        arrows: [{ from: 'e2', to: 'e4', color: 'blue' }],
        highlights: [{ square: 'e2', color: 'blue' }],
      },
      isLinePreviewActive: false,
    });
    expect(active.arrows).toMatchObject([
      { from: 'e2', to: 'e4', color: 'blue', owner: 'tryBetter', style: 'coach' },
    ]);

    const exited = deriveReviewOverlays({
      walkthroughStep: null,
      bestMoveArrow: null,
      tryBetter: null,
      isLinePreviewActive: false,
    });
    expect(exited.arrows).toHaveLength(0);
    expect(exited.lessonStep).toBeNull();
  });
});

describe('Best Move Here helpers & navigation clearing', () => {
  beforeEach(() => {
    clearFenAnalysisCache();
  });

  it('reports "No move to suggest" on starting position (ply 0), checkmate, and stalemate', () => {
    expect(inspectPositionForBestMove(DEFAULT_POSITION, 0, 'current').canSuggest).toBe(false);
    // Fool's mate final FEN
    const checkmateFen =
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const mateStatus = inspectPositionForBestMove(checkmateFen, 4, 'current');
    expect(mateStatus.isCheckmate).toBe(true);
    expect(mateStatus.canSuggest).toBe(false);

    // Classic stalemate FEN
    const stalemateFen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const staleStatus = inspectPositionForBestMove(stalemateFen, 50, 'current');
    expect(staleStatus.isStalemate).toBe(true);
    expect(staleStatus.canSuggest).toBe(false);

    // Active position after 1. e4
    const afterE4 =
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const normalStatus = inspectPositionForBestMove(afterE4, 1, 'current');
    expect(normalStatus.canSuggest).toBe(true);
    expect(normalStatus.turn).toBe('b');
  });

  it('formats side labels accurately for Play, Watch, and "Best instead of"', () => {
    expect(
      formatBestMoveSideLabel({
        sideToMove: 'w',
        playerColor: 'w',
        isStudyBothSides: false,
        mode: 'current',
      }),
    ).toBe('Best for you');

    expect(
      formatBestMoveSideLabel({
        sideToMove: 'b',
        playerColor: 'w',
        isStudyBothSides: false,
        mode: 'current',
      }),
    ).toBe('Best for Black');

    expect(
      formatBestMoveSideLabel({
        sideToMove: 'w',
        playerColor: 'w',
        isStudyBothSides: true,
        mode: 'current',
      }),
    ).toBe('Best for White');

    expect(
      formatBestMoveSideLabel({
        sideToMove: 'w',
        playerColor: 'w',
        isStudyBothSides: false,
        mode: 'instead',
        replacedMoveSan: 'g4',
      }),
    ).toBe('Best instead of g4');
  });

  it('clears best-move arrow immediately when navigating to a different ply', () => {
    const afterE4 =
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const lines: AnalysisLine[] = [
      {
        cp: -20,
        mate: null,
        move: 'e7e5',
        pv: ['e7e5', 'g1f3', 'b8c6', 'f1c4'],
      },
      {
        cp: -25,
        mate: null,
        move: 'c7c5',
        pv: ['c7c5', 'g1f3'],
      },
    ];

    const result = buildBestMoveHereResult({
      targetFen: afterE4,
      targetPly: 1,
      mode: 'current',
      lines,
      style: 'simple',
      movesAhead: 4,
      playerColor: 'w',
      isStudyBothSides: false,
    });
    expect(result).not.toBeNull();
    expect(result?.advice.moveSan).toBe('e5');
    expect(result?.advice.alternatives.map((a) => a.moveSan)).toEqual(['c5']);

    // Same ply -> arrow is returned
    expect(
      resolveBestMoveArrowForPly({
        result,
        currentPly: 1,
        alwaysShowBestMove: false,
      }),
    ).toMatchObject({ from: 'e7', to: 'e5' });

    // Different ply -> arrow is strictly cleared immediately
    expect(
      resolveBestMoveArrowForPly({
        result,
        currentPly: 2,
        alwaysShowBestMove: false,
      }),
    ).toBeNull();
  });

  it('reuses shared per-FEN cache without redundant analysis', () => {
    const afterE4 =
      'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const lines: AnalysisLine[] = [
      {
        cp: -18,
        mate: null,
        move: 'e7e5',
        pv: ['e7e5', 'g1f3'],
      },
    ];
    setCachedFenAnalysis(afterE4, 14, 3, lines);
    expect(getCachedFenAnalysis(afterE4, 14, 3)).toEqual(lines);
    expect(lookupCachedLinesForFen(afterE4, {}, 14)).toEqual(lines);
  });
});
