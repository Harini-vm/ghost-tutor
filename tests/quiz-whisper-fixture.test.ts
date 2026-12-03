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

  it.each([1, 2, 3, 4, 5])("seed %i offers no verb, adjective or fragment as a choice", (seed) => {
    const banned = new Set(["absorbs", "contain", "tiny", "green", "usable", "amino", "controls", "release"]);
    for (const q of generateWhisperQuiz(catalog, createRng(seed))) {
      for (const c of q.choices) expect(banned.has(c.toLowerCase())).toBe(false);
    }
  });

  it("treats a compound fragment as a non-concept and keeps real concepts", () => {
    expect(catalog.concepts.has("amino")).toBe(false);
    for (const t of ["nucleus", "photosynthesis", "glucose", "dna", "atp"]) {
      expect(catalog.concepts.has(t)).toBe(true);
    }
    for (const t of ["absorbs", "contain", "tiny", "green", "usable", "controls"]) {
      expect(catalog.concepts.has(t)).toBe(false);
    }
  });
});
