import { describe, expect, it } from 'vitest';
import { computeStillBoardSize, panelWidthFor } from './useStillBoardSize';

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
    // 1024 - 76 rail - 64 padding - 32 gap - 340 panel - 18 eval bar = 494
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
    ).toBe(494);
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
