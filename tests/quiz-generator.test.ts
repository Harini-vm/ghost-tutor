import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import type { Chunk } from "../src/core/ingest";
import type { GenerateOptions, InitProgress, LlmBackend, Prompt } from "../src/core/llm";
import { build } from "../src/core/retrieve";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { generateQuiz } from "../src/core/quiz/generator";
import { createRng, generateWhisperQuiz } from "../src/core/quiz/whisper";
import { QUIZ_SIZE } from "../src/core/quiz/types";

const text = readFileSync("public/demo/biology.md", "utf8");
const chunks: Chunk[] = chunkPage(text, 1, "biology.md").map((c, i) => ({ ...c, id: `c${i}`, discId: "d" }));
const index = build("d", chunks);
const catalog = buildSentenceCatalog(chunks);

interface StubBackend extends LlmBackend {
  calls: number;
}

function stub(output: string): StubBackend {
  const backend: StubBackend = {
    calls: 0,
    init: (onProgress: (report: InitProgress) => void) => {
      void onProgress;
      return Promise.resolve();
    },
    generate(prompt: Prompt, options: GenerateOptions) {
      void prompt;
      backend.calls += 1;
      options.onToken(output);
      return Promise.resolve();
    },
  };
  return backend;
}

/** Builds the JSON a ghost would emit for the first `count` real whisper Questions of the fixture. */
function ghostJson(count: number): string {
  const raw = generateWhisperQuiz(catalog, createRng(1), { count: QUIZ_SIZE })
    .slice(0, count)
    .map((q) => {
      const entry = catalog.entries.find((e) => e.sentence === q.sourceSentence);
      if (entry === undefined) throw new Error("source sentence missing from catalog");
      return { sentenceId: entry.id, prompt: q.prompt, choices: q.choices, correctIndex: q.correctIndex };
    });
  return JSON.stringify(raw);
}

describe("generateQuiz", () => {
  it("ghost mode: 2 accepted ghost Questions plus a whisper fill of 3, all from distinct sentences", async () => {
    const backend = stub(ghostJson(2));
    const result = await generateQuiz({ chunks, index, mode: "ghost", seed: 7, backend });
    expect(backend.calls).toBe(1);
    expect(result.mode).toBe("ghost");
    expect(result.questions).toHaveLength(QUIZ_SIZE);
    const sources = result.questions.map((q) => q.sourceSentence);
    expect(new Set(sources).size).toBe(QUIZ_SIZE);
    expect(sources[0]).toBe(generateWhisperQuiz(catalog, createRng(1), { count: QUIZ_SIZE })[0]?.sourceSentence);
  });

  it("reports whisper when the ghost output is unusable, and still fills the session", async () => {
    const backend = stub("not json at all");
    const result = await generateQuiz({ chunks, index, mode: "ghost", seed: 7, backend });
    expect(backend.calls).toBe(1);
    expect(result.mode).toBe("whisper");
    expect(result.questions).toHaveLength(QUIZ_SIZE);
  });

  it("whisper mode makes no backend call", async () => {
    const backend = stub(ghostJson(2));
    const result = await generateQuiz({ chunks, index, mode: "whisper", seed: 7, backend });
    expect(backend.calls).toBe(0);
    expect(result.mode).toBe("whisper");
    expect(result.questions).toHaveLength(QUIZ_SIZE);
  });

  it("returns an empty whisper result for a disc with no chunks", async () => {
    const backend = stub(ghostJson(2));
    const result = await generateQuiz({ chunks: [], index, mode: "ghost", seed: 1, backend });
    expect(result).toEqual({ questions: [], mode: "whisper" });
    expect(backend.calls).toBe(0);
  });

  it("returns an empty whisper result when the disc has no index", async () => {
    const result = await generateQuiz({ chunks, index: undefined, mode: "whisper", seed: 1 });
    expect(result).toEqual({ questions: [], mode: "whisper" });
  });

  it("returns fewer than 5 Questions for a tiny disc", async () => {
    const tinyChunk: Chunk = {
      id: "t0",
      discId: "tiny",
      fileName: "tiny.md",
      pageNumber: 1,
      startOffset: 0,
      text: "Mitochondria release usable energy from glucose inside every animal cell.",
    };
    const result = await generateQuiz({
      chunks: [tinyChunk],
      index: build("tiny", [tinyChunk]),
      mode: "whisper",
      seed: 1,
    });
    expect(result.questions.length).toBeLessThan(QUIZ_SIZE);
    expect(result.mode).toBe("whisper");
  });
});
