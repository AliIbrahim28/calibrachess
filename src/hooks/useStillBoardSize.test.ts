import { describe, expect, it } from 'vitest';
import { computeStillBoardSize } from './useStillBoardSize';

describe('computeStillBoardSize', () => {
  it('fits the desktop board to the window height minus fixed space', () => {
    // 900 - 60 top - (48*2 + 40 + 24 + 12) = 668
    expect(
      computeStillBoardSize({
        viewportWidth: 1440,
        viewportHeight: 900,
        columnWidth: 1000,
        columnTop: 60,
        showEvalBar: true,
      }),
    ).toBe(668);
  });

  it('is limited by column width, minus the eval bar', () => {
    expect(
      computeStillBoardSize({
        viewportWidth: 1000,
        viewportHeight: 1200,
        columnWidth: 500,
        columnTop: 60,
        showEvalBar: true,
      }),
    ).toBe(466);
  });

  it('uses only window size on phones', () => {
    const a = computeStillBoardSize({
      viewportWidth: 390,
      viewportHeight: 844,
      columnWidth: 374,
      columnTop: 50,
      showEvalBar: false,
    });
    expect(a).toBe(312);
  });

  it('never goes below a usable size', () => {
    expect(
      computeStillBoardSize({
        viewportWidth: 1200,
        viewportHeight: 200,
        columnWidth: 800,
        columnTop: 60,
        showEvalBar: false,
      }),
    ).toBe(240);
  });
});
