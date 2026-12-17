/**
 * Settings that the Batch 3 redesign removed. Their saved values are
 * deleted once; the flag key records that the cleanup ran, so it does no
 * work on later loads. Storage errors are ignored.
 */
export const RETIRED_SETTINGS_FLAG_KEY = 'chess-coach-retired-settings-v1';
export const RETIRED_SETTINGS_VERSION = 1;

export const RETIRED_SETTING_KEYS: readonly string[] = [
  // Review "Arrows" drawer open/closed (P9: the drawer is gone; the moment
  // card shows what each arrow means).
  'chess-coach-review-legend-open-v1',
];

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Returns the keys it removed (empty when the cleanup already ran). */
export function removeRetiredSettings(storage: StorageLike | null | undefined): string[] {
  if (!storage) return [];
  try {
    const flag = Number(storage.getItem(RETIRED_SETTINGS_FLAG_KEY));
    if (Number.isFinite(flag) && flag >= RETIRED_SETTINGS_VERSION) return [];
    const removed: string[] = [];
    for (const key of RETIRED_SETTING_KEYS) {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed.push(key);
      }
    }
    storage.setItem(RETIRED_SETTINGS_FLAG_KEY, String(RETIRED_SETTINGS_VERSION));
    return removed;
  } catch {
    return [];
  }
}
