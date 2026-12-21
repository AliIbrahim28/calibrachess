import { expect, it } from 'vitest';
import { isLoadError, mayReloadForUpdate } from './loadError';

it('knows a missing code file from other errors', () => {
  expect(isLoadError(new TypeError('Failed to fetch dynamically imported module: /a.js'))).toBe(true);
  expect(isLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
  expect(isLoadError(new TypeError('error loading dynamically imported module'))).toBe(true);
  expect(isLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
});

it('reloads by itself at most once a minute', () => {
  expect(mayReloadForUpdate(null, 1_000_000)).toBe(true);
  expect(mayReloadForUpdate('990000', 1_000_000)).toBe(false);
  expect(mayReloadForUpdate('900000', 1_000_000)).toBe(true);
});
