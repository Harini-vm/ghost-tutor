import { describe, expect, it } from "vitest";
import {
  MODEL_ID_F16,
  MODEL_ID_F32,
  SILENT_REPLY,
  buildPrompt,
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
