import { describe, expect, it } from "vitest";
import { extractAndValidate } from "../src/core/quiz/schema";

const item = { sentenceId: 3, prompt: "Which sugar feeds the plant?", choices: ["glucose", "oxygen", "protein", "nucleus"], correctIndex: 0 };
const json = JSON.stringify([item]);

describe("extractAndValidate", () => {
  it("parses a bare JSON array", () => {
    expect(extractAndValidate(json)).toEqual({ ok: true, value: [item] });
  });

  it("parses JSON inside a code fence", () => {
    expect(extractAndValidate("```json\n" + json + "\n```")).toEqual({ ok: true, value: [item] });
  });

  it("parses JSON after leading prose", () => {
    const result = extractAndValidate(`Sure! Here are your questions [as requested]:\n${json}\nGood luck.`);
    expect(result).toEqual({ ok: true, value: [item] });
  });

  it("treats a single object as a one-question list", () => {
    expect(extractAndValidate(JSON.stringify(item))).toEqual({ ok: true, value: [item] });
  });

  it.each([
    ["garbage", "I cannot do that."],
    ["empty string", ""],
    ["truncated JSON", json.slice(0, 40)],
    ["wrong choice count", JSON.stringify([{ ...item, choices: ["a", "b"] }])],
    ["correctIndex out of range", JSON.stringify([{ ...item, correctIndex: 4 }])],
    ["missing field", JSON.stringify([{ sentenceId: 1, prompt: "x" }])],
  ])("returns ok:false for %s without throwing", (_name, input) => {
    expect(extractAndValidate(input)).toEqual({ ok: false });
  });
});
