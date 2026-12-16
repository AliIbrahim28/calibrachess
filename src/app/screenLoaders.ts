/**
 * One place for every lazily loaded screen. App builds its lazy screens from
 * these, and the preloader calls the same functions early. Each loader keeps
 * the module once it arrives, so a screen opened after preloading renders
 * straight away instead of going through Suspense (which would show the
 * fallback and then hold the reveal for React's ~300ms throttle).
 */
const importers = {
  watch: () => import('../screens/WatchScreen'),
  watchSetup: () => import('../screens/WatchSetupScreen'),
  review: () => import('../components/ReviewScreen'),
  import: () => import('../screens/ImportScreen'),
  puzzleHome: () => import('../screens/PuzzleHomeScreen'),
  puzzle: () => import('../screens/PuzzleScreen'),
  settings: () => import('../screens/SettingsScreen'),
  reviewEmpty: () => import('../screens/ReviewEmptyScreen'),
  editor: () => import('../screens/EditorScreen'),
  sandbox: () => import('../screens/SandboxScreen'),
};

export type ScreenLoaderKey = keyof typeof importers;
export type ModuleOf<K extends ScreenLoaderKey> = Awaited<ReturnType<(typeof importers)[K]>>;

const loaded = new Map<ScreenLoaderKey, unknown>();

export function loadScreen<K extends ScreenLoaderKey>(key: K): Promise<ModuleOf<K>> {
  return (importers[key]() as Promise<ModuleOf<K>>).then((mod) => {
    loaded.set(key, mod);
    return mod;
  });
}

/** The module if it has already arrived, else undefined. */
export function loadedScreen<K extends ScreenLoaderKey>(key: K): ModuleOf<K> | undefined {
  return loaded.get(key) as ModuleOf<K> | undefined;
}

export const screenLoaders = Object.fromEntries(
  (Object.keys(importers) as ScreenLoaderKey[]).map((k) => [k, () => loadScreen(k)]),
) as { [K in ScreenLoaderKey]: () => Promise<ModuleOf<K>> };
