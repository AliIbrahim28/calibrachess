import { describe, expect, it } from 'vitest';
import sideLayoutCss from '../styles/side-layout.css?raw';
import { computeStillBoardSize, isSideLayout, panelWidthFor } from './useStillBoardSize';

describe('computeStillBoardSize', () => {
  it('fits the desktop board to the window height like the mockup (100vh - 160)', () => {
    expect(
      computeStillBoardSize({
        viewportWidth: 1440,
        viewportHeight: 900,
        columnWidth: 900,
        workspaceTop: 0,
        showEvalBar: true,
      }),
    ).toBe(740);
  });

  it('is limited by width at 1024, with the narrow panel and the eval bar', () => {
    // 1024 - 76 rail - 64 padding - 32 gap - 340 panel - 34 eval bar = 478
    expect(panelWidthFor(1024)).toBe(340);
    expect(panelWidthFor(1440)).toBe(420);
    expect(
      computeStillBoardSize({
        viewportWidth: 1024,
        viewportHeight: 768,
        columnWidth: 600,
        workspaceTop: 0,
        showEvalBar: true,
      }),
    ).toBe(478);
  });

  it('does not depend on the measured column width on wide windows', () => {
    const base = {
      viewportWidth: 1440,
      viewportHeight: 900,
      workspaceTop: 0,
      showEvalBar: false,
    };
    expect(computeStillBoardSize({ ...base, columnWidth: 300 })).toBe(
      computeStillBoardSize({ ...base, columnWidth: 1200 }),
    );
  });

  it('makes the phone board the full window width', () => {
    expect(
      computeStillBoardSize({
        viewportWidth: 390,
        viewportHeight: 844,
        columnWidth: 390,
        workspaceTop: 48,
        showEvalBar: true,
      }),
    ).toBe(390);
  });

  it('keeps room for the coach panel on short phones', () => {
    // 667 - 48 top bar - 88 strips - 60 action bar - 200 panel = 271
    expect(
      computeStillBoardSize({
        viewportWidth: 375,
        viewportHeight: 667,
        columnWidth: 375,
        workspaceTop: 48,
        showEvalBar: false,
      }),
    ).toBe(271);
  });

  it('gives the board the full height on a phone on its side', () => {
    const onItsSide = (viewportWidth: number, viewportHeight: number) =>
      computeStillBoardSize({
        viewportWidth,
        viewportHeight,
        columnWidth: viewportWidth,
        workspaceTop: 0,
        showEvalBar: true,
      });
    expect(onItsSide(844, 390)).toBe(374);
    expect(onItsSide(932, 430)).toBe(414);
    // Nearly square windows leave the coach 42% of the width.
    expect(onItsSide(800, 600)).toBe(448);
    // The smallest phones keep 288px for the coach.
    expect(onItsSide(568, 320)).toBe(264);
  });

  it('never goes below a usable size', () => {
    expect(
      computeStillBoardSize({
        viewportWidth: 1200,
        viewportHeight: 200,
        columnWidth: 800,
        workspaceTop: 0,
        showEvalBar: false,
      }),
    ).toBe(240);
  });
});

describe('isSideLayout', () => {
  it('is for phones on their side, not for upright phones or laptops', () => {
    expect(isSideLayout(844, 390)).toBe(true);
    expect(isSideLayout(932, 430)).toBe(true);
    expect(isSideLayout(390, 844)).toBe(false);
    // An upright phone with its keyboard open is wider than it is tall.
    expect(isSideLayout(390, 380)).toBe(false);
    expect(isSideLayout(1440, 480)).toBe(false);
    expect(isSideLayout(1000, 700)).toBe(false);
  });

  it('uses the same numbers as the stylesheet', () => {
    expect(sideLayoutCss).toContain(
      '(min-width: 560px) and (max-width: 899px) and (orientation: landscape)',
    );
    expect(sideLayoutCss).toContain('(min-width: 900px) and (max-width: 1023px) and (max-height: 500px)');
  });
});
