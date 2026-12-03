import type { LlmBackend } from "../llm";
import { termsMatch } from "../retrieve";
import { appearsInRelatedSentence } from "./catalog";
import type { SentenceCatalog } from "./catalog";
import { buildQuizPrompt } from "./prompt";
import { extractAndValidate } from "./schema";
import type { RawQuestion } from "./schema";
import {
  MAX_CHOICE_WORDS,
  MIN_SHARED_CONTENT_WORDS,
  MIN_STEM_CONTENT_WORDS,
  QUIZ_MAX_WORDS,
  QUIZ_MIN_WORDS,
  appearsIn,
  choicesMatch,
  contentWords,
  displayChoice,
  findTermOffsets,
  inDependentClause,
  startsWithBackReference,
  stemContentWordCount,
  wordCount,
} from "./terms";
import { QUIZ_SIZE } from "./types";
import type { Question } from "./types";

/** Seconds the Ghost_Generator waits for the LlmBackend before falling back to whisper. */
export const GHOST_TIMEOUT_SECONDS = 60;

export interface GhostProgress {
  elapsedSeconds: number;
  charsReceived: number;
}

function normalise(choice: string): string {
  return choice.trim().replace(/\s+/g, " ");
}

/** Number of words of `a` that termsMatch some word of `b`. */
function sharedCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let n = 0;
  for (const x of a) {
    for (const y of b) {
      if (termsMatch(x, y)) {
        n += 1;
        break;
      }
    }
  }
  return n;
}

/**
 * Accepts a RawQuestion only if all seven grounding rules in the design hold; otherwise returns undefined.
 * The Question's sentence, citation and section come from the catalog entry, never from the model.
 */
export function acceptQuestion(raw: RawQuestion, catalog: SentenceCatalog): Question | undefined {
  const entry = catalog.entries[raw.sentenceId];
  if (entry === undefined) return undefined;

  const choices = raw.choices.map(normalise);
  const key = choices[raw.correctIndex];
  if (key === undefined || choices.length !== 4) return undefined;

  // Rule 2: 1 to MAX_CHOICE_WORDS words, not empty.
  for (const c of choices) {
    const words = c.split(" ").filter((w) => w.length > 0).length;
    if (words < 1 || words > MAX_CHOICE_WORDS) return undefined;
  }

  // Rule 3: the Answer_Key occurs in the cited sentence itself.
  const span = findTermOffsets(entry.sentence, key)[0];
  if (span === undefined) return undefined;

  // Rule 1: sentence eligibility.
  const words = wordCount(entry.sentence);
  if (words < QUIZ_MIN_WORDS || words > QUIZ_MAX_WORDS) return undefined;
  if (startsWithBackReference(entry.sentence)) return undefined;
  if (inDependentClause(entry.sentence, span)) return undefined;
  if (stemContentWordCount(entry.sentence, span, catalog.acronyms) < MIN_STEM_CONTENT_WORDS) return undefined;

  // Rule 4: no distractor appears in the sentence.
  const distractors = choices.filter((_, i) => i !== raw.correctIndex);
  if (distractors.some((d) => appearsIn(entry.sentence, d))) return undefined;

  // Rule 5: pairwise distinct, including stem variants.
  for (let i = 0; i < choices.length; i += 1) {
    for (let j = i + 1; j < choices.length; j += 1) {
      const a = choices[i];
      const b = choices[j];
      if (a === undefined || b === undefined || choicesMatch(a, b)) return undefined;
    }
  }

  // Rule 6: the prompt shares content words with the sentence and does not give the answer away.
  const promptWords = contentWords(raw.prompt, catalog.acronyms);
  if (sharedCount(promptWords, entry.content) < MIN_SHARED_CONTENT_WORDS) return undefined;
  if (appearsIn(raw.prompt, key)) return undefined;

  // Rule 7: no distractor appears in a related sentence.
  if (distractors.some((d) => appearsInRelatedSentence(catalog, entry, d))) return undefined;

  const question: Question = {
    prompt: raw.prompt.trim(),
    choices: choices.map((c) => displayChoice(c, catalog.acronyms)),
    correctIndex: raw.correctIndex,
    sourceSentence: entry.sentence,
    citation: entry.citation,
  };
  if (entry.heading !== undefined) question.section = entry.heading;
  return question;
}

/**
 * Asks `backend` for ghost Questions built from `catalog`. Resolves with the accepted Questions, or [] (never
 * rejects) on invalid or empty output, an error, the GHOST_TIMEOUT_SECONDS timeout, or an abort by `signal`.
 */
export async function generateGhostQuiz(
  backend: LlmBackend,
  catalog: SentenceCatalog,
  signal: AbortSignal,
  onProgress: (p: GhostProgress) => void,
): Promise<Question[]> {
  if (signal.aborted) return [];

  const controller = new AbortController();
  const abort = (): void => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, GHOST_TIMEOUT_SECONDS * 1000);
  const started = Date.now();
  let buffer = "";

  try {
    await backend.generate(buildQuizPrompt(catalog), {
      signal: controller.signal,
      onToken: (token) => {
        if (controller.signal.aborted) return;
        buffer += token;
        onProgress({
          elapsedSeconds: Math.floor((Date.now() - started) / 1000),
          charsReceived: buffer.length,
        });
      },
    });
    if (controller.signal.aborted) return [];

    const parsed = extractAndValidate(buffer);
    if (!parsed.ok) return [];

    const questions: Question[] = [];
    const used = new Set<number>();
    for (const raw of parsed.value) {
      if (questions.length >= QUIZ_SIZE) break;
      if (used.has(raw.sentenceId)) continue;
      const q = acceptQuestion(raw, catalog);
      if (q === undefined) continue;
      used.add(raw.sentenceId);
      questions.push(q);
    }
    return questions;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
