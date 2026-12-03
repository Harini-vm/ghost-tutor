import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import { loadChunk } from '../../core/chunks';
import type { ChunkEnv } from '../../core/chunks';

/** True when the loaded module has a usable default export (a component function, or a memo/forwardRef object). */
export function hasDefaultComponent(module: unknown): boolean {
  const component = (module as { default?: unknown } | null | undefined)?.default;
  return typeof component === 'function' || (typeof component === 'object' && component !== null);
}

/**
 * `React.lazy` that survives a stale deploy. If the chunk is missing or has no default export, the page
 * reloads once so the new version loads (the Suspense fallback shows meanwhile). If it already reloaded,
 * `Fallback` renders instead of crashing the app.
 */
export function safeLazy<P extends object>(
  importer: () => Promise<{ default: ComponentType<P> }>,
  Fallback: ComponentType<P>,
  env?: ChunkEnv,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    loadChunk(importer, hasDefaultComponent, env).catch((): { default: ComponentType<P> } => ({
      default: Fallback,
    })),
  );
}
