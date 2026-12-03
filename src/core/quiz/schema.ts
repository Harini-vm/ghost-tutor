import { z } from "zod";
import { sanitizeAnswer } from "../llm";

/** One question as the LLM must emit it: no sentence text, file name or page number. */
export const RawQuestionSchema = z.object({
  sentenceId: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  choices: z.array(z.string().min(1).max(60)).length(4),
  correctIndex: z.number().int().min(0).max(3),
});
export const QuizResponseSchema = z.array(RawQuestionSchema);
export type RawQuestion = z.infer<typeof RawQuestionSchema>;

export type ExtractResult = { ok: true; value: RawQuestion[] } | { ok: false };

/** Most start positions tried, so hostile input cannot make parsing quadratic. */
const MAX_START_ATTEMPTS = 20;

/** Returns the index just past the bracket that closes the one at `start`, or -1. String contents are skipped. */
function findClosing(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "[" || ch === "{") {
      depth += 1;
    } else if (ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function validate(json: unknown): RawQuestion[] | undefined {
  const asList = Array.isArray(json) ? json : [json];
  const parsed = QuizResponseSchema.safeParse(asList);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Finds the first JSON array or object in `text` that validates (the model may wrap JSON in prose or code
 * fences), after the same mark-stripping `sanitizeAnswer` applies to chat answers. A single object counts as a
 * one-question array. Never throws: returns `{ ok: false }` for any input that does not yield a valid list (4.9).
 */
export function extractAndValidate(text: string): ExtractResult {
  try {
    const clean = sanitizeAnswer(String(text));
    let attempts = 0;
    for (let i = 0; i < clean.length && attempts < MAX_START_ATTEMPTS; i += 1) {
      const ch = clean[i];
      if (ch !== "[" && ch !== "{") continue;
      attempts += 1;
      const end = findClosing(clean, i);
      if (end === -1) continue;
      try {
        const value = validate(JSON.parse(clean.slice(i, end)));
        if (value !== undefined) return { ok: true, value };
      } catch {
        // Not JSON at this position; try the next opening bracket.
      }
    }
  } catch {
    // Fall through to the invalid-output result.
  }
  return { ok: false };
}
