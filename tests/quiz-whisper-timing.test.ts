import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { createRng, generateWhisperQuiz } from "../src/core/quiz/whisper";

const BUDGET_MS = 200;
const RUNS = 7;

const text = readFileSync("public/demo/biology.md", "utf8");
const chunks = chunkPage(text, 1, "biology.md").map((c, i) => ({ ...c, id: `c${i}`, discId: "d" }));

function runOnce(seed: number): number {
  const start = performance.now();
  const catalog = buildSentenceCatalog(chunks);
  const questions = generateWhisperQuiz(catalog, createRng(seed));
  const elapsed = performance.now() - start;
  expect(questions.length).toBeGreaterThanOrEqual(5);
  return elapsed;
}

describe("whisper quiz timing on the biology demo fixture", () => {
  it("builds the catalog and generates a quiz within 200 ms (median and max)", () => {
    runOnce(0); // warm-up
    const durations: number[] = [];
    for (let i = 1; i <= RUNS; i++) durations.push(runOnce(i));
    const sorted = [...durations].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const max = sorted[sorted.length - 1];
    expect(median).toBeLessThan(BUDGET_MS);
    expect(max).toBeLessThan(BUDGET_MS);
  });
});
