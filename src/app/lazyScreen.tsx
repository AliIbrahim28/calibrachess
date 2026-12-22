import { lazy, useState, type ComponentType } from 'react';
import { loadedScreen, loadScreen, type ModuleOf, type ScreenLoaderKey } from './screenLoaders';

/**
 * Like React.lazy, but when the screen's code is already loaded (from the
 * idle or hover preload) it renders the component directly, with no Suspense
 * round trip. The choice is made once per mount, so a screen never swaps
 * component type (and loses state) while it is open.
 */
export function lazyScreen<K extends ScreenLoaderKey, P extends object>(
  key: K,
  pick: (mod: ModuleOf<K>) => ComponentType<P>,
): ComponentType<P> {
  const Lazy = lazy(() => loadScreen(key).then((mod) => ({ default: pick(mod) })));
  function Screen(props: P) {
    const [Component] = useState<ComponentType<P>>(() => {
      const mod = loadedScreen(key);
      return mod ? pick(mod) : Lazy;
    });
    return <Component {...props} />;
  }
  Screen.displayName = `LazyScreen(${key})`;
  return Screen;
}
