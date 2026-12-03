/**
 * Safe loading of code-split chunks.
 *
 * After a new deploy, a browser tab that still runs the old version asks for chunk files (for example
 * `DiscScene-abc123.js`) that no longer exist on the server. The import then rejects, or resolves to
 * something without the expected exports, and the app crashes. `loadChunk` handles both: it reloads the page
 * ONCE so the new version loads, and if that has already happened it throws a `ChunkLoadError` so the caller
 * can show a fallback instead of crashing.
 */

/** sessionStorage key that remembers that this tab already reloaded because of a missing chunk. */
export const CHUNK_RELOAD_KEY = 'ghost-chunk-reload';

/** Everything the loader needs from the browser; injectable so it can be tested. */
export interface ChunkEnv {
  /** Where the "already reloaded" flag lives. `null` when storage is unavailable (private mode, workers). */
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  reload: () => void;
}

/** Thrown when a chunk cannot be loaded and the page has already reloaded once. */
export class ChunkLoadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ChunkLoadError';
  }
}

/** The real browser environment. In a Web Worker there is no page to reload, so reloading is never attempted. */
export function browserChunkEnv(): ChunkEnv {
  if (typeof window === 'undefined') return { storage: null, reload: () => undefined };
  let storage: ChunkEnv['storage'] = null;
  try {
    storage = window.sessionStorage;
  } catch {
    // Access to storage can throw (blocked cookies); without it we cannot guard against a reload loop.
  }
  return { storage, reload: () => window.location.reload() };
}

/**
 * Reloads the page once per tab session. Returns true if a reload was started, false if one already happened
 * (or the guard cannot be stored, in which case reloading could loop forever).
 */
export function reloadOnce(env: ChunkEnv = browserChunkEnv()): boolean {
  const { storage } = env;
  if (!storage) return false;
  try {
    if (storage.getItem(CHUNK_RELOAD_KEY) !== null) return false;
    storage.setItem(CHUNK_RELOAD_KEY, '1');
  } catch {
    return false;
  }
  env.reload();
  return true;
}

/** Forgets the reload flag, so a later deploy in the same tab session may reload again. */
export function clearReloadGuard(env: ChunkEnv = browserChunkEnv()): void {
  try {
    env.storage?.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * Loads a chunk with `importer` and checks it with `isValid`.
 * - Success: clears the reload flag and returns the module.
 * - The import rejects, or the module is missing or invalid: reloads the page once and returns a promise that
 *   never settles (the page is going away).
 * - The page already reloaded once: rejects with a `ChunkLoadError`.
 */
export async function loadChunk<T>(
  importer: () => Promise<T>,
  isValid: (module: T | undefined) => boolean,
  env: ChunkEnv = browserChunkEnv(),
): Promise<T> {
  let failure: unknown;
  try {
    const module = await importer();
    if (isValid(module)) {
      clearReloadGuard(env);
      return module;
    }
    failure = new Error('The loaded chunk is missing the expected exports.');
  } catch (error) {
    failure = error;
  }
  if (reloadOnce(env)) return new Promise<never>(() => undefined);
  throw new ChunkLoadError('A part of the app could not be loaded. Reload the page to get the latest version.', {
    cause: failure,
  });
}
