import { termsMatch, tokenize } from "../retrieve";
import { appearsInRelatedSentence } from "./catalog";
import type { CatalogEntry, SentenceCatalog } from "./catalog";
import {
  appearsIn,
  displayChoice,
  DISTRACTOR_LENGTH_WINDOW,
  findTermOffsets,
  inDependentClause,
  isKeyTermCandidate,
  MIN_STEM_CONTENT_WORDS,
  QUIZ_MAX_WORDS,
  QUIZ_MIN_WORDS,
  startsWithBackReference,
  stemContentWordCount,
  wordCount,
} from "./terms";
import type { TermSpan } from "./terms";
import { answerKey, QUIZ_SIZE } from "./types";
import type { Question } from "./types";

/** Marker that replaces the answer in a prompt. */
const BLANK = "_____";
const DISTRACTOR_COUNT = 3;

/** Deterministic PRNG (mulberry32) so the same seed always produces the same Quiz_Session. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle driven by `rng`; returns a new array. */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

export interface KeyTerm {
  term: string;
  score: number;
}

/** Most top-ranked Key_Terms whose order the seed shuffles. */
export const KEY_TERM_POOL = 10;
/** Weight applied to terms that are in a heading, in bold, or in a table's first column. */
export const EMPHASIS_WEIGHT = 3;

/**
 * Ranks the Disc's terms by tf-idf with document frequency counted per Section:
 * idf = ln(1 + (N - df + 0.5) / (df + 0.5)), score = (1 + ln(tf)) * idf * (emphasised ? 3 : 1).
 * Ties keep first-appearance order.
 */
export function rankKeyTerms(catalog: SentenceCatalog): KeyTerm[] {
  const n = catalog.sections.length;
  const ranked: KeyTerm[] = [];
  for (const [term, tf] of catalog.termFrequency) {
    if (!catalog.concepts.has(term) || !isKeyTermCandidate(term, catalog.acronyms)) continue;
    let df = 0;
    for (const s of catalog.sections) if (s.terms.has(term)) df += 1;
    const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    const weight = catalog.emphasised.has(term) ? EMPHASIS_WEIGHT : 1;
    ranked.push({ term, score: (1 + Math.log(tf)) * idf * weight });
  }
  // Array.prototype.sort is stable, so ties stay in first-appearance order.
  return ranked.sort((a, b) => b.score - a.score);
}

/**
 * The one blanking function. Succeeds only when the term occurs exactly once in the sentence, the
 * occurrence lies inside one blankable range, and the blanked prompt holds no stem variant of it.
 */
export function blankTerm(
  entry: CatalogEntry,
  term: string,
): { prompt: string; span: TermSpan } | undefined {
  const spans = findTermOffsets(entry.sentence, term);
  const span = spans[0];
  if (spans.length !== 1 || span === undefined) return undefined;
  const inside = entry.blankable.some((r) => span.start >= r.start && span.end <= r.end);
  if (!inside) return undefined;
  const prompt = `${entry.sentence.slice(0, span.start)}${BLANK}${entry.sentence.slice(span.end)}`;
  if (appearsIn(prompt, term)) return undefined;
  return { prompt, span };
}

export interface WhisperOptions {
  /** Sentence_Ids that must not be used. */
  excludeSentenceIds?: ReadonlySet<number>;
  /** How many Questions to build; defaults to QUIZ_SIZE. */
  count?: number;
  /** Questions already accepted for the same quiz (e.g. ghost Questions); new ones must not clash with them. */
  priorQuestions?: readonly Question[];
}

/** Stem wording that says the answer is somewhere "found in", "inside" or "within" something. */
const FOUND_IN = /\b(?:found|located|present|occurs?|lives?|happens?)\s+(?:in|inside|within)\b|\b(?:in|inside|within)\s+(?:(?:an?|the|each|every|all|other)\s+)?_____/i;
/** A distractor that is a "cell" word is also a correct place when the heading or stem says "found in". */
const CELL_WORD = "cell";

/**
 * True when `question` clashes with an earlier accepted Question of the same quiz: its stem contains the
 * earlier Answer_Key, or its Answer_Key appears in an earlier stem.
 */
export function clashesWithEarlier(prompt: string, key: string, earlier: readonly Question[]): boolean {
  return earlier.some((q) => appearsIn(prompt, answerKey(q)) || appearsIn(q.prompt, key));
}

interface Candidate {
  entry: CatalogEntry;
  prompt: string;
}

/** Builds up to `count` whisper Questions, deterministically for a given catalog, rng and options. */
export function generateWhisperQuiz(
  catalog: SentenceCatalog,
  rng: () => number,
  options: WhisperOptions = {},
): Question[] {
  const count = options.count ?? QUIZ_SIZE;
  const excluded = options.excludeSentenceIds ?? new Set<number>();
  const used = new Set<number>();
  const ranked = rankKeyTerms(catalog).map((k) => k.term);

  // token -> ids of entries that contain it as a whole word
  const byToken = new Map<string, number[]>();
  for (const e of catalog.entries) {
    for (const t of new Set(tokenize(e.sentence))) {
      const ids = byToken.get(t);
      if (ids === undefined) byToken.set(t, [e.id]);
      else ids.push(e.id);
    }
  }

  // term -> ids of entries in which appearsIn holds (stem variants included), built lazily
  const relatedLookup = new Map<string, number[]>();
  const lookupFor = (term: string): void => {
    if (relatedLookup.has(term)) return;
    relatedLookup.set(
      term,
      catalog.entries.filter((e) => appearsIn(e.sentence, term)).map((e) => e.id),
    );
  };

  const eligibleFor = (term: string): Candidate[] => {
    const out: Candidate[] = [];
    for (const id of byToken.get(term) ?? []) {
      const entry = catalog.entries[id];
      if (entry === undefined || excluded.has(id) || used.has(id)) continue;
      const words = wordCount(entry.sentence);
      if (words < QUIZ_MIN_WORDS || words > QUIZ_MAX_WORDS) continue;
      if (startsWithBackReference(entry.sentence)) continue;
      const blanked = blankTerm(entry, term);
      if (blanked === undefined) continue;
      if (inDependentClause(entry.sentence, blanked.span)) continue;
      if (stemContentWordCount(entry.sentence, blanked.span, catalog.acronyms) < MIN_STEM_CONTENT_WORDS) continue;
      if (entry.heading !== undefined && tokenize(entry.heading).some((w) => termsMatch(term, w))) continue;
      out.push({ entry, prompt: blanked.prompt });
    }
    return out;
  };

  // Candidate order: the first KEY_TERM_POOL terms with an eligible sentence are shuffled by the
  // seed, then the remaining ranked terms follow in rank order.
  const pool: string[] = [];
  const rest: string[] = [];
  for (const term of ranked) {
    if (pool.length < KEY_TERM_POOL && eligibleFor(term).length > 0) pool.push(term);
    else rest.push(term);
  }
  const order = [...shuffle(pool, rng), ...rest];

  const pickDistractors = (answer: string, source: CatalogEntry, prompt: string): string[] | undefined => {
    const min = answer.length * (1 - DISTRACTOR_LENGTH_WINDOW);
    const max = answer.length * (1 + DISTRACTOR_LENGTH_WINDOW);
    const sectionTerms = catalog.sections[source.sectionId]?.terms ?? new Set<string>();
    // A heading word names a category of the answer, so as a distractor it would also be correct.
    const headingTokens = source.heading === undefined ? [] : tokenize(source.heading);
    const cellsAreAnswer = headingTokens.some((w) => termsMatch(CELL_WORD, w)) || FOUND_IN.test(prompt);
    const kept: string[] = [];
    for (const d of ranked) {
      if (d === answer) continue;
      if (d.length < min || d.length > max) continue;
      if (termsMatch(d, answer) || termsMatch(answer, d)) continue;
      if (headingTokens.some((w) => termsMatch(d, w))) continue;
      if (cellsAreAnswer && termsMatch(d, CELL_WORD)) continue;
      if (appearsIn(source.sentence, d)) continue;
      lookupFor(d);
      if (appearsInRelatedSentence(catalog, source, d, relatedLookup)) continue;
      kept.push(d);
    }
    const same = shuffle(
      kept.filter((d) => sectionTerms.has(d)),
      rng,
    );
    const other = shuffle(
      kept.filter((d) => !sectionTerms.has(d)),
      rng,
    );
    const chosen: string[] = [];
    for (const d of [...same, ...other]) {
      if (chosen.length === DISTRACTOR_COUNT) break;
      if (chosen.some((c) => termsMatch(c, d) || termsMatch(d, c))) continue;
      chosen.push(d);
    }
    return chosen.length === DISTRACTOR_COUNT ? chosen : undefined;
  };

  const questions: Question[] = [];
  const earlier = (): Question[] => [...(options.priorQuestions ?? []), ...questions];
  for (const term of order) {
    if (questions.length >= count) break;
    for (const cand of shuffle(eligibleFor(term), rng)) {
      if (clashesWithEarlier(cand.prompt, term, earlier())) continue;
      const distractors = pickDistractors(term, cand.entry, cand.prompt);
      if (distractors === undefined) continue;
      const answer = displayChoice(term, catalog.acronyms);
      const choices = distractors.map((d) => displayChoice(d, catalog.acronyms));
      const correctIndex = Math.floor(rng() * 4);
      choices.splice(correctIndex, 0, answer);
      const question: Question = {
        prompt: cand.prompt,
        choices,
        correctIndex,
        sourceSentence: cand.entry.sentence,
        citation: cand.entry.citation,
      };
      if (cand.entry.heading !== undefined) question.section = cand.entry.heading;
      questions.push(question);
      used.add(cand.entry.id);
      break;
    }
  }
  return questions;
}
