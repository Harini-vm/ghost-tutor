import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  Seance,
  POP_QUIZ_DISABLED_REASON,
  POP_QUIZ_LABEL,
  SUMMON_LABEL,
  SUMMON_NOTE,
  WHISPER_MODE_KEY,
  WHISPER_NOTE,
  type SeanceStores,
} from '../src/ui/features/seance/Seance';
import { GPU_OUT_OF_MEMORY } from '../src/core/llm';
import type { GenerateOptions, LlmBackend } from '../src/core/llm';
import { WHISPER_PREFIX } from '../src/core/retrieve';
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
  localStorage.clear();
  delete (navigator as { gpu?: unknown }).gpu;
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

async function ask(text: string): Promise<void> {
  const input = container.querySelector('input') as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
}

describe('Seance whisper mode', () => {
  it('answers from the notes with citations when WebGPU is missing, without touching the model', async () => {
    delete (navigator as { gpu?: unknown }).gpu;
    const stores = makeStores();
    const init = vi.fn(async () => undefined);
    const generate = vi.fn(async () => undefined);
    const backend = { init, generate } as unknown as LlmBackend;
    const isModelCached = vi.fn(async () => false);
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={isModelCached} />);
    });
    await flush();
    expect(container.textContent).toContain(WHISPER_NOTE);
    expect(container.textContent).not.toContain('Summon the ghost');
    expect(localStorage.getItem(WHISPER_MODE_KEY)).toBeNull();
    await ask('mitochondria energy');
    expect(container.textContent).toContain(`${WHISPER_PREFIX} Mitochondria produce energy for the cell.`);
    expect(container.textContent).toContain('notes.md, p. 1');
    expect(stores.saveTurn).toHaveBeenCalledTimes(1);
    expect(stores.saveTurn.mock.calls[0]?.[0]).toMatchObject({
      discId: 'd1',
      citations: [{ fileName: 'notes.md', pageNumber: 1 }],
    });
    expect(init).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(isModelCached).not.toHaveBeenCalled();
  });

  it('still gives the silent reply first when the notes do not cover the question', async () => {
    delete (navigator as { gpu?: unknown }).gpu;
    const stores = makeStores();
    await act(async () => {
      root.render(<Seance discId="d1" stores={stores} isModelCached={async () => false} />);
    });
    await flush();
    await ask('quantum chromodynamics');
    expect(container.textContent).not.toContain(WHISPER_PREFIX);
    expect(stores.saveTurn.mock.calls[0]?.[0]).toMatchObject({ citations: [] });
  });

  it('falls back to whisper after GPU_OUT_OF_MEMORY and stays in whisper mode', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const stores = makeStores();
    const generate = vi.fn(async () => {
      throw new Error(GPU_OUT_OF_MEMORY);
    });
    const backend = { init: vi.fn(async () => undefined), generate } as unknown as LlmBackend;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => true} />);
    });
    await flush();
    expect(container.textContent).not.toContain(WHISPER_NOTE);
    await ask('mitochondria energy');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(WHISPER_PREFIX);
    expect(container.textContent).toContain(WHISPER_NOTE);
    expect(localStorage.getItem(WHISPER_MODE_KEY)).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(stores.saveTurn).toHaveBeenCalledTimes(1);
    await ask('mitochondria energy');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(stores.saveTurn).toHaveBeenCalledTimes(2);
  });

  it('starts in whisper mode, never calling the LLM, when the flag is already set', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    localStorage.setItem(WHISPER_MODE_KEY, '1');
    const generate = vi.fn(async () => undefined);
    const backend = { init: vi.fn(async () => undefined), generate } as unknown as LlmBackend;
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={makeStores()} isModelCached={async () => true} />);
    });
    await flush();
    expect(container.textContent).toContain(WHISPER_NOTE);
    await ask('mitochondria energy');
    expect(container.textContent).toContain(WHISPER_PREFIX);
    expect(generate).not.toHaveBeenCalled();
  });

  it('also falls back on a raw device-lost error', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const stores = makeStores();
    const backend = {
      init: vi.fn(async () => undefined),
      generate: vi.fn(async () => {
        throw new Error('Device was lost');
      }),
    } as unknown as LlmBackend;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => true} />);
    });
    await flush();
    await ask('mitochondria energy');
    expect(container.textContent).toContain(WHISPER_PREFIX);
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

describe('Seance optional summon', () => {
  const buttonLabels = () => [...container.querySelectorAll('button')].map((b) => b.textContent);

  it('always shows the form and answers in whisper mode until the model is available', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const stores = makeStores();
    const init = vi.fn(async () => undefined);
    const generate = vi.fn(async () => undefined);
    const backend = { init, generate } as unknown as LlmBackend;
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => false} />);
    });
    await flush();

    expect(container.querySelector('form')).not.toBeNull();
    expect(container.textContent).toContain(SUMMON_NOTE);
    expect(SUMMON_NOTE).toBe('Whisper mode — summon the ghost for full AI answers');
    expect(buttonLabels()).toContain('Summon the ghost (~0.9 GB, one-time download)');
    expect(buttonLabels()).toContain(SUMMON_LABEL);

    await ask('mitochondria energy');
    expect(container.textContent).toContain(WHISPER_PREFIX);
    expect(stores.saveTurn).toHaveBeenCalledTimes(1);
    expect(init).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    // A missing download is not a GPU failure, so nothing is remembered.
    expect(localStorage.getItem(WHISPER_MODE_KEY)).toBeNull();
  });

  it('keeps the form usable in whisper mode while downloading, then switches to the full ghost', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    let finishDownload: () => void = () => undefined;
    const init = vi.fn(
      (onProgress: (report: { text: string; progressFraction?: number }) => void) =>
        new Promise<void>((resolve) => {
          onProgress({ text: 'downloading', progressFraction: 0.42 });
          finishDownload = resolve;
        }),
    );
    const generate = vi.fn(async (_prompt: unknown, options: GenerateOptions) => {
      options.onToken('Full ghost answer');
    });
    const backend = { init, generate } as unknown as LlmBackend;
    await act(async () => {
      root.render(
        <Seance discId="d1" backend={backend} stores={makeStores()} isModelCached={async () => false} />,
      );
    });
    await flush();

    await act(async () => {
      [...container.querySelectorAll('button')].find((b) => b.textContent === SUMMON_LABEL)!.click();
    });
    expect(container.textContent).toContain('Installing from disc 1 of 3: 42%');
    expect(container.textContent).toContain(SUMMON_NOTE);
    expect((container.querySelector('input') as HTMLInputElement).disabled).toBe(false);

    await ask('mitochondria energy');
    expect(container.textContent).toContain(WHISPER_PREFIX);
    expect(generate).not.toHaveBeenCalled();

    await act(async () => {
      finishDownload();
    });
    await flush();
    expect(container.textContent).not.toContain(SUMMON_NOTE);
    expect(container.textContent).not.toContain('Installing from disc');

    await ask('mitochondria energy');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Full ghost answer');
  });

  it('shows no summon button and uses the full ghost straight away when the model is cached', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const generate = vi.fn(async (_prompt: unknown, options: GenerateOptions) => {
      options.onToken('Cached answer');
    });
    const backend = { init: vi.fn(async () => undefined), generate } as unknown as LlmBackend;
    await act(async () => {
      root.render(
        <Seance discId="d1" backend={backend} stores={makeStores()} isModelCached={async () => true} />,
      );
    });
    await flush();
    expect(buttonLabels()).not.toContain(SUMMON_LABEL);
    expect(container.textContent).not.toContain(SUMMON_NOTE);
    await ask('mitochondria energy');
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

describe('Seance ghost mood', () => {
  const mood = () => container.querySelector('[data-mood]')?.getAttribute('data-mood');
  const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

  async function openWithoutGpu() {
    delete (navigator as { gpu?: unknown }).gpu;
    await act(async () => {
      root.render(<Seance discId="d1" stores={makeStores()} isModelCached={async () => false} />);
    });
    await flush();
  }

  it('is idle at first, goes silent for 1.5 s on a silent reply, then idle again', async () => {
    await openWithoutGpu();
    expect(mood()).toBe('idle');
    await ask('quantum chromodynamics');
    expect(mood()).toBe('silent');
    await wait(1600);
    expect(mood()).toBe('idle');
  });

  it('is answering for 1.5 s after a whisper answer, then idle again', async () => {
    await openWithoutGpu();
    await ask('mitochondria energy');
    expect(mood()).toBe('answering');
    await wait(1600);
    expect(mood()).toBe('idle');
  });
});

describe('Seance window layout', () => {
  async function openWithoutGpu() {
    delete (navigator as { gpu?: unknown }).gpu;
    await act(async () => {
      root.render(<Seance discId="d1" stores={makeStores()} isModelCached={async () => false} />);
    });
    await flush();
  }

  it('keeps the conversation as the only scrolling area, with the question box, Ask button and note in a separate dock', async () => {
    await openWithoutGpu();
    const list = container.querySelector('ol[aria-label="Conversation"]') as HTMLElement;
    const dock = container.querySelector('input')!.closest('form')!.parentElement as HTMLElement;
    expect(list).not.toBeNull();
    expect(dock.contains(list)).toBe(false);
    expect(dock.querySelector('input')).not.toBeNull();
    expect([...dock.querySelectorAll('button')].some((b) => b.textContent === 'Ask')).toBe(true);
    // The scrolling list can be reached and scrolled with the keyboard.
    expect(list.tabIndex).toBe(0);
  });

  it('scrolls the conversation to the newest turn after each answer', async () => {
    const proto = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'scrollHeight');
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get: () => 1234 });
    try {
      await openWithoutGpu();
      const list = container.querySelector('ol[aria-label="Conversation"]') as HTMLElement;
      list.scrollTop = 0;
      await ask('mitochondria energy');
      expect(list.scrollTop).toBe(1234);
    } finally {
      if (original) Object.defineProperty(proto, 'scrollHeight', original);
      else delete (proto as { scrollHeight?: unknown }).scrollHeight;
    }
  });
});

describe('Seance streamed answers', () => {
  it('shows and saves LLM text with Markdown marks stripped, even when a mark is split across tokens', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const stores = makeStores();
    const tokens = ['**Mito', 'chondria** | makes', ' *', '*energy**', '.'];
    const backend = {
      init: vi.fn(async () => undefined),
      generate: vi.fn(async (_prompt: unknown, options: GenerateOptions) => {
        for (const token of tokens) options.onToken(token);
      }),
    } as unknown as LlmBackend;
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => true} />);
    });
    await flush();
    await ask('mitochondria energy');

    expect(container.textContent).toContain('Mitochondria makes energy.');
    expect(container.textContent).not.toContain('**');
    expect(container.textContent).not.toContain('|');
    expect(stores.saveTurn.mock.calls[0]?.[0]).toMatchObject({ answer: 'Mitochondria makes energy.' });
  });

  it('sends the model a plain-text prompt even when the notes are a Markdown table', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    const tableChunk: Chunk = {
      id: 't1',
      discId: 'd1',
      fileName: 'bio.md',
      pageNumber: 1,
      startOffset: 0,
      text: '| Organelle | Function |\n| --- | --- |\n| **Mitochondria** | Release usable energy |',
    };
    const stores = {
      loadDisc: vi.fn(async () => ({ index: build('d1', [tableChunk]), chunks: [tableChunk] })),
      loadHistory: vi.fn(async () => []),
      saveTurn: vi.fn(async () => undefined),
    };
    const generate = vi.fn<(prompt: unknown) => Promise<void>>(async () => undefined);
    const backend = { init: vi.fn(async () => undefined), generate } as unknown as LlmBackend;
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={stores} isModelCached={async () => true} />);
    });
    await flush();
    await ask('what do mitochondria do');

    const prompt = generate.mock.calls[0]?.[0] as unknown as { system: string; user: string };
    expect(prompt.user).toContain('Mitochondria — Release usable energy.');
    expect(prompt.user).not.toMatch(/[|*]/);
    expect(prompt.system).toContain('Answer in 1-3 short plain sentences. No Markdown, no tables, no bullet points.');
  });
});

describe('Seance Pop Quiz button', () => {
  const popQuiz = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === POP_QUIZ_LABEL) as HTMLButtonElement | undefined;
  const mood = () => container.querySelector('[data-mood]')?.getAttribute('data-mood');

  function setReducedMotion(reduced: boolean): void {
    window.matchMedia = ((query: string) => ({
      matches: reduced && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  }

  const originalMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  // A backend whose answer never finishes, so the ghost stays busy.
  function stuckBackend(): LlmBackend {
    return {
      init: vi.fn(async () => undefined),
      generate: vi.fn(() => new Promise<void>(() => undefined)),
    } as unknown as LlmBackend;
  }

  it('is present and enabled when the ghost is not ready (whisper mode)', async () => {
    delete (navigator as { gpu?: unknown }).gpu;
    await act(async () => {
      root.render(<Seance discId="d1" stores={makeStores()} isModelCached={async () => false} />);
    });
    await flush();
    expect(popQuiz()).toBeDefined();
    expect(popQuiz()!.disabled).toBe(false);
    expect(popQuiz()!.hasAttribute('aria-describedby')).toBe(false);
  });

  it('is disabled while generating, described by a hidden reason, and enabled again afterwards', async () => {
    (navigator as { gpu?: unknown }).gpu = {};
    let finish: () => void = () => undefined;
    const backend = {
      init: vi.fn(async () => undefined),
      generate: vi.fn(
        (_prompt: unknown, options: GenerateOptions) =>
          new Promise<void>((resolve) => {
            options.onToken('Energy');
            finish = resolve;
          }),
      ),
    } as unknown as LlmBackend;
    await act(async () => {
      root.render(<Seance discId="d1" backend={backend} stores={makeStores()} isModelCached={async () => true} />);
    });
    await flush();
    await ask('mitochondria energy');

    expect(popQuiz()!.disabled).toBe(true);
    const reasonId = popQuiz()!.getAttribute('aria-describedby');
    expect(reasonId).toBeTruthy();
    expect(container.querySelector(`#${reasonId}`)?.textContent).toBe(POP_QUIZ_DISABLED_REASON);

    await act(async () => {
      finish();
    });
    await flush();
    expect(popQuiz()!.disabled).toBe(false);
    expect(popQuiz()!.hasAttribute('aria-describedby')).toBe(false);
    expect(container.querySelector(`#${reasonId}`)).toBeNull();
  });

  async function openQuizWithFullGhost(): Promise<void> {
    (navigator as { gpu?: unknown }).gpu = {};
    await act(async () => {
      root.render(
        <Seance discId="d1" backend={stuckBackend()} stores={makeStores()} isModelCached={async () => true} />,
      );
    });
    await flush();
    await act(async () => {
      popQuiz()!.click();
    });
    // The quiz screen is lazy loaded; give the import time to settle.
    for (let i = 0; i < 100 && !container.querySelector('section[aria-label="Pop Quiz"]'); i += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    }
  }

  it('shows the quiz mascot animating while a full-ghost quiz is written', async () => {
    setReducedMotion(false);
    await openQuizWithFullGhost();
    expect(container.querySelector('section[aria-label="Pop Quiz"]')).not.toBeNull();
    expect(mood()).toBe('answering');
  });

  it('keeps the quiz mascot on idle under prefers-reduced-motion', async () => {
    setReducedMotion(true);
    await openQuizWithFullGhost();
    expect(container.querySelector('section[aria-label="Pop Quiz"]')).not.toBeNull();
    expect(mood()).toBe('idle');
  });
});
