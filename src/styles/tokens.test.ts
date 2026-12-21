import { describe, expect, it } from 'vitest';
import type { MoveClass } from '../analysis/types';

const css = Object.values(
  import.meta.glob('./*.css', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >,
).join('\n');
const tokens = Object.values(
  import.meta.glob('./tokens.css', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >,
)[0];
const code = Object.values(
  import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>,
).join('\n');

/** Names given a value anywhere in the CSS, or inline from a component. */
const defined = new Set([
  ...[...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]),
  ...[...code.matchAll(/['"](--[\w-]+)['"]\s*(?:as string)?\]?\s*:/g)].map((m) => m[1]),
]);

function block(start: string): Set<string> {
  const from = tokens.indexOf(start);
  expect(from, start).toBeGreaterThan(-1);
  const body = tokens.slice(from, tokens.indexOf('\n}', from));
  return new Set([...body.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]));
}

describe('design tokens', () => {
  it('has a value for every name the CSS and the components use', () => {
    const used = [...`${css}\n${code}`.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(500);
    expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
  });

  it('has a colour, a wash and a tint for every move class (built by name at runtime)', () => {
    const classes: Record<Exclude<MoveClass, 'book'>, true> = {
      great: true,
      best: true,
      good: true,
      inaccuracy: true,
      mistake: true,
      blunder: true,
    };
    for (const name of Object.keys(classes)) {
      for (const suffix of ['', '-bg', '-tint']) {
        expect(defined.has(`--class-${name}${suffix}`), `--class-${name}${suffix}`).toBe(true);
      }
    }
    expect(defined.has('--class-book')).toBe(true);
  });

  it('gives Night its own value for every Scoresheet colour', () => {
    const paper = block("[data-scheme='light'] {");
    const night = block("[data-scheme='dark'] {");
    expect(paper.size).toBeGreaterThan(50);
    expect([...paper].filter((name) => !night.has(name))).toEqual([]);
    expect([...night].filter((name) => !paper.has(name))).toEqual([]);
  });
});
