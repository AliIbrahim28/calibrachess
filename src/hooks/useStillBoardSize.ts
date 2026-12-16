import { useLayoutEffect, useState, type RefObject } from 'react';

/** Fixed space reserved around the board inside the Play board column. */
export const STILL_BOARD_LAYOUT = {
  stripPx: 48,
  controlsPx: 40,
  gapPx: 8,
  bottomPadPx: 12,
  evalBarPx: 34,
} as const;

export interface StillBoardInput {
  viewportWidth: number;
  viewportHeight: number;
  /** Width of the board column (set by the page grid, so by window size only). */
  columnWidth: number;
  /** Distance from the top of the window to the top of the board column. */
  columnTop: number;
  showEvalBar: boolean;
}

/**
 * Board size from window size and fixed reserved space only. Nothing inside
 * the page (coach text, warnings, captured pieces) can change it.
 */
export function computeStillBoardSize(input: StillBoardInput): number {
  const { stripPx, controlsPx, gapPx, bottomPadPx, evalBarPx } =
    STILL_BOARD_LAYOUT;
  const evalAllowance = input.showEvalBar ? evalBarPx : 0;
  const availW = Math.max(160, input.columnWidth - evalAllowance);

  if (input.viewportWidth < 600) {
    return Math.floor(
      Math.min(availW, Math.max(200, input.viewportHeight * 0.37)),
    );
  }
  if (input.viewportWidth < 900) {
    return Math.floor(
      Math.min(availW, Math.max(220, input.viewportHeight * 0.41)),
    );
  }
  const reserved = stripPx * 2 + controlsPx + gapPx * 3 + bottomPadPx;
  const availH = Math.max(
    240,
    input.viewportHeight - Math.max(0, input.columnTop) - reserved,
  );
  return Math.floor(Math.min(availW, availH));
}

/**
 * Measures once on mount, then only on window resize or orientation change
 * (and when the eval bar setting changes, which is a user setting).
 */
export function useStillBoardSize(
  columnRef: RefObject<HTMLElement | null>,
  showEvalBar: boolean,
): number {
  const [size, setSize] = useState(480);

  useLayoutEffect(() => {
    const measure = () => {
      const column = columnRef.current;
      if (!column) return;
      const rect = column.getBoundingClientRect();
      const next = computeStillBoardSize({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        columnWidth: column.clientWidth,
        columnTop: rect.top,
        showEvalBar,
      });
      setSize((prev) => (prev === next ? prev : next));
    };

    measure();
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [columnRef, showEvalBar]);

  return size;
}
