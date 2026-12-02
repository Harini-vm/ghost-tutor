import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  Seance,
  WEBGPU_REQUIRED_TEXT,
  type SeanceStores,
} from '../src/ui/features/seance/Seance';
import type { GenerateOptions, LlmBackend } from '../src/core/llm';
import type { Chunk } from '../src/core/ingest';
import { build } from '../src/core/retrieve';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chunks: Chunk[] = [
  {
    id: 'c1',
    discId: 'd1',
    fileName: 'notes.md',
    pageNumber: 1,
    startOffset: 0,
    text: 'Mitochondria produce energy for the cell.',
  },
];

function makeStores(): SeanceStores & { saveTurn: ReturnType<typeof vi.fn> } {
  return {
    loadDisc: vi.fn(async () => ({ index: build('d1', chunks), chunks })),
    loadHistory: vi.fn(async () => []),
    saveTurn: vi.fn(async () => undefined),
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  delete (navigator as { gpu?: unknown }).gpu;
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('Seance WebGPU gate', () => {
  it('shows the Chrome/Edge message and never starts a model download without navigator.gpu', async () => {
    delete (navigator as { gpu?: unknown }).gpu;
    const init = vi.fn(async () => undefined);
    const backend: LlmBackend = { init, generate: vi.fn(async () => undefined) } as unknown as LlmBackend;
    const isModelCached = vi.fn(async () => false);

    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={makeStores()} isModelCached={isModelCached} />);
    });
    await flush();

    expect(container.textContent).toContain(WEBGPU_REQUIRED_TEXT);
    expect(WEBGPU_REQUIRED_TEXT).toMatch(/Chrome or Edge on a desktop/);
    expect(container.textContent).not.toContain('Summon the ghost');
    expect(container.querySelector('form')).toBeNull();
    expect(init).not.toHaveBeenCalled();
    expect(isModelCached).not.toHaveBeenCalled();
  });
});

describe('Seance Stop', () => {
  it('keeps the partial answer on Stop and saves it with saveTurn', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const stores = makeStores();
    const tokens = ['Mito', 'chondria ', 'make ', 'energy'];
    const partial = tokens.join('');

    const backend: LlmBackend = {
      init: vi.fn(async () => undefined),
      generate: vi.fn(
        (_prompt: unknown, opts: GenerateOptions) =>
          new Promise<void>((resolve) => {
            for (const t of tokens) opts.onToken(t);
            opts.signal?.addEventListener('abort', () => resolve());
          }),
      ),
    } as unknown as LlmBackend;

    await act(async () => {
      root.render(
        <Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => true} />,
      );
    });
    await flush();

    const input = container.querySelector('input') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'mitochondria energy');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    const stop = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Stop');
    expect(stop).toBeDefined();
    expect(stores.saveTurn).not.toHaveBeenCalled();
    expect(container.textContent).toContain(partial);

    await act(async () => {
      stop!.click();
    });
    await flush();

    expect(container.textContent).toContain(partial);
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Stop')).toBe(false);
    expect(stores.saveTurn).toHaveBeenCalledTimes(1);
    expect(stores.saveTurn.mock.calls[0]?.[0]).toMatchObject({
      discId: 'd1',
      question: 'mitochondria energy',
      answer: partial,
    });
    const answers = [...container.querySelectorAll('ol p')].filter((p) => p.textContent === partial);
    expect(answers.length).toBe(1);
  });
});
