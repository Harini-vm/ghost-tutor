import { describe, expect, it } from "vitest";
import type { Chunk } from "../src/core/ingest";
import { buildSentenceCatalog } from "../src/core/quiz/catalog";
import type { CatalogEntry, SentenceCatalog } from "../src/core/quiz/catalog";
import { tokenize } from "../src/core/retrieve";
import { findTermOffsets } from "../src/core/quiz/terms";
import {
  blankTerm,
  createRng,
  EMPHASIS_WEIGHT,
  generateWhisperQuiz,
  rankKeyTerms,
  shuffle,
} from "../src/core/quiz/whisper";

function catalogOf(md: string): SentenceCatalog {
  const chunk: Chunk = { id: "c0", discId: "d", fileName: "t.md", pageNumber: 1, startOffset: 0, text: md };
  return buildSentenceCatalog([chunk]);
}

function entryOf(c: SentenceCatalog, prefix: string): CatalogEntry {
  const e = c.entries.find((x) => x.sentence.startsWith(prefix));
  if (e === undefined) throw new Error(`no entry starting with ${prefix}`);
  return e;
}

function answerOf(q: { choices: string[]; correctIndex: number }): string {
  return q.choices[q.correctIndex] ?? "";
}

const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

/** All questions the generator can build from the catalog, over many seeds. */
function allQuestions(c: SentenceCatalog) {
  return SEEDS.flatMap((s) => generateWhisperQuiz(c, createRng(s), { count: 100 }));
}

describe("createRng", () => {
  it("returns the same sequence for the same seed", () => {
    const a = createRng(7);
    const b = createRng(7);
    expect(Array.from({ length: 10 }, () => a())).toEqual(Array.from({ length: 10 }, () => b()));
  });

  it("returns numbers in [0, 1)", () => {
    const r = createRng(3);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("gives different sequences for different seeds", () => {
    expect(createRng(1)()).not.toBe(createRng(2)());
  });
});

describe("shuffle", () => {
  it("returns a permutation and leaves the input untouched", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(input, createRng(5));
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it("is deterministic for a given seed and handles empty and single arrays", () => {
    expect(shuffle([1, 2, 3, 4, 5], createRng(9))).toEqual(shuffle([1, 2, 3, 4, 5], createRng(9)));
    expect(shuffle([], createRng(1))).toEqual([]);
    expect(shuffle(["x"], createRng(1))).toEqual(["x"]);
  });
});

describe("rankKeyTerms", () => {
  const rivers = catalogOf(
    [
      "# Rivers",
      "Water carries sediment downstream toward the delta. Sediment settles where current slows.",
      "",
      "# Deserts",
      "Water is scarce in the desert basin. Dunes shift under steady wind.",
      "",
      "# Glaciers",
      "Water locked in glacier ice melts slowly. Moraine marks the glacier edge where sediment piles up.",
    ].join("\n"),
  );

  it("ranks a term concentrated in one Section above a term spread over all Sections", () => {
    const terms = rankKeyTerms(rivers).map((k) => k.term);
    expect(terms.indexOf("sediment")).toBeGreaterThanOrEqual(0);
    expect(terms.indexOf("sediment")).toBeLessThan(terms.indexOf("water"));
  });

  it("returns scores in descending order", () => {
    const scores = rankKeyTerms(rivers).map((k) => k.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("applies the emphasis weight to bold terms", () => {
    const c = catalogOf(
      ["# First", "The **magma** chamber and the lava channel sit deep underground.", "", "# Second", "Rivers flow past cooled magma and old lava fields."].join("\n"),
    );
    const byTerm = new Map(rankKeyTerms(c).map((k) => [k.term, k.score]));
    const bold = byTerm.get("magma") ?? 0;
    const plain = byTerm.get("lava") ?? 0;
    expect(plain).toBeGreaterThan(0);
    expect(bold / plain).toBeCloseTo(EMPHASIS_WEIGHT, 5);
  });

  it("ranks short acronyms such as dna and atp, and drops other short words", () => {
    const c = catalogOf("The DNA of every living cell stores the genes.\n\nEach muscle cell spends ATP on movement.");
    const terms = rankKeyTerms(c).map((k) => k.term);
    expect(terms).toContain("dna");
    expect(terms).toContain("atp");
    expect(terms).toContain("cell");
    expect(terms).not.toContain("of");
    expect(terms).not.toContain("the");
  });
});

describe("Concept_Terms", () => {
  const c = catalogOf(
    [
      "# Proteins",
      "Ribosomes join amino acids into chains. Each chain folds into a working enzyme.",
      "",
      "# Digestion",
      "The gut breaks proteins back into amino acids. Every enzyme here works in acid.",
      "",
      "# Organelles",
      "| Part | Function |",
      "|---|---|",
      "| **Nucleus** | Controls gene activity. |",
      "| **Vacuole** | Controls water balance. |",
    ].join("\n"),
  );

  it("keeps emphasised terms and prose terms in 2 Sections, and drops one-Section words", () => {
    expect(c.concepts.has("nucleus")).toBe(true); // table first column
    expect(c.concepts.has("proteins")).toBe(true); // heading
    expect(c.concepts.has("enzyme")).toBe(true); // prose of 2 Sections
    expect(c.concepts.has("chains")).toBe(false); // one Section only
  });

  it("drops a compound fragment that is always followed by the same content word", () => {
    expect(c.concepts.has("amino")).toBe(false);
    expect(c.concepts.has("acids")).toBe(true);
  });

  it("does not count table value cells toward the 2-Section rule", () => {
    const t = catalogOf(
      ["# A", "| Part | Role |", "|---|---|", "| **Pump** | Controls flow rate. |", "", "# B", "A valve controls pressure in pipes."].join("\n"),
    );
    expect(t.concepts.has("controls")).toBe(false);
  });

  it("ranks, blanks and offers as distractors only Concept_Terms", () => {
    const cat = catalogOf(CORPUS);
    for (const k of rankKeyTerms(cat)) expect(cat.concepts.has(k.term)).toBe(true);
    for (const q of allQuestions(cat)) {
      for (const ch of q.choices) expect(cat.concepts.has(ch.toLowerCase())).toBe(true);
    }
  });
});

describe("blankTerm", () => {
  const c = catalogOf(
    [
      "# Cells",
      "The cell wall protects the cell from damage.",
      "Each enzyme pairs with enzymes of matching shape.",
      "Rigid walls protect plant tissue from drying out.",
      "",
      "# Organelles",
      "| Part | Function |",
      "|---|---|",
      "| **Nucleus** | Stores genetic instructions securely. |",
    ].join("\n"),
  );

  it("blanks a term that occurs exactly once", () => {
    const e = entryOf(c, "Rigid walls");
    const r = blankTerm(e, "tissue");
    expect(r?.prompt).toBe("Rigid walls protect plant _____ from drying out.");
    expect(e.sentence.slice(r?.span.start, r?.span.end)).toBe("tissue");
  });

  it("rejects a term that occurs twice", () => {
    expect(blankTerm(entryOf(c, "The cell wall"), "cell")).toBeUndefined();
    expect(blankTerm(entryOf(c, "The cell wall"), "wall")).toBeDefined();
  });

  it("rejects a term whose stem variant stays in the prompt", () => {
    const e = entryOf(c, "Each enzyme");
    expect(findTermOffsets(e.sentence, "enzyme")).toHaveLength(1);
    expect(blankTerm(e, "enzyme")).toBeUndefined();
  });

  it("rejects the column header and glue of a table row, accepts the label and the cell", () => {
    const e = entryOf(c, "Nucleus");
    expect(e.sentence).toBe("Nucleus — Function: Stores genetic instructions securely.");
    expect(blankTerm(e, "function")).toBeUndefined();
    expect(blankTerm(e, "nucleus")?.prompt).toBe("_____ — Function: Stores genetic instructions securely.");
    expect(blankTerm(e, "securely")?.prompt).toBe("Nucleus — Function: Stores genetic instructions _____.");
  });

  it("rejects a term that is not in the sentence", () => {
    expect(blankTerm(entryOf(c, "Rigid walls"), "volcano")).toBeUndefined();
  });
});

const CORPUS = [
  "# Volcanoes",
  "**Magma** rises through fractures beneath the **volcano** crater. **Eruptions** release **ash** and **lava** across nearby valleys.",
  "",
  "# Oceans",
  "**Currents** circulate warm water around the **equator** basin. **Plankton** drifts near the surface where **sunlight** penetrates.",
  "",
  "# Forests",
  "**Canopy** leaves shade the **understory** ferns below. **Fungi** decompose fallen **timber** into fertile **humus**.",
  "**Mycelium** spreads through **soil**, which the forest uses during **droughts**.",
  "",
  "# Deserts",
  "**Dunes** migrate slowly under persistent prevailing **winds**. **Cacti** store **moisture** inside thick fleshy **stems**.",
  "**Zymase** is in all of the **yeast** we see.",
  "",
  "# Glaciers",
  "**Moraine** ridges mark where ancient **glacier** tongues halted. **Crevasses** split brittle surface **ice** near steep **slopes**.",
  "",
  "# Organelles",
  "| Part | Function |",
  "|---|---|",
  "| **Nucleus** | Stores genetic instructions securely. |",
  "| **Ribosome** | Assembles proteins from amino sequences. |",
].join("\n");

describe("generateWhisperQuiz", () => {
  const catalog = catalogOf(CORPUS);

  it("builds well-formed questions with four distinct choices", () => {
    const qs = generateWhisperQuiz(catalog, createRng(1));
    expect(qs.length).toBe(5);
    for (const q of qs) {
      expect(q.choices).toHaveLength(4);
      expect(new Set(q.choices).size).toBe(4);
      expect(q.prompt).toContain("_____");
      expect(q.sourceSentence.toLowerCase()).toContain(answerOf(q).toLowerCase());
      expect(q.citation.fileName).toBe("t.md");
    }
  });

  it("uses each source sentence at most once per quiz", () => {
    const qs = generateWhisperQuiz(catalog, createRng(4), { count: 100 });
    expect(new Set(qs.map((q) => q.sourceSentence)).size).toBe(qs.length);
  });

  it("keeps the answer out of the stem and once in the source sentence", () => {
    for (const q of allQuestions(catalog)) {
      const a = answerOf(q);
      expect(findTermOffsets(q.sourceSentence, a)).toHaveLength(1);
      expect(findTermOffsets(q.prompt, a)).toHaveLength(0);
    }
  });

  it("shows every choice in lower case, except acronyms", () => {
    const acr = catalogOf(
      CORPUS.replace("# Organelles", "# Organelles\nDNA carries inherited instructions between generations.\n"),
    );
    let sawAcronym = false;
    for (const q of allQuestions(acr)) {
      for (const ch of q.choices) {
        if (acr.acronyms.has(ch.toLowerCase())) {
          expect(ch).toBe(ch.toUpperCase());
          sawAcronym = true;
        } else {
          expect(ch).toBe(ch.toLowerCase());
        }
      }
    }
    expect(sawAcronym || acr.acronyms.has("dna")).toBe(true);
  });

  it("skips a sentence whose blank sits in a ', which …' clause", () => {
    const qs = allQuestions(catalog).filter((q) => q.sourceSentence.startsWith("Mycelium"));
    for (const q of qs) {
      const [pre] = q.prompt.split("_____");
      expect((pre ?? "").length).toBeLessThan(q.sourceSentence.indexOf(", which"));
    }
    expect(qs.some((q) => ["soil", "droughts", "forest"].includes(answerOf(q)))).toBe(false);
  });

  it("skips a sentence whose stem would keep fewer than 4 content words", () => {
    expect(allQuestions(catalog).some((q) => q.sourceSentence.startsWith("Zymase"))).toBe(false);
  });

  it("never asks for a word that is in the Section heading", () => {
    const entry = entryOf(catalog, "Magma rises");
    expect(blankTerm(entry, "volcano")).toBeDefined(); // only the heading check can stop it
    const qs = allQuestions(catalog).filter((q) => q.section === "Volcanoes");
    expect(qs.length).toBeGreaterThan(0);
    for (const q of qs) expect(answerOf(q)).not.toMatch(/^volcano/);
  });

  it("never asks for a column header, and phrases table prompts as 'label — header: cell'", () => {
    const qs = allQuestions(catalog);
    expect(qs.some((q) => answerOf(q) === "function")).toBe(false);
    const tableQs = qs.filter((q) => q.sourceSentence.includes(" — Function: "));
    expect(tableQs.length).toBeGreaterThan(0);
    for (const q of tableQs) expect(q.prompt).toMatch(/_____ — Function: |^[A-Z][a-z]+ — Function: .*_____/);
  });

  it("returns fewer questions instead of drawing distractors from general vocabulary", () => {
    const tiny = catalogOf("Zymase digests sugar inside yeast cells quickly.\n\nBrewers ferment barley using careful temperature control.");
    const qs = generateWhisperQuiz(tiny, createRng(1));
    expect(qs.length).toBeLessThan(5);
    const ranked = new Set(rankKeyTerms(tiny).map((k) => k.term));
    for (const q of qs) for (const ch of q.choices) expect(ranked.has(ch.toLowerCase())).toBe(true);
    // Too few Key_Terms to build three distractors: no question, not a vocabulary fallback.
    const sparse = catalogOf("Zymase digests sugar inside the old yeast now.");
    expect(generateWhisperQuiz(sparse, createRng(1), { count: 5 })).toEqual([]);
  });

  it("honours excludeSentenceIds and count", () => {
    const first = generateWhisperQuiz(catalog, createRng(2), { count: 2 });
    expect(first).toHaveLength(2);
    const ids = new Set(
      catalog.entries.filter((e) => first.some((q) => q.sourceSentence === e.sentence)).map((e) => e.id),
    );
    const next = generateWhisperQuiz(catalog, createRng(2), { excludeSentenceIds: ids });
    for (const q of next) expect(first.map((f) => f.sourceSentence)).not.toContain(q.sourceSentence);
  });

  it("gives the same output for the same seed", () => {
    expect(generateWhisperQuiz(catalog, createRng(1))).toEqual(generateWhisperQuiz(catalog, createRng(1)));
  });

  it("gives different output for seeds 1 and 2", () => {
    expect(generateWhisperQuiz(catalog, createRng(1))).not.toEqual(generateWhisperQuiz(catalog, createRng(2)));
  });

  it("only uses words from the catalog as choices", () => {
    const vocab = new Set(catalog.entries.flatMap((e) => tokenize(e.sentence)));
    for (const q of allQuestions(catalog)) {
      for (const ch of q.choices) for (const w of tokenize(ch)) expect(vocab.has(w)).toBe(true);
    }
  });
});
