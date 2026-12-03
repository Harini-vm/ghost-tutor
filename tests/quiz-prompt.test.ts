import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import type { Chunk } from "../src/core/ingest";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import { MAX_CATALOG_SENTENCES, buildQuizPrompt } from "../src/core/quiz/prompt";

const text = readFileSync("public/demo/biology.md", "utf8");
const chunks: Chunk[] = chunkPage(text, 1, "biology.md").map((c, i) => ({ ...c, id: `c${i}`, discId: "d" }));
const catalog = buildSentenceCatalog(chunks);

function entryWith(fragment: string) {
  const entry = catalog.entries.find((e) => e.sentence.includes(fragment));
  if (entry === undefined) throw new Error(`fixture sentence not found: ${fragment}`);
  return entry;
}

describe("buildQuizPrompt", () => {
  const { system, user } = buildQuizPrompt(catalog);

  it("lists eligible sentences with their id and section heading", () => {
    const entry = entryWith("Mitochondria are often called the powerhouse");
    expect(user).toContain(`[${entry.id}] (Mitochondria) ${entry.sentence}`);
    const table = entryWith("Stores the DNA and controls the cell");
    expect(user).toContain(`[${table.id}] (Organelles) ${table.sentence}`);
  });

  it("omits sentences that are too short or open with a back-reference", () => {
    const short = entryWith("Each organelle has a job");
    const backRef = entryWith("The products of one process");
    expect(user).not.toContain(`[${short.id}]`);
    expect(user).not.toContain(`[${backRef.id}]`);
    expect(user).not.toContain("Each organelle has a job");
  });

  it("states the JSON format and the id-only rule in the instructions", () => {
    expect(system).toContain("JSON array");
    for (const field of ["sentenceId", "prompt", "choices", "correctIndex"]) expect(system).toContain(field);
    expect(system).toMatch(/never copy the sentence/i);
  });

  it("samples at most MAX_CATALOG_SENTENCES lines, spread over the catalog", () => {
    const body = Array.from({ length: 100 }, (_, i) => `Sentence number ${i} describes mitochondria energy glucose.`);
    const big = buildSentenceCatalog([
      { id: "x", discId: "d", fileName: "big.md", pageNumber: 1, startOffset: 0, text: body.join("\n") },
    ]);
    const lines = buildQuizPrompt(big).user.split("\n").filter((l) => /^\[\d+\]/.test(l));
    expect(lines).toHaveLength(MAX_CATALOG_SENTENCES);
    expect(lines[0]).toContain("[0]");
    const lastId = Number(/^\[(\d+)\]/.exec(lines[lines.length - 1] ?? "")?.[1]);
    expect(lastId).toBeGreaterThan(80);
  });
});
