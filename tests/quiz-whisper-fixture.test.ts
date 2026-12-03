import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { clashesWithEarlier, createRng, generateWhisperQuiz } from "../src/core/quiz/whisper";
import { answerKey } from "../src/core/quiz";
import { appearsIn } from "../src/core/quiz/terms";
import { termsMatch, tokenize } from "../src/core/retrieve";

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

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
describe("whisper quiz heading and cross-question rules on the biology fixture", () => {
  it.each(SEEDS)("seed %i still yields at least 5 questions", (seed) => {
    expect(generateWhisperQuiz(catalog, createRng(seed)).length).toBeGreaterThanOrEqual(5);
  });
  it.each(SEEDS)("seed %i offers no heading word as a choice", (seed) => {
    for (const q of generateWhisperQuiz(catalog, createRng(seed))) {
      const heading = tokenize(q.section ?? "");
      for (const c of q.choices) expect(heading.some((w) => termsMatch(c, w) || termsMatch(w, c))).toBe(false);
    }
  });
  it.each(SEEDS)("seed %i offers no cell word when the heading or stem says found in cells", (seed) => {
    for (const q of generateWhisperQuiz(catalog, createRng(seed))) {
      const found = /found in/i.test(q.prompt) || tokenize(q.section ?? "").some((w) => termsMatch("cell", w));
      if (found) for (const c of q.choices) expect(termsMatch(c, "cell")).toBe(false);
    }
  });
  it.each(SEEDS)("seed %i has no stem containing another question\x27s answer key", (seed) => {
    const qs = generateWhisperQuiz(catalog, createRng(seed));
    qs.forEach((a, i) => {
      qs.forEach((b, j) => {
        if (i !== j) expect(appearsIn(a.prompt, answerKey(b))).toBe(false);
      });
    });
  });
});

describe("clashesWithEarlier", () => {
  const earlier = [
    {
      prompt: "_____ build proteins inside the cell.",
      choices: ["ribosomes", "nuclei", "lysosomes", "vacuoles"],
      correctIndex: 0,
      sourceSentence: "Ribosomes build proteins inside the cell.",
      citation: { fileName: "n.md", pageNumber: 1 },
    },
  ];
  it("rejects a stem that contains an earlier answer key", () => {
    expect(clashesWithEarlier("Ribosomes sit near the _____ of the cell.", "nucleus", earlier)).toBe(true);
  });
  it("rejects an answer key that appears in an earlier stem", () => {
    expect(clashesWithEarlier("The _____ stores the DNA.", "proteins", earlier)).toBe(true);
  });
  it("accepts an unrelated question", () => {
    expect(clashesWithEarlier("The _____ stores the DNA.", "nucleus", earlier)).toBe(false);
  });
});
