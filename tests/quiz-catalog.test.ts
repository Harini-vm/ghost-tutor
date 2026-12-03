import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkPage } from "../src/core/ingest";
import type { Chunk } from "../src/core/ingest";
import { appearsInRelatedSentence, buildSentenceCatalog } from "../src/core/quiz/catalog";
import type { CatalogEntry, SentenceCatalog } from "../src/core/quiz/catalog";
import { appearsIn } from "../src/core/quiz/terms";

const FILE = "biology.md";
const text = readFileSync("public/demo/biology.md", "utf8");

function overlappingChunks(): Chunk[] {
  return chunkPage(text, 1, FILE).map((c, i) => ({ ...c, id: `c${i}`, discId: "d" }));
}

function wholePageChunk(): Chunk[] {
  return [{ id: "w", discId: "d", fileName: FILE, pageNumber: 1, startOffset: 0, text }];
}

const catalog = buildSentenceCatalog(overlappingChunks());

function byPrefix(c: SentenceCatalog, prefix: string): CatalogEntry {
  const e = c.entries.find((x) => x.sentence.startsWith(prefix));
  if (e === undefined) throw new Error(`no entry starting with ${prefix}`);
  return e;
}

/** term.trim().toLowerCase() -> ids of the entries in which the term appears. */
function lookupFor(c: SentenceCatalog, terms: string[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const t of terms) {
    m.set(
      t.trim().toLowerCase(),
      c.entries.filter((e) => appearsIn(e.sentence, t)).map((e) => e.id),
    );
  }
  return m;
}

describe("buildSentenceCatalog on the biology fixture", () => {
  it("produces the fixture chunks as more than one overlapping chunk", () => {
    expect(overlappingChunks().length).toBeGreaterThan(1);
  });

  it("finds the seven Section headings in order", () => {
    expect(catalog.sections.map((s) => s.heading)).toEqual([
      "The cell",
      "Organelles",
      "Mitochondria",
      "Photosynthesis",
      "Respiration and photosynthesis compared",
      "DNA and genes",
      "Cell division",
    ]);
    expect(catalog.sections.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("numbers entries by index and cites the page", () => {
    catalog.entries.forEach((e, i) => {
      expect(e.id).toBe(i);
      expect(e.citation).toEqual({ fileName: FILE, pageNumber: 1 });
    });
  });

  it("turns table rows into label — header: cell sentences with only label and cell blankable", () => {
    const e = byPrefix(catalog, "Mitochondria — Function:");
    expect(e.sentence).toBe("Mitochondria — Function: Release usable energy from food.");
    expect(e.kind).toBe("table");
    expect(e.heading).toBe("Organelles");
    expect(e.blankable).toHaveLength(2);
    const [label, cell] = e.blankable;
    expect(e.sentence.slice(label?.start, label?.end)).toBe("Mitochondria");
    expect(e.sentence.slice(cell?.start, cell?.end)).toBe("Release usable energy from food");
  });

  it("makes prose entries blankable over the whole sentence", () => {
    const e = byPrefix(catalog, "The cell is the basic unit of life");
    expect(e.kind).toBe("prose");
    expect(e.blankable).toEqual([{ start: 0, end: e.sentence.length }]);
  });

  it("collects emphasised terms from headings, bold text and first table column", () => {
    for (const t of ["nucleus", "mitochondria", "ribosomes", "chloroplasts", "organelles", "photosynthesis"]) {
      expect(catalog.emphasised.has(t)).toBe(true);
    }
    expect(catalog.emphasised.has("glucose")).toBe(false);
    expect(catalog.emphasised.has("ladder")).toBe(false);
  });

  it("collects acronyms in lower case", () => {
    expect(catalog.acronyms).toEqual(new Set(["dna", "atp"]));
  });

  it("counts term frequency across entries", () => {
    expect(catalog.termFrequency.get("glucose")).toBeGreaterThan(1);
    expect(catalog.termFrequency.has("zebra")).toBe(false);
  });

  it("gives identical ids and sentences when built twice", () => {
    const again = buildSentenceCatalog(overlappingChunks());
    expect(again.entries.map((e) => [e.id, e.sentence])).toEqual(
      catalog.entries.map((e) => [e.id, e.sentence]),
    );
  });

  it("has no duplicate sentences", () => {
    const sentences = catalog.entries.map((e) => e.sentence);
    expect(new Set(sentences).size).toBe(sentences.length);
  });
});

describe("chunk-boundary independence", () => {
  it("builds the same catalog from overlapping Chunks as from one whole-page Chunk", () => {
    const whole = buildSentenceCatalog(wholePageChunk());
    expect(catalog.entries).toEqual(whole.entries);
    expect(catalog.sections).toEqual(whole.sections);
    expect([...catalog.termFrequency]).toEqual([...whole.termFrequency]);
    expect(catalog.emphasised).toEqual(whole.emphasised);
    expect(catalog.acronyms).toEqual(whole.acronyms);
  });

  it("does not depend on the order the Chunks are supplied in", () => {
    const reversed = buildSentenceCatalog([...overlappingChunks()].reverse());
    expect(reversed.entries).toEqual(catalog.entries);
  });
});

describe("appearsInRelatedSentence", () => {
  const source = byPrefix(catalog, "They release energy from glucose");

  it("accepts a term in another sentence that shares 2 content words with the source", () => {
    // "During photosynthesis, a plant uses light energy ..." shares "energy" and "glucose" with the source.
    expect(appearsInRelatedSentence(catalog, source, "oxygen")).toBe(true);
    expect(appearsInRelatedSentence(catalog, source, "photosynthesis")).toBe(true);
  });

  it("rejects a term that appears only in the source sentence itself", () => {
    expect(appearsInRelatedSentence(catalog, source, "cellular")).toBe(false);
  });

  it("rejects a term that appears in no sentence", () => {
    expect(appearsInRelatedSentence(catalog, source, "zebra")).toBe(false);
  });

  it("rejects a term that appears only in an unrelated sentence", () => {
    // "Adenine pairs with thymine..." shares no content words with the source.
    expect(appearsInRelatedSentence(catalog, source, "thymine")).toBe(false);
  });

  it("rejects a term in a sentence that shares only one content word with the source", () => {
    // The ATP sentence shares only "energy" with the source.
    expect(appearsInRelatedSentence(catalog, source, "ATP")).toBe(false);
  });

  it("gives the same answers with a consistent lookup as without", () => {
    const terms = ["oxygen", "cellular", "zebra", "thymine", "atp", "  Oxygen "];
    const lookup = lookupFor(catalog, terms);
    for (const t of terms) {
      expect(appearsInRelatedSentence(catalog, source, t, lookup)).toBe(
        appearsInRelatedSentence(catalog, source, t),
      );
    }
  });

  it("uses the lookup entries when the key is present", () => {
    // An empty id list for a key means no candidate entries, so nothing is related.
    const empty = new Map<string, readonly number[]>([["oxygen", []]]);
    expect(appearsInRelatedSentence(catalog, source, "oxygen", empty)).toBe(false);
  });

  it("still checks appearsIn on lookup candidates", () => {
    const wrong = new Map<string, readonly number[]>([["zebra", catalog.entries.map((e) => e.id)]]);
    expect(appearsInRelatedSentence(catalog, source, "zebra", wrong)).toBe(false);
  });

  it("ignores out-of-range ids in the lookup", () => {
    const bad = new Map<string, readonly number[]>([["oxygen", [9999, -1]]]);
    expect(appearsInRelatedSentence(catalog, source, "oxygen", bad)).toBe(false);
  });

  it("falls back to scanning every entry when the key is missing from the lookup", () => {
    const other = new Map<string, readonly number[]>([["thymine", []]]);
    expect(appearsInRelatedSentence(catalog, source, "oxygen", other)).toBe(true);
  });

  it("normalises the term with trim and lower case when looking it up", () => {
    const lookup = lookupFor(catalog, ["oxygen"]);
    expect(appearsInRelatedSentence(catalog, source, "  OXYGEN  ", lookup)).toBe(true);
  });
});

