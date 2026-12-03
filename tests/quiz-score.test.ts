import { describe, expect, it } from "vitest";
import { scoreMessage } from "../src/core/quiz/generator";

describe("scoreMessage", () => {
  it.each([
    [5, 5, "the spirits are delighted"],
    [4, 5, "the spirits are pleased"],
    [3, 5, "the spirits are patient"],
    [2, 5, "the spirits are restless"],
  ] as const)("(%i, %i) is %s", (s, n, message) => {
    expect(scoreMessage(s, n)).toBe(message);
  });

  it("puts band edges in the higher band", () => {
    expect(scoreMessage(8, 10)).toBe("the spirits are pleased");
    expect(scoreMessage(5, 10)).toBe("the spirits are patient");
    expect(scoreMessage(4, 10)).toBe("the spirits are restless");
  });

  it("treats an empty session as restless", () => {
    expect(scoreMessage(0, 0)).toBe("the spirits are restless");
  });
});
