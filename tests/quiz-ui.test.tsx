import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import QuizScreen from '../src/ui/features/quiz/QuizScreen';
import { generateQuiz } from '../src/core/quiz';
import type { Question } from '../src/core/quiz';
import { listQuizResults, saveQuizResult } from '../src/core/quiz/store';
import type { Chunk } from '../src/core/ingest';
import { build } from '../src/core/retrieve';

vi.mock('../src/core/quiz', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/quiz')>()),
  generateQuiz: vi.fn(),
}));
vi.mock('../src/core/quiz/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/core/quiz/store')>()),
  saveQuizResult: vi.fn(),
  listQuizResults: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chunks: Chunk[] = [
  {
    id: 'c1',
    discId: 'd1',
    fileName: 'notes.md',
    pageNumber: 1,
    startOffset: 0,
    text: 'Mitochondria release usable energy from food.',
  },
];

const SENTENCE_1 = 'Mitochondria release usable energy from food.';
const SENTENCE_2 = 'Ribosomes build proteins inside the cell.';

const q1: Question = {
  prompt: '____ release usable energy from food.',
  choices: ['ribosomes', 'mitochondria', 'lysosomes', 'vacuoles'],
  correctIndex: 1,
  sourceSentence: SENTENCE_1,
  citation: { fileName: 'notes.md', pageNumber: 1 },
  section: 'Organelles',
};

const q2: Question = {
  prompt: '____ build proteins inside the cell.',
  choices: ['ribosomes', 'nuclei', 'lysosomes', 'vacuoles'],
  correctIndex: 0,
  sourceSentence: SENTENCE_2,
  citation: { fileName: 'notes.md', pageNumber: 1 },
};

const generate = vi.mocked(generateQuiz);
const save = vi.mocked(saveQuizResult);
const list = vi.mocked(listQuizResults);

let container: HTMLDivElement;
let root: Root;
let onClose: ReturnType<typeof vi.fn<() => void>>;

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

async function open(questions: Question[]): Promise<void> {
  generate.mockResolvedValue({ questions, mode: 'whisper' });
  await act(async () => {
    root.render(
      <QuizScreen
        discId="d1"
        chunks={chunks}
        index={build('d1', chunks)}
        fullGhostReady={false}
        onClose={onClose}
      />,
    );
  });
  await flush();
}

async function press(key: string): Promise<void> {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

const button = (label: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === label);

const radios = (): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('[role="radio"]')];
const live = (): string => container.querySelector('[aria-live="polite"]')?.textContent ?? '';

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  onClose = vi.fn<() => void>();
  generate.mockReset();
  save.mockReset().mockResolvedValue(undefined);
  list.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('QuizScreen answering', () => {
  it('selects a choice with number keys 1-4', async () => {
    for (const [key, idx] of [['1', 0], ['2', 1], ['3', 2], ['4', 3]] as const) {
      await open([q1]);
      await press(key);
      expect(radios()[idx]?.getAttribute('aria-checked')).toBe('true');
      expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it('accepts only one answer per question', async () => {
    await open([q1]);
    await press('2');
    expect(live()).toContain('Correct');
    await press('1');
    await act(async () => {
      radios()[0]?.click();
    });
    expect(radios()[1]?.getAttribute('aria-checked')).toBe('true');
    expect(radios()[0]?.getAttribute('aria-checked')).toBe('false');
    expect(live()).toContain('Correct');
    expect(live()).not.toContain('Wrong');
    await act(async () => {
      button('See score')!.click();
    });
    await flush();
    expect(container.querySelector('h2')?.textContent).toMatch(/^1\/1 — /);
  });

  it('shows "From:" only when the question has a section', async () => {
    await open([q1, q2]);
    expect(container.textContent).toContain('From: Organelles');
    await press('2');
    await act(async () => {
      button('Next')!.click();
    });
    expect(container.textContent).not.toContain('From:');
  });

  it('shows the "Fill in the blank:" instruction', async () => {
    await open([q1]);
    expect(container.textContent).toContain('Fill in the blank:');
  });

  it('labels the radiogroup by the instruction and the stem', async () => {
    await open([q1]);
    const group = container.querySelector('[role="radiogroup"]')!;
    const ids = (group.getAttribute('aria-labelledby') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    const text = ids.map((id) => document.getElementById(id)?.textContent ?? '');
    expect(text[0]).toBe('Fill in the blank:');
    expect(text[1]).toBe(q1.prompt);
  });
});

describe('QuizScreen feedback and focus', () => {
  it('announces Correct plus the source sentence in the polite live region', async () => {
    await open([q1]);
    expect(live()).toBe('');
    await press('2');
    expect(live()).toContain('Correct');
    expect(live()).toContain(SENTENCE_1);
  });

  it('announces Wrong plus the source sentence in the polite live region', async () => {
    await open([q1]);
    await press('1');
    expect(live()).toContain('Wrong');
    expect(live()).toContain('mitochondria');
    expect(live()).toContain(SENTENCE_1);
  });

  it('focuses Next and scrolls it into view after answering', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await open([q1, q2]);
    await press('2');
    expect(document.activeElement).toBe(button('Next'));
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(live()).toContain('Correct');
  });

  it('focuses See score after answering the last question', async () => {
    await open([q1]);
    await press('2');
    expect(document.activeElement).toBe(button('See score'));
  });

  it('moves focus to the prompt when Next is pressed', async () => {
    await open([q1, q2]);
    await press('2');
    const next = button('Next')!;
    next.focus();
    await act(async () => {
      next.click();
    });
    expect(document.activeElement?.textContent).toBe(q2.prompt);
    expect(document.activeElement?.tagName).toBe('H2');
  });
});

describe('QuizScreen end screen and closing', () => {
  it('focuses the end heading on mount', async () => {
    await open([q1]);
    await press('2');
    await act(async () => {
      button('See score')!.click();
    });
    await flush();
    const heading = container.querySelector('h2')!;
    expect(heading.textContent).toMatch(/^1\/1 — /);
    expect(document.activeElement).toBe(heading);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape without calling save', async () => {
    await open([q1, q2]);
    await press('2');
    await press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('shows the save-failure message together with the score', async () => {
    save.mockRejectedValue(new Error('quota'));
    await open([q1]);
    await press('1');
    await act(async () => {
      button('See score')!.click();
    });
    await flush();
    const heading = container.querySelector('h2')!;
    expect(heading.textContent).toMatch(/^0\/1 — /);
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('Your score could not be saved. Free some storage space and take the quiz again.');
  });
});
