import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A stale WebLLM chunk: the module resolves but has none of the expected exports.
vi.mock('@mlc-ai/web-llm', () => ({}));

import { CHUNK_RELOAD_KEY, ChunkLoadError } from '../src/core/chunks';
import { MODEL_ID_F32, MODEL_LOADED_KEY_PREFIX, isModelCached } from '../src/core/llm';

const settled = (promise: Promise<unknown>): Promise<'pending' | 'settled'> =>
  Promise.race([
    promise.then(() => 'settled' as const, () => 'settled' as const),
    new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 30)),
  ]);

describe('WebLLM chunk loading', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    // The model counts as downloaded, so isModelCached goes on to load the WebLLM chunk.
    localStorage.setItem(MODEL_LOADED_KEY_PREFIX + MODEL_ID_F32, '1');
    // jsdom cannot navigate; it reports location.reload() as "not implemented".
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reloads the page once (and records it) when the WebLLM chunk is unusable', async () => {
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
    const result = await settled(isModelCached());
    expect(result).toBe('pending'); // the page is reloading, so the call never settles
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBe('1');
  });

  it('fails with a ChunkLoadError instead of reloading again when it already reloaded', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
    await expect(isModelCached()).rejects.toBeInstanceOf(ChunkLoadError);
  });

  it('does not touch WebLLM at all when no model was ever downloaded here', async () => {
    localStorage.clear();
    await expect(isModelCached()).resolves.toBe(false);
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
  });
});
