import type { CatalogEntry, SentenceCatalog } from "./catalog";
import { QUIZ_MAX_WORDS, QUIZ_MIN_WORDS, startsWithBackReference, wordCount } from "./terms";

/** Largest number of catalog sentences sent to the model, so the prompt fits a 1B-parameter context. */
export const MAX_CATALOG_SENTENCES = 40;

const SYSTEM_INSTRUCTION =
  "You write multiple-choice quiz questions for a student. You are given numbered sentences from the student's notes. " +
  "Answer ONLY with a JSON array and nothing else. Each item must have exactly these fields: " +
  '{"sentenceId": <number>, "prompt": <string>, "choices": [<4 strings>], "correctIndex": <0-3>}. ' +
  "Rules: " +
  "Refer to a sentence only by its number in sentenceId; never copy the sentence into the JSON. " +
  "Use only sentence numbers from the list. " +
  "The correct choice (choices[correctIndex]) is 1 to 3 words copied exactly from the numbered sentence. " +
  "The other 3 choices are 1 to 3 words that do NOT appear in that sentence. " +
  "The question wording reuses words of the sentence but must not contain the correct choice. " +
  "Use a different sentence for each question.";

/** Sentences usable as a stand-alone quiz source: 6 to 35 words and no back-reference opener. */
function isEligible(entry: CatalogEntry): boolean {
  const words = wordCount(entry.sentence);
  return words >= QUIZ_MIN_WORDS && words <= QUIZ_MAX_WORDS && !startsWithBackReference(entry.sentence);
}

/** Picks `limit` items spread evenly over `items`, keeping their order. Returns all when there are fewer. */
function sampleEvenly<T>(items: readonly T[], limit: number): T[] {
  if (items.length <= limit) return [...items];
  const picked: T[] = [];
  for (let i = 0; i < limit; i += 1) {
    const item = items[Math.floor((i * items.length) / limit)];
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

function formatLine(entry: CatalogEntry): string {
  const sentence = entry.sentence.replace(/\s+/g, " ").trim();
  const heading = entry.heading?.replace(/\s+/g, " ").trim();
  return heading ? `[${entry.id}] (${heading}) ${sentence}` : `[${entry.id}] ${sentence}`;
}

/**
 * Builds the system/user prompt for the Ghost_Generator. The user message lists up to MAX_CATALOG_SENTENCES
 * eligible sentences, evenly sampled across the catalog, one "[id] (Heading) sentence" per line. Nothing outside
 * the catalog is included, so no text of another Disc can reach the model.
 */
export function buildQuizPrompt(catalog: SentenceCatalog): { system: string; user: string } {
  const eligible = catalog.entries.filter(isEligible);
  const lines = sampleEvenly(eligible, MAX_CATALOG_SENTENCES).map(formatLine);
  return {
    system: SYSTEM_INSTRUCTION,
    user: `Sentences:\n\n${lines.join("\n")}\n\nWrite quiz questions as a JSON array.`,
  };
}
