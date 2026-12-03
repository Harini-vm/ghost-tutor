import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ create: vi.fn(), has: vi.fn() }));
vi.mock('@mlc-ai/web-llm', () => ({
  CreateWebWorkerMLCEngine: mocks.create,
  hasModelInCache: mocks.has,
}));

import {
  GPU_OUT_OF_MEMORY,
  LIGHT_MODEL_ID_F32,
  LIGHT_MODE_KEY,
  MODEL_ID_F32,
  createWebLlmBackend,
  isDeviceLostError,
  selectLightModelId,
  LIGHT_MODEL_ID_F16,
  MODEL_LOADED_KEY_PREFIX,
  isModelCached,
} from '../src/core/llm';

const prompt = { system: 's', user: 'u' };

interface FakeEngine {
  unload: ReturnType<typeof vi.fn>;
  interruptGenerate: ReturnType<typeof vi.fn>;
  chat: { completions: { create: ReturnType<typeof vi.fn> } };
}

/** An engine whose request yields `tokens`, then throws `failure` if given. */
function fakeEngine(tokens: string[], failure?: Error): FakeEngine {
  return {
    unload: vi.fn(async () => undefined),
    interruptGenerate: vi.fn(async () => undefined),
    chat: {
      completions: {
        create: vi.fn(async () => {
          if (failure && tokens.length === 0) throw failure;
          return (async function* () {
            for (const t of tokens) yield { choices: [{ delta: { content: t } }] };
            if (failure) throw failure;
          })();
        }),
      },
    },
  };
}

function fakeWorker(): Worker & { terminate: ReturnType<typeof vi.fn> } {
  return { terminate: vi.fn() } as unknown as Worker & { terminate: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  mocks.create.mockReset();
  mocks.has.mockReset();
  mocks.has.mockResolvedValue(true);
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('model selection', () => {
  it('picks the light model by shader-f16', () => {
    expect(selectLightModelId(true)).toBe(LIGHT_MODEL_ID_F16);
    expect(selectLightModelId(false)).toBe(LIGHT_MODEL_ID_F32);
  });
});

describe('isDeviceLostError', () => {
  it.each(['ModelNotLoadedError: x', 'Object has already been disposed', 'Device was lost'])(
    'recognises %s',
    (message) => {
      expect(isDeviceLostError(new Error(message))).toBe(true);
    },
  );
  it('ignores other errors', () => {
    expect(isDeviceLostError(new Error('network down'))).toBe(false);
  });
});

describe('createWebLlmBackend recovery', () => {
  it.each(['ModelNotLoadedError', 'Object has already been disposed', 'Device was lost'])(
    'retries once on the light model after "%s"',
    async (message) => {
      const bad = fakeEngine([], new Error(message));
      const good = fakeEngine(['Hel', 'lo']);
      mocks.create.mockResolvedValueOnce(bad).mockResolvedValueOnce(good);
      const workers = [fakeWorker(), fakeWorker()];
      const backend = createWebLlmBackend(() => workers.shift() as Worker);
      const first = workers[0];

      await backend.init(() => undefined);
      const tokens: string[] = [];
      await backend.generate(prompt, { onToken: (t) => tokens.push(t) });

      expect(tokens).toEqual(['Hel', 'lo']);
      expect(mocks.create).toHaveBeenCalledTimes(2);
      expect(mocks.create.mock.calls[0]?.[1]).toBe(MODEL_ID_F32);
      expect(mocks.create.mock.calls[1]?.[1]).toBe(LIGHT_MODEL_ID_F32);
      expect(bad.unload).toHaveBeenCalledTimes(1);
      expect(first?.terminate).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(LIGHT_MODE_KEY)).not.toBeNull();
      expect(backend.isLightMode?.()).toBe(true);
    },
  );

  it('keeps using the light model for later questions without reloading', async () => {
    mocks.create
      .mockResolvedValueOnce(fakeEngine([], new Error('Device was lost')))
      .mockResolvedValueOnce(fakeEngine(['a']));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    await backend.generate(prompt, { onToken: () => undefined });
    await backend.generate(prompt, { onToken: () => undefined });
    expect(mocks.create).toHaveBeenCalledTimes(2);
  });

  it('throws GPU_OUT_OF_MEMORY when the retry also fails, and does not remember light mode', async () => {
    mocks.create
      .mockResolvedValueOnce(fakeEngine([], new Error('Device was lost')))
      .mockResolvedValueOnce(fakeEngine([], new Error('Device was lost')));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    await expect(backend.generate(prompt, { onToken: () => undefined })).rejects.toThrow(
      GPU_OUT_OF_MEMORY,
    );
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(LIGHT_MODE_KEY)).toBeNull();
  });

  it('throws GPU_OUT_OF_MEMORY when the light model fails to load', async () => {
    mocks.create
      .mockResolvedValueOnce(fakeEngine([], new Error('Device was lost')))
      .mockRejectedValueOnce(new Error('Device was lost'));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    await expect(backend.generate(prompt, { onToken: () => undefined })).rejects.toThrow(
      GPU_OUT_OF_MEMORY,
    );
  });

  it('does not retry for unrelated errors', async () => {
    mocks.create.mockResolvedValueOnce(fakeEngine([], new Error('boom')));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    await expect(backend.generate(prompt, { onToken: () => undefined })).rejects.toThrow('boom');
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('does not retry after tokens were already shown, but remembers light mode', async () => {
    mocks.create.mockResolvedValueOnce(fakeEngine(['partial'], new Error('Device was lost')));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    const tokens: string[] = [];
    await expect(
      backend.generate(prompt, { onToken: (t) => tokens.push(t) }),
    ).rejects.toThrow('Device was lost');
    expect(tokens).toEqual(['partial']);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LIGHT_MODE_KEY)).not.toBeNull();
  });

  it('loads the light model directly when light mode is remembered', async () => {
    localStorage.setItem(LIGHT_MODE_KEY, '1');
    mocks.create.mockResolvedValueOnce(fakeEngine(['x']));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    expect(mocks.create.mock.calls[0]?.[1]).toBe(LIGHT_MODEL_ID_F32);
    expect(backend.isLightMode?.()).toBe(true);
  });
});

describe('isModelCached', () => {
  it('answers false without asking WebLLM when no model was ever loaded on this device', async () => {
    expect(await isModelCached()).toBe(false);
    expect(mocks.has).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('asks WebLLM only after a model finished loading here', async () => {
    mocks.create.mockResolvedValueOnce(fakeEngine(['x']));
    const backend = createWebLlmBackend(() => fakeWorker());
    await backend.init(() => undefined);
    expect(localStorage.getItem(MODEL_LOADED_KEY_PREFIX + MODEL_ID_F32)).not.toBeNull();

    expect(await isModelCached()).toBe(true);
    expect(mocks.has).toHaveBeenCalledWith(MODEL_ID_F32);

    mocks.has.mockResolvedValue(false); // the browser evicted the files
    expect(await isModelCached()).toBe(false);
  });
});
