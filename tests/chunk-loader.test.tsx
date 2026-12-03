import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Suspense } from 'react';
import type { ComponentType } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  CHUNK_RELOAD_KEY,
  ChunkLoadError,
  clearReloadGuard,
  loadChunk,
  reloadOnce,
} from '../src/core/chunks';
import type { ChunkEnv } from '../src/core/chunks';
import { SceneBoundary } from '../src/ui/three/SceneBoundary';
import { hasDefaultComponent, safeLazy } from '../src/ui/three/safe-lazy';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** An in-memory stand-in for sessionStorage and location.reload. */
function makeEnv(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const reload = vi.fn();
  const env: ChunkEnv = {
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    },
    reload,
  };
  return { env, reload, data };
}

const never = (promise: Promise<unknown>): Promise<'pending' | 'settled'> =>
  Promise.race([promise.then(() => 'settled' as const, () => 'settled' as const), new Promise<'pending'>((r) => setTimeout(() => r('pending'), 30))]);

describe('loadChunk', () => {
  it('returns a valid module and clears the reload flag', async () => {
    const { env, reload, data } = makeEnv({ [CHUNK_RELOAD_KEY]: '1' });
    const module = { default: () => null };
    await expect(loadChunk(async () => module, hasDefaultComponent, env)).resolves.toBe(module);
    expect(reload).not.toHaveBeenCalled();
    expect(data.has(CHUNK_RELOAD_KEY)).toBe(false);
  });

  it('reloads the page ONCE when the import rejects, and never settles while the page reloads', async () => {
    const { env, reload, data } = makeEnv();
    const pending = loadChunk(() => Promise.reject(new Error('Failed to fetch dynamically imported module')), hasDefaultComponent, env);
    expect(await never(pending)).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(data.get(CHUNK_RELOAD_KEY)).toBe('1');
  });

  it('reloads when the module has no default export', async () => {
    const { env, reload } = makeEnv();
    const pending = loadChunk(async () => ({ other: 1 }), hasDefaultComponent, env);
    expect(await never(pending)).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads when the import resolves to undefined (a swallowed preload error)', async () => {
    const { env, reload } = makeEnv();
    const pending = loadChunk(async () => undefined as never, hasDefaultComponent, env);
    expect(await never(pending)).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads when the importer throws synchronously', async () => {
    const { env, reload } = makeEnv();
    const pending = loadChunk(() => {
      throw new Error('boom');
    }, hasDefaultComponent, env);
    expect(await never(pending)).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does NOT reload a second time: it throws a ChunkLoadError so the caller can show a fallback', async () => {
    const { env, reload } = makeEnv({ [CHUNK_RELOAD_KEY]: '1' });
    const failure = new Error('gone');
    const error = await loadChunk(() => Promise.reject(failure), hasDefaultComponent, env).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChunkLoadError);
    expect((error as ChunkLoadError).cause).toBe(failure);
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads when the guard cannot be stored, to avoid a reload loop', async () => {
    const reload = vi.fn();
    await expect(
      loadChunk(() => Promise.reject(new Error('gone')), hasDefaultComponent, { storage: null, reload }),
    ).rejects.toBeInstanceOf(ChunkLoadError);
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads when storage throws', async () => {
    const reload = vi.fn();
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    await expect(
      loadChunk(() => Promise.reject(new Error('gone')), hasDefaultComponent, { storage, reload }),
    ).rejects.toBeInstanceOf(ChunkLoadError);
    expect(reload).not.toHaveBeenCalled();
  });

  it('may reload again for a later deploy once a chunk has loaded successfully', async () => {
    const { env, reload } = makeEnv();
    // First deploy: one reload.
    expect(await never(loadChunk(() => Promise.reject(new Error('gone')), hasDefaultComponent, env))).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(1);
    // The new page loads its chunk fine, which clears the guard.
    await loadChunk(async () => ({ default: () => null }), hasDefaultComponent, env);
    // A later deploy in the same tab session can reload once more.
    expect(await never(loadChunk(() => Promise.reject(new Error('gone again')), hasDefaultComponent, env))).toBe('pending');
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe('reloadOnce', () => {
  it('reloads the first time and refuses the second; clearReloadGuard re-arms it', () => {
    const { env, reload } = makeEnv();
    expect(reloadOnce(env)).toBe(true);
    expect(reloadOnce(env)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    clearReloadGuard(env);
    expect(reloadOnce(env)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe('hasDefaultComponent', () => {
  it('accepts function components and memo or forwardRef objects, and rejects anything else', () => {
    expect(hasDefaultComponent({ default: () => null })).toBe(true);
    expect(hasDefaultComponent({ default: { $$typeof: Symbol.for('react.memo') } })).toBe(true);
    expect(hasDefaultComponent({})).toBe(false);
    expect(hasDefaultComponent({ default: undefined })).toBe(false);
    expect(hasDefaultComponent({ default: null })).toBe(false);
    expect(hasDefaultComponent({ default: 'nope' })).toBe(false);
    expect(hasDefaultComponent(undefined)).toBe(false);
  });
});

describe('safeLazy', () => {
  let container: HTMLDivElement;
  let root: Root;
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const Fallback = () => <span>still picture</span>;
  const renderLazy = async (Lazy: ReturnType<typeof safeLazy>) => {
    await act(async () => root.render(<Suspense fallback={<span>loading</span>}><Lazy /></Suspense>));
    await flush();
  };

  it('renders the real component when the chunk loads', async () => {
    const { env } = makeEnv();
    const Lazy = safeLazy(async () => ({ default: () => <span>real scene</span> }), Fallback, env);
    await renderLazy(Lazy);
    expect(container.textContent).toBe('real scene');
  });

  it('reloads once and keeps showing the loading fallback while the page reloads (no crash)', async () => {
    const { env, reload } = makeEnv();
    const Lazy = safeLazy<object>(() => Promise.reject(new Error('404 chunk')), Fallback, env);
    await renderLazy(Lazy);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('loading');
  });

  it('renders the static fallback instead of crashing when it already reloaded once', async () => {
    const { env, reload } = makeEnv({ [CHUNK_RELOAD_KEY]: '1' });
    const Lazy = safeLazy<object>(() => Promise.reject(new Error('404 chunk')), Fallback, env);
    await renderLazy(Lazy);
    expect(reload).not.toHaveBeenCalled();
    expect(container.textContent).toBe('still picture');
  });

  it('treats a module with no default export like a missing chunk (the reported "reading default" crash)', async () => {
    const { env } = makeEnv({ [CHUNK_RELOAD_KEY]: '1' });
    const Lazy = safeLazy<object>(async () => ({}) as unknown as { default: ComponentType }, Fallback, env);
    await renderLazy(Lazy);
    expect(container.textContent).toBe('still picture');
  });

  it('treats an import that resolves to undefined like a missing chunk', async () => {
    const { env } = makeEnv({ [CHUNK_RELOAD_KEY]: '1' });
    const Lazy = safeLazy<object>(async () => undefined as unknown as { default: ComponentType }, Fallback, env);
    await renderLazy(Lazy);
    expect(container.textContent).toBe('still picture');
  });
});

describe('SceneBoundary', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  function Broken(): never {
    throw new TypeError("Cannot read properties of undefined (reading 'default')");
  }

  it('shows the static fallback and reports the error when a scene throws while rendering', async () => {
    const onError = vi.fn();
    await act(async () =>
      root.render(
        <SceneBoundary fallback={<span>still picture</span>} onError={onError}>
          <Broken />
        </SceneBoundary>,
      ),
    );
    expect(container.textContent).toBe('still picture');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('renders its children when nothing goes wrong', async () => {
    await act(async () =>
      root.render(
        <SceneBoundary fallback={<span>still picture</span>}>
          <span>scene</span>
        </SceneBoundary>,
      ),
    );
    expect(container.textContent).toBe('scene');
  });
});
