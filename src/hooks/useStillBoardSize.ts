import { useLayoutEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/**
 * Fixed space around the board on Play.
 * Wide windows: 76px mode rail, page padding 24/32, 32px gap, panel 420px
 * (340px up to 1200px wide), 48px player strips, 8px gaps, 10px eval bar
 * plus 8px gap. Phones: 44px strips, a 60px action bar and room for at
 * least ~200px of coach panel; the board is as wide as the window. Phones on
 * their side: the board takes the height, the panel gets what is left.
 */
export const STILL_BOARD_LAYOUT = {
  phoneBreakpoint: 900,
  railPx: 76,
  padXPx: 32,
  padYPx: 24,
  columnGapPx: 32,
  panelWidePx: 420,
  panelNarrowPx: 340,
  panelNarrowAtPx: 1200,
  stripPx: 48,
  gapPx: 8,
  /** 12px eval track plus a gap of the case's 10px reach and 12px clear air. */
  evalBarPx: 34,
  phoneStripPx: 44,
  phoneActionBarPx: 60,
  phonePanelMinPx: 200,
  sidePadPx: 8,
  sidePanelMinPx: 288,
  sidePanelShare: 0.42,
} as const;

/**
 * A phone on its side: board left, coach right. The same two conditions are
 * the media query in styles/side-layout.css, so change them together.
 */
export function isSideLayout(width: number, height: number): boolean {
  if (width < STILL_BOARD_LAYOUT.phoneBreakpoint) return width >= 560 && width > height;
  return width <= 1023 && height <= 500;
}

export interface StillBoardInput {
  viewportWidth: number;
  viewportHeight: number;
  /** Width of the board column; used on phones, where it is the whole window. */
  columnWidth: number;
  /** Distance from the top of the window to the top of the Play workspace. */
  workspaceTop: number;
  showEvalBar: boolean;
}

export function panelWidthFor(viewportWidth: number): number {
  const L = STILL_BOARD_LAYOUT;
  return viewportWidth <= L.panelNarrowAtPx ? L.panelNarrowPx : L.panelWidePx;
}

/**
 * Board size from window size and fixed reserved space only. Nothing inside
 * the page (coach text, warnings, captured pieces) can change it.
 */
export function computeStillBoardSize(input: StillBoardInput): number {
  const L = STILL_BOARD_LAYOUT;
  const top = Math.max(0, input.workspaceTop);

  if (isSideLayout(input.viewportWidth, input.viewportHeight)) {
    const pad = L.sidePadPx * 2;
    const panel = Math.max(L.sidePanelMinPx, input.viewportWidth * L.sidePanelShare);
    const availW = input.viewportWidth - pad - panel;
    return Math.floor(Math.max(200, Math.min(availW, input.viewportHeight - top - pad)));
  }

  if (input.viewportWidth < L.phoneBreakpoint) {
    const availW = Math.max(160, input.columnWidth);
    const availH =
      input.viewportHeight -
      top -
      L.phoneStripPx * 2 -
      L.phoneActionBarPx -
      L.phonePanelMinPx;
    return Math.floor(Math.min(availW, Math.max(200, availH)));
  }

  const evalAllowance = input.showEvalBar ? L.evalBarPx : 0;
  const availW =
    input.viewportWidth -
    L.railPx -
    L.padXPx * 2 -
    L.columnGapPx -
    panelWidthFor(input.viewportWidth) -
    evalAllowance;
  const availH =
    input.viewportHeight - top - L.padYPx * 2 - L.stripPx * 2 - L.gapPx * 2;
  return Math.floor(Math.max(240, Math.min(availW, availH)));
}

/**
 * Measures once on mount, then only on window resize or orientation change
 * (and when the eval bar setting changes, which is a user setting). Play can
 * mount or see a resize while it is hidden behind Home; there is nothing to
 * measure then, so it measures at the moment it is shown.
 */
export function useStillBoardSize(
  workspaceRef: RefObject<HTMLElement | null>,
  showEvalBar: boolean,
): number {
  const [size, setSize] = useState(480);

  useLayoutEffect(() => {
    const measure = () => {
      const workspace = workspaceRef.current;
      if (!workspace) return;
      if (workspace.clientWidth === 0) return;
      const rect = workspace.getBoundingClientRect();
      const next = computeStillBoardSize({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        columnWidth: workspace.clientWidth,
        workspaceTop: rect.top,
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

    let shown = (workspaceRef.current?.clientWidth ?? 0) > 0;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            const wasShown = shown;
            shown = entry.contentRect.width > 0;
            // Before the browser paints, so the wrong size is never seen.
            if (shown && !wasShown) flushSync(measure);
          });
    if (workspaceRef.current) observer?.observe(workspaceRef.current);

    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [workspaceRef, showEvalBar]);

  return size;
}
