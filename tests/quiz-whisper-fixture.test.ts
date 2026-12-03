import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { createRng, generateWhisperQuiz } from "../src/core/quiz/whisper";

const text = readFileSync("public/demo/biology.md", "utf8");
const chunks = chunkPage(text, 1, "biology.md").map((c, i) => ({ ...c, id: `c${i}`, discId: "d" }));
const catalog = buildSentenceCatalog(chunks);

describe("whisper quiz on the biology demo fixture", () => {
  it.each([1, 2, 3, 4, 5])("seed %i yields at least 5 questions", (seed) => {
    const questions = generateWhisperQuiz(catalog, createRng(seed));
    expect(questions.length).toBeGreaterThanOrEqual(5);
  });
});
