import { describe, expect, it } from "vitest";
import { splitSentences, stripMarkdown } from "../src/core/retrieve";
import {
  DISTRACTOR_LENGTH_WINDOW,
  MAX_CHOICE_WORDS,
  MIN_SHARED_CONTENT_WORDS,
  MIN_STEM_CONTENT_WORDS,
  QUIZ_MAX_WORDS,
  QUIZ_MIN_WORDS,
  QUIZ_STOPWORDS,
  appearsIn,
  choicesMatch,
  contentWords,
  displayChoice,
  findTermOffsets,
  inDependentClause,
  isKeyTermCandidate,
  startsWithBackReference,
  stemContentWordCount,
  wordCount,
} from "../src/core/quiz/terms";

const NO_ACRONYMS: ReadonlySet<string> = new Set();
const ACRONYMS: ReadonlySet<string> = new Set(["dna", "atp"]);

describe("constants", () => {
  it("have the documented values", () => {
    expect(QUIZ_MIN_WORDS).toBe(6);
    expect(QUIZ_MAX_WORDS).toBe(35);
    expect(MAX_CHOICE_WORDS).toBe(3);
    expect(MIN_SHARED_CONTENT_WORDS).toBe(2);
    expect(MIN_STEM_CONTENT_WORDS).toBe(4);
    expect(DISTRACTOR_LENGTH_WINDOW).toBe(0.5);
  });
});

describe("QUIZ_STOPWORDS", () => {
  it("contains generic filler and no subject words or acronyms", () => {
    for (const w of ["some", "thing", "called", "often", "large", "three"]) {
      expect(QUIZ_STOPWORDS.has(w)).toBe(true);
    }
    for (const w of ["mitosis", "dna", "atp"]) expect(QUIZ_STOPWORDS.has(w)).toBe(false);
  });
});

describe("findTermOffsets", () => {
  it("returns the span of a whole word", () => {
    const s = "The cell divides.";
    expect(findTermOffsets(s, "cell")).toEqual([{ start: 4, end: 8 }]);
  });

  it("matches case-insensitively and keeps original offsets", () => {
    const s = "Mitosis is a process.";
    expect(findTermOffsets(s, "MITOSIS")).toEqual([{ start: 0, end: 7 }]);
  });

  it("does not match inside a longer word", () => {
    expect(findTermOffsets("The category is large.", "cat")).toEqual([]);
    expect(findTermOffsets("Cells are small.", "cell")).toEqual([]);
  });

  it("matches multi-word terms across spaces and hyphens", () => {
    expect(findTermOffsets("A red blood cell", "red blood")).toEqual([{ start: 2, end: 11 }]);
    expect(findTermOffsets("A red-blood cell", "red blood")).toEqual([{ start: 2, end: 11 }]);
    expect(findTermOffsets("A red - blood cell", "red blood")).toEqual([{ start: 2, end: 13 }]);
  });

  it("rejects a comma or other punctuation gap", () => {
    expect(findTermOffsets("A red, blood cell", "red blood")).toEqual([]);
    expect(findTermOffsets("A red. blood cell", "red blood")).toEqual([]);
  });

  it("returns [] for empty and four-word terms", () => {
    expect(findTermOffsets("a b c d e", "")).toEqual([]);
    expect(findTermOffsets("a b c d e", "   ")).toEqual([]);
    expect(findTermOffsets("one two three four five", "one two three four")).toEqual([]);
  });

  it("accepts a three-word term", () => {
    expect(findTermOffsets("one two three four", "one two three")).toEqual([{ start: 0, end: 13 }]);
  });

  it("returns every non-overlapping occurrence in order", () => {
    expect(findTermOffsets("cell to cell", "cell")).toEqual([
      { start: 0, end: 4 },
      { start: 8, end: 12 },
    ]);
    expect(findTermOffsets("a a a", "a a")).toEqual([{ start: 0, end: 3 }]);
  });
});

describe("appearsIn", () => {
  it("matches stem and plural variants for a single word", () => {
    expect(appearsIn("Many cells divide.", "cell")).toBe(true);
    expect(appearsIn("Plants use photosynthesis.", "photosynthetic")).toBe(true);
  });

  it("does not match unrelated look-alikes", () => {
    expect(appearsIn("The planet spins.", "plant")).toBe(false);
    expect(appearsIn("Mitochondria make energy.", "mitosis")).toBe(false);
  });

  it("uses findTermOffsets for multi-word choices", () => {
    expect(appearsIn("A red blood cell", "red blood")).toBe(true);
    expect(appearsIn("A red, blood cell", "red blood")).toBe(false);
  });

  it("is false for an empty choice", () => {
    expect(appearsIn("anything here", "")).toBe(false);
  });
});

describe("isKeyTermCandidate", () => {
  it("accepts ordinary words of 4+ letters", () => {
    expect(isKeyTermCandidate("mitosis", NO_ACRONYMS)).toBe(true);
    expect(isKeyTermCandidate("  Cell ", NO_ACRONYMS)).toBe(true);
  });

  it("rejects empty, short, and number-only terms", () => {
    expect(isKeyTermCandidate("", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("   ", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("gene", NO_ACRONYMS)).toBe(true);
    expect(isKeyTermCandidate("rna", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("12345", NO_ACRONYMS)).toBe(false);
  });

  it("makes an exception for known acronyms", () => {
    expect(isKeyTermCandidate("DNA", ACRONYMS)).toBe(true);
    expect(isKeyTermCandidate("atp", ACRONYMS)).toBe(true);
    expect(isKeyTermCandidate("DNA", NO_ACRONYMS)).toBe(false);
  });

  it("rejects STOPWORDS and QUIZ_STOPWORDS", () => {
    expect(isKeyTermCandidate("which", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("these", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("called", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("example", NO_ACRONYMS)).toBe(false);
    expect(isKeyTermCandidate("often", NO_ACRONYMS)).toBe(false);
  });

  it("rejects a stopword even if it is listed as an acronym", () => {
    expect(isKeyTermCandidate("some", new Set(["some"]))).toBe(false);
  });
});

describe("displayChoice", () => {
  it("lower-cases and collapses whitespace", () => {
    expect(displayChoice("  Red   BLOOD  cell ", NO_ACRONYMS)).toBe("red blood cell");
  });

  it("upper-cases when every word is an acronym", () => {
    expect(displayChoice("dna", ACRONYMS)).toBe("DNA");
    expect(displayChoice("Atp dna", ACRONYMS)).toBe("ATP DNA");
  });

  it("stays lower case when only some words are acronyms", () => {
    expect(displayChoice("DNA repair", ACRONYMS)).toBe("dna repair");
  });

  it("returns an empty string for an empty term", () => {
    expect(displayChoice("   ", ACRONYMS)).toBe("");
  });
});

describe("choicesMatch", () => {
  it("matches identical choices ignoring case and padding", () => {
    expect(choicesMatch("Cell", " cell ")).toBe(true);
  });

  it("matches plural and stem variants word for word", () => {
    expect(choicesMatch("cell", "cells")).toBe(true);
    expect(choicesMatch("red blood cell", "red blood cells")).toBe(true);
  });

  it("rejects different words or different word counts", () => {
    expect(choicesMatch("plant", "planet")).toBe(false);
    expect(choicesMatch("blood cell", "cell")).toBe(false);
    expect(choicesMatch("", "")).toBe(true);
    expect(choicesMatch("!!", "??")).toBe(false);
  });
});

describe("contentWords", () => {
  it("returns distinct candidate tokens only", () => {
    const set = contentWords("The cell and the Cell divide into DNA copies", ACRONYMS);
    expect([...set].sort()).toEqual(["cell", "copies", "divide", "dna"]);
  });

  it("is empty when no token qualifies", () => {
    expect(contentWords("It is as it was", NO_ACRONYMS).size).toBe(0);
  });
});

describe("startsWithBackReference", () => {
  it.each([
    "It grows quickly in spring.",
    "Its walls are thick.",
    "This is how cells divide.",
    "These cells divide quickly.",
    "They divide quickly.",
    "Their walls are thick.",
    "Those cells divide.",
    "He studied the cell.",
    "She studied the cell.",
    "The products are sugar and oxygen.",
    "The product is sugar.",
    "The result is energy.",
    "The results are clear.",
    "  it lowercase with spaces",
  ])("flags %s", (s) => {
    expect(startsWithBackReference(s)).toBe(true);
  });

  it.each([
    "Mitosis produces two cells.",
    "Item lists are long.",
    "Theory explains this.",
    "Hereditary traits pass on.",
    "The cell divides.",
    "The producers make sugar.",
    "",
  ])("does not flag %s", (s) => {
    expect(startsWithBackReference(s)).toBe(false);
  });
});

describe("inDependentClause", () => {
  it("is true for a span inside a ', which' clause", () => {
    const s = "Plants use chloroplasts, which contain chlorophyll for light.";
    const span = findTermOffsets(s, "chlorophyll")[0];
    expect(span).toBeDefined();
    expect(inDependentClause(s, span!)).toBe(true);
  });

  it("is false for a span in the main clause", () => {
    const s = "Plants use chloroplasts, which contain chlorophyll for light.";
    const span = findTermOffsets(s, "chloroplasts")[0];
    expect(span).toBeDefined();
    expect(inDependentClause(s, span!)).toBe(false);
  });

  it("handles ' that' and ' who' markers", () => {
    const s = "Enzymes are proteins that speed up reactions.";
    expect(inDependentClause(s, findTermOffsets(s, "reactions")[0]!)).toBe(true);
    expect(inDependentClause(s, findTermOffsets(s, "enzymes")[0]!)).toBe(false);
  });

  it("is false when there is no marker", () => {
    const s = "Mitosis produces two cells.";
    expect(inDependentClause(s, { start: 0, end: 7 })).toBe(false);
  });

  it("does not treat a marker prefix as a marker", () => {
    const s = "The thatch roof covers whichever house.";
    expect(inDependentClause(s, { start: 30, end: 35 })).toBe(false);
  });
});

describe("stemContentWordCount", () => {
  it("counts distinct content words remaining after the blank", () => {
    const s = "Mitosis produces two identical daughter cells.";
    const span = findTermOffsets(s, "mitosis")[0]!;
    // produces, identical, daughter, cells ("two" is a quiz stopword)
    expect(stemContentWordCount(s, span, NO_ACRONYMS)).toBe(4);
  });

  it("does not count the blanked term itself", () => {
    const s = "Cells divide, and cells grow.";
    const span = findTermOffsets(s, "divide")[0]!;
    expect(stemContentWordCount(s, span, NO_ACRONYMS)).toBe(2);
  });

  it("counts a short acronym only when it is a known acronym", () => {
    const s = "DNA stores genetic information.";
    const span = findTermOffsets(s, "stores")[0]!;
    expect(stemContentWordCount(s, span, ACRONYMS)).toBe(3);
    expect(stemContentWordCount(s, span, NO_ACRONYMS)).toBe(2);
  });
});

describe("wordCount", () => {
  it("counts runs of letters and digits", () => {
    expect(wordCount("")).toBe(0);
    expect(wordCount("One two-three, four 5.")).toBe(5);
  });
});

describe("retrieve exports used by the quiz", () => {
  it("exports splitSentences and stripMarkdown as functions", () => {
    expect(typeof splitSentences).toBe("function");
    expect(typeof stripMarkdown).toBe("function");
    expect(splitSentences("Cells divide by mitosis. It makes two cells.")).toHaveLength(2);
    expect(stripMarkdown("**bold** text")).toBe("bold text");
  });
});
