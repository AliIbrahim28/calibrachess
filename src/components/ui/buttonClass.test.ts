import { describe, expect, it } from 'vitest';
import { buttonClassName } from './buttonClass';

describe('buttonClassName', () => {
  it('uses the plain key for secondary buttons', () => {
    expect(buttonClassName()).toBe('btn');
  });
  it('adds variant, size, active and extra classes', () => {
    expect(buttonClassName('primary', 'sm', true, 'x')).toBe('btn btn--primary btn--sm btn--active x');
    expect(buttonClassName('link')).toBe('btn btn--link');
  });
});
