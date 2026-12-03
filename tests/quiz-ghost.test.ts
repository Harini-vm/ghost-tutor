import { afterEach, describe, expect, it, vi } from "vitest";
import type { Chunk } from "../src/core/ingest";
import type { GenerateOptions, InitProgress, LlmBackend, Prompt } from "../src/core/llm";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { GHOST_TIMEOUT_SECONDS, acceptQuestion, generateGhostQuiz } from "../src/core/quiz/ghost";
import type { RawQuestion } from "../src/core/quiz/schema";

const SENTENCES = [
  "Mitochondria release usable energy from glucose inside every animal cell.",
  "Mitochondria release energy using oxygen from the blood.",
  "It stores usable energy from glucose inside every animal cell.",
  "Cells make glucose.",
  "Plants contain chloroplasts, which absorb sunlight to produce glucose quickly.",
  "The cell membrane controls what enters every living animal cell today.",
  "The cell wall and the plant membrane protect every living plant cell.",
];

const chunk: Chunk = {
  id: "c0",
  discId: "d",
  fileName: "notes.md",
  pageNumber: 2,
  startOffset: 0,
  text: SENTENCES.join("\n"),
};
const catalog = buildSentenceCatalog([chunk]);

function idOf(fragment: string): number {
  const entry = catalog.entries.find((e) => e.sentence.includes(fragment));
  if (entry === undefined) throw new Error(`fixture sentence not found: ${fragment}`);
  return entry.id;
}

const A = idOf("release usable energy");
const BACK_REF = idOf("It stores");
const SHORT = idOf("Cells make glucose");
const CLAUSE = idOf("chloroplasts, which");
const MEMBRANE = idOf("cell membrane controls");
const WALL = idOf("cell wall");

const PROMPT_A = "Which sugar do mitochondria use to release usable energy inside every animal cell?";

function raw(overrides: Partial<RawQuestion> = {}): RawQuestion {
  return {
    sentenceId: A,
    prompt: PROMPT_A,
    choices: ["glucose", "protein", "nucleus", "vacuole"],
    correctIndex: 0,
    ...overrides,
  };
}

describe("acceptQuestion", () => {
  it("accepts a grounded question and takes sentence, citation and section from the catalog", () => {
    const q = acceptQuestion(raw({ prompt: `  ${PROMPT_A}  `, choices: ["Glucose", " protein ", "nucleus", "vacuole"] }), catalog);
    expect(q).toBeDefined();
    expect(q?.choices).toEqual(["glucose", "protein", "nucleus", "vacuole"]);
    expect(q?.correctIndex).toBe(0);
    expect(q?.prompt).toBe(PROMPT_A);
    expect(q?.sourceSentence).toBe(SENTENCES[0]);
    expect(q?.citation).toEqual({ fileName: "notes.md", pageNumber: 2 });
    expect(q?.section).toBeUndefined();
  });

  it("rejects an unknown sentence id", () => {
    expect(acceptQuestion(raw({ sentenceId: 999 }), catalog)).toBeUndefined();
  });

  describe("rule 1: sentence eligibility", () => {
    it("accepts a sentence of 6 to 35 words that stands alone", () => {
      expect(acceptQuestion(raw(), catalog)).toBeDefined();
    });
    it("rejects a back-reference opener", () => {
      expect(acceptQuestion(raw({ sentenceId: BACK_REF }), catalog)).toBeUndefined();
    });
    it("rejects a sentence under 6 words", () => {
      expect(acceptQuestion(raw({ sentenceId: SHORT, prompt: "Cells make which sugar?" }), catalog)).toBeUndefined();
    });
    it("rejects a key inside a dependent clause", () => {
      const q = raw({ sentenceId: CLAUSE, prompt: "Plants contain chloroplasts which absorb sunlight to produce what?" });
      expect(acceptQuestion(q, catalog)).toBeUndefined();
    });
  });

  describe("rule 2: choice length", () => {
    it("accepts choices of 1 to 3 words", () => {
      const q = acceptQuestion(raw({ choices: ["glucose", "amino acids", "red blood cells", "nucleus"] }), catalog);
      expect(q).toBeDefined();
    });
    it("rejects a choice of 4 words", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "protein", "nucleus", "the big green pigment"] }), catalog)).toBeUndefined();
    });
    it("rejects a blank choice", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "protein", "nucleus", "   "] }), catalog)).toBeUndefined();
    });
  });

  describe("rule 3: the Answer_Key occurs in the cited sentence", () => {
    it("accepts a key found in the sentence", () => {
      expect(acceptQuestion(raw(), catalog)).toBeDefined();
    });
    it("rejects a key that is not in the sentence", () => {
      expect(acceptQuestion(raw({ choices: ["lipids", "protein", "nucleus", "vacuole"] }), catalog)).toBeUndefined();
    });
    it("rejects a wrong correctIndex that points at a distractor", () => {
      expect(acceptQuestion(raw({ correctIndex: 1 }), catalog)).toBeUndefined();
    });
    it("accepts the key when the correct choice sits at another index", () => {
      const q = acceptQuestion(raw({ choices: ["protein", "nucleus", "glucose", "vacuole"], correctIndex: 2 }), catalog);
      expect(q?.choices[q.correctIndex]).toBe("glucose");
    });
  });

  describe("multi-word keys", () => {
    const multi = (sentenceId: number): RawQuestion => ({
      sentenceId,
      prompt: "What controls what enters every living animal cell?",
      choices: ["cell membrane", "ribosome", "nucleus", "vacuole"],
      correctIndex: 0,
    });
    it("accepts a key whose words are adjacent in the sentence", () => {
      expect(acceptQuestion(multi(MEMBRANE), catalog)).toBeDefined();
    });
    it("rejects a key whose words are separated in the sentence", () => {
      expect(acceptQuestion(multi(WALL), catalog)).toBeUndefined();
    });
  });

  describe("rule 4: no distractor appears in the sentence", () => {
    it("rejects a distractor that is in the sentence", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "energy", "nucleus", "vacuole"] }), catalog)).toBeUndefined();
    });
    it("rejects a plural variant of a word in the sentence", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "cells", "nucleus", "vacuole"] }), catalog)).toBeUndefined();
    });
  });

  describe("rule 5: choices are pairwise distinct", () => {
    it("rejects an exact duplicate", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "protein", "nucleus", "Protein"] }), catalog)).toBeUndefined();
    });
    it("rejects stem variants of each other", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "protein", "nucleus", "proteins"] }), catalog)).toBeUndefined();
    });
  });

  describe("rule 6: the prompt shares words with the sentence and does not leak the key", () => {
    it("rejects a prompt that shares fewer than 2 content words", () => {
      expect(acceptQuestion(raw({ prompt: "Which sugar is it?" }), catalog)).toBeUndefined();
    });
    it("rejects a prompt that contains the key", () => {
      const prompt = "Mitochondria release usable energy from glucose into which cell?";
      expect(acceptQuestion(raw({ prompt }), catalog)).toBeUndefined();
    });
  });

  describe("rule 7: no distractor appears in a related sentence", () => {
    it("accepts distractors that appear in no other sentence", () => {
      expect(acceptQuestion(raw(), catalog)).toBeDefined();
    });
    it("rejects a distractor found in a sentence sharing 2 content words with the source", () => {
      expect(acceptQuestion(raw({ choices: ["glucose", "oxygen", "nucleus", "vacuole"] }), catalog)).toBeUndefined();
    });
  });
});

/** Stub backend. `run` receives the options and decides what to stream. */
function stub(run: (options: GenerateOptions, prompt: Prompt) => Promise<void>): LlmBackend & { calls: number } {
  const backend = {
    calls: 0,
    init: (onProgress: (report: InitProgress) => void) => {
      void onProgress;
      return Promise.resolve();
    },
    generate(prompt: Prompt, options: GenerateOptions) {
      backend.calls += 1;
      return run(options, prompt);
    },
  };
  return backend;
}

const validJson = JSON.stringify([raw()]);

describe("generateGhostQuiz", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns accepted questions from valid streamed JSON and reports progress", async () => {
    const backend = stub((o) => {
      o.onToken(validJson.slice(0, 30));
      o.onToken(validJson.slice(30));
      return Promise.resolve();
    });
    const progress: number[] = [];
    const result = await generateGhostQuiz(backend, catalog, new AbortController().signal, (p) =>
      progress.push(p.charsReceived),
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.sourceSentence).toBe(SENTENCES[0]);
    expect(progress).toEqual([30, validJson.length]);
  });

  it("sends the catalog prompt to the backend", async () => {
    let seen: Prompt | undefined;
    const backend = stub((_o, p) => {
      seen = p;
      return Promise.resolve();
    });
    await generateGhostQuiz(backend, catalog, new AbortController().signal, () => undefined);
    expect(seen?.user).toContain(`[${A}]`);
  });

  it("drops rejected questions and duplicate source sentences", async () => {
    const payload = JSON.stringify([raw(), raw(), raw({ correctIndex: 1 })]);
    const backend = stub((o) => {
      o.onToken(payload);
      return Promise.resolve();
    });
    const result = await generateGhostQuiz(backend, catalog, new AbortController().signal, () => undefined);
    expect(result).toHaveLength(1);
  });

  it("resolves to [] for invalid output", async () => {
    const backend = stub((o) => {
      o.onToken("I am a ghost, not a quiz writer.");
      return Promise.resolve();
    });
    expect(await generateGhostQuiz(backend, catalog, new AbortController().signal, () => undefined)).toEqual([]);
  });

  it("resolves to [] when the backend throws", async () => {
    const backend = stub(() => Promise.reject(new Error("engine crashed")));
    await expect(
      generateGhostQuiz(backend, catalog, new AbortController().signal, () => undefined),
    ).resolves.toEqual([]);
  });

  it("resolves to [] after the timeout and aborts the backend", async () => {
    vi.useFakeTimers();
    let backendSignal: AbortSignal | undefined;
    const backend = stub(
      (o) =>
        new Promise<void>((resolve) => {
          backendSignal = o.signal;
          o.signal?.addEventListener("abort", () => resolve());
        }),
    );
    const pending = generateGhostQuiz(backend, catalog, new AbortController().signal, () => undefined);
    await vi.advanceTimersByTimeAsync(GHOST_TIMEOUT_SECONDS * 1000 - 1);
    expect(backendSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual([]);
    expect(backendSignal?.aborted).toBe(true);
  });

  it("does not call the backend when the signal is already aborted", async () => {
    const backend = stub(() => Promise.resolve());
    const controller = new AbortController();
    controller.abort();
    expect(await generateGhostQuiz(backend, catalog, controller.signal, () => undefined)).toEqual([]);
    expect(backend.calls).toBe(0);
  });

  it("resolves to [] when the caller aborts mid-stream, even if the output was complete", async () => {
    const controller = new AbortController();
    const backend = stub((o) => {
      o.onToken(validJson);
      controller.abort();
      return Promise.resolve();
    });
    expect(await generateGhostQuiz(backend, catalog, controller.signal, () => undefined)).toEqual([]);
  });
});
