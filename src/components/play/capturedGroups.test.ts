import { describe, expect, it } from 'vitest';
import { capturedLabel, groupCaptured } from './capturedGroups';

describe('groupCaptured', () => {
  it('groups by type, most valuable first', () => {
    expect(groupCaptured(['p', 'n', 'p', 'q', 'p'])).toEqual([
      { piece: 'q', count: 1 },
      { piece: 'n', count: 1 },
      { piece: 'p', count: 3 },
    ]);
  });

  it('holds at most five groups for a full set of captures', () => {
    const all = ['q', 'r', 'r', 'b', 'b', 'n', 'n', 'p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'] as const;
    expect(groupCaptured(all)).toHaveLength(5);
  });

  it('is empty with no captures', () => {
    expect(groupCaptured([])).toEqual([]);
  });
});

describe('capturedLabel', () => {
  it('names single pieces and counts the rest', () => {
    expect(capturedLabel(groupCaptured(['q', 'p', 'p']))).toBe('Captured: queen, 2 pawns');
    expect(capturedLabel([])).toBe('No captures yet');
  });
});
