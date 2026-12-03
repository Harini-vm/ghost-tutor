import { describe, expect, it } from "vitest";
import {
  MODEL_ID_F16,
  MODEL_ID_F32,
  SILENT_REPLY,
  appendToken,
  buildPrompt,
  sanitizeAnswer,
  selectModelId,
} from "../src/core/llm";

describe("buildPrompt", () => {
  it("grounds a single-chunk prompt (Req 2.1, 2.2, 2.5)", () => {
    const p = buildPrompt("What is mitosis?", [{ text: "Mitosis is cell division." }]);
    expect(p.system).toContain("using only the provided Chunks");
    expect(p.system).toContain(`reply with exactly: "${SILENT_REPLY}"`);
    expect(p.user).toContain("Mitosis is cell division.");
    expect(p.user).toContain("What is mitosis?");
  });

  it("includes every chunk, labelled, in order for multiple chunks", () => {
    const p = buildPrompt("Q?", [
      { text: "alpha text", fileName: "a.pdf", pageNumber: 2 },
      { text: "beta text" },
      { text: "gamma text", fileName: "c.md" },
    ]);
    for (const t of ["alpha text", "beta text", "gamma text"]) expect(p.user).toContain(t);
    expect(p.user).toContain("[Chunk 1 (file: a.pdf, page: 2)]");
    expect(p.user).toContain("[Chunk 2]");
    expect(p.user).toContain("[Chunk 3 (file: c.md)]");
    expect(p.user.indexOf("alpha text")).toBeLessThan(p.user.indexOf("beta text"));
    expect(p.user.indexOf("gamma text")).toBeLessThan(p.user.indexOf("Question: Q?"));
    expect(p.system).toContain(SILENT_REPLY);
  });
});

describe("selectModelId", () => {
  it("returns the f16 model when shader-f16 is available", () => {
    expect(selectModelId(true)).toBe("Llama-3.2-1B-Instruct-q4f16_1-MLC");
    expect(selectModelId(true)).toBe(MODEL_ID_F16);
  });

  it("returns the f32 model when shader-f16 is unavailable", () => {
    expect(selectModelId(false)).toBe("Llama-3.2-1B-Instruct-q4f32_1-MLC");
    expect(selectModelId(false)).toBe(MODEL_ID_F32);
  });
});

describe("buildPrompt with Markdown notes", () => {
  const tableNotes = {
    text: "| Organelle | Function |\n| --- | --- |\n| **Mitochondria** | Release usable energy |",
    fileName: "bio.md",
    pageNumber: 1,
  };

  it("gives the model a table row as one plain sentence, with no pipes or bold marks", () => {
    const p = buildPrompt("What do mitochondria do?", [tableNotes]);
    expect(p.user).toContain("Mitochondria — Release usable energy.");
    expect(p.user).not.toContain("|");
    expect(p.user).not.toContain("**");
    expect(p.user).not.toContain("---");
  });

  it("strips headings, list markers and underscore marks from the notes", () => {
    const p = buildPrompt("Q?", [{ text: "# Cells\n\n- **Cells** are __small__ units.\n* Mitosis divides cells." }]);
    expect(p.user).toContain("[Chunk 1]\nCells\nCells are small units.\nMitosis divides cells.");
    expect(p.user).not.toMatch(/[#_*|]/);
  });

  it("leaves plain notes and the question untouched", () => {
    const p = buildPrompt("Is 2 | 3 a tutor's question?", [{ text: "Mitosis is cell division." }]);
    expect(p.user).toContain("Mitosis is cell division.");
    expect(p.user).toContain("Question: Is 2 | 3 a tutor's question?");
  });

  it("asks for short plain answers, and keeps the grounding rules", () => {
    const { system } = buildPrompt("Q?", [{ text: "x" }]);
    expect(system).toContain("Answer in 1-3 short plain sentences. No Markdown, no tables, no bullet points.");
    expect(system).toContain("using only the provided Chunks");
    expect(system).toContain(`reply with exactly: "${SILENT_REPLY}"`);
  });
});

describe("sanitizeAnswer (streamed text)", () => {
  it("removes bold marks, underscore marks and table pipes", () => {
    expect(sanitizeAnswer("| **Mitochondria** | Release usable energy |")).toBe("Mitochondria Release usable energy ");
    expect(sanitizeAnswer("__Cells__ divide")).toBe("Cells divide");
  });

  it("copes with a mark split across tokens: the answer is cleaned after every token", () => {
    const tokens = ["The ", "*", "*Mito", "chondria", "** ", "make", " | energy"];
    const shown = tokens.reduce((answer, token) => sanitizeAnswer(appendToken(answer, token)), "");
    expect(shown).toBe("The Mitochondria make energy");
  });

  it("keeps newlines and ordinary punctuation", () => {
    expect(sanitizeAnswer("One.\nTwo, (three) 2*3")).toBe("One.\nTwo, (three) 2*3");
  });
});
