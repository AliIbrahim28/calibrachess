import { describe, expect, it } from 'vitest';

// UI copy uses no em dashes (Batch 4, bug 4). Comments may still use them.
const sources = import.meta.glob<string>(
  ['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('UI copy', () => {
  it('scans the app sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
  });

  it('contains no em dashes', () => {
    const offenders = Object.entries(sources)
      .filter(([, source]) => stripComments(source).includes('\u2014'))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
