import { createElement, Fragment } from 'react';
import { describe, expect, it } from 'vitest';
import { edgeIndex, matchIndex, readOptions, stepIndex } from './selectModel';

const opt = (value: string, label: string, disabled = false) =>
  createElement('option', { key: value, value, disabled }, label);

describe('readOptions', () => {
  it('reads options from arrays, fragments and optgroups', () => {
    const children = [
      opt('', 'None'),
      createElement(Fragment, { key: 'f' }, opt('a', 'Alpha'), opt('b', 'Beta', true)),
      createElement('optgroup', { key: 'g', label: 'G' }, opt('c', 'Gamma')),
      null,
      false,
    ];
    expect(readOptions(children)).toEqual([
      { value: '', label: 'None', disabled: false },
      { value: 'a', label: 'Alpha', disabled: false },
      { value: 'b', label: 'Beta', disabled: true },
      { value: 'c', label: 'Gamma', disabled: false },
    ]);
  });

  it('uses the label as the value when none is given and joins text parts', () => {
    const o = createElement('option', null, 'Level ', 3);
    expect(readOptions(o)).toEqual([{ value: 'Level 3', label: 'Level 3', disabled: false }]);
  });
});

describe('keyboard helpers', () => {
  const options = readOptions([opt('a', 'Apple'), opt('b', 'Banana', true), opt('c', 'Cherry'), opt('d', 'Cranberry')]);

  it('steps over disabled options and stops at the ends', () => {
    expect(stepIndex(options, 0, 1)).toBe(2);
    expect(stepIndex(options, 2, -1)).toBe(0);
    expect(stepIndex(options, 3, 1)).toBe(3);
    expect(stepIndex(options, 0, -1)).toBe(0);
  });

  it('finds the first and last enabled options', () => {
    expect(edgeIndex(options, 'first')).toBe(0);
    expect(edgeIndex(options, 'last')).toBe(3);
    expect(edgeIndex([], 'first')).toBe(-1);
  });

  it('matches typed letters, cycling from the current option', () => {
    expect(matchIndex(options, 'c', 0)).toBe(2);
    expect(matchIndex(options, 'c', 2)).toBe(3);
    expect(matchIndex(options, 'cr', 0)).toBe(3);
    expect(matchIndex(options, 'b', 0)).toBe(0);
  });
});
