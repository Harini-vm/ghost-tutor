import { STOPWORDS, termsMatch, tokenize } from "../retrieve";
import type { Choice } from "./types";

export const QUIZ_MIN_WORDS = 6;
export const QUIZ_MAX_WORDS = 35;
export const MAX_CHOICE_WORDS = 3;
export const MIN_SHARED_CONTENT_WORDS = 2;
/** Fewest content words the stem must keep after the blank is inserted. */
export const MIN_STEM_CONTENT_WORDS = 4;
/**
 * A distractor's length must lie within [answer * (1 - W), answer * (1 + W)] characters.
 * If the biology fixture test cannot reach 5 questions per seed, relax this first (0.5 -> 0.6).
 */
export const DISTRACTOR_LENGTH_WINDOW = 0.5;

/**
 * Generic English filler that is never a good quiz answer or distractor, used in addition to
 * STOPWORDS. General-purpose only: no subject-specific words, no acronyms.
 */
export const QUIZ_STOPWORDS: ReadonlySet<string> = new Set([
  // determiners and quantifiers
  "some", "many", "most", "much", "more", "less", "each", "every", "other", "another", "such",
  "both", "either", "neither", "several", "various", "certain", "any", "all", "few", "own", "same",
  // generic nouns
  "thing", "things", "example", "examples", "kind", "kinds", "type", "types", "part", "parts",
  "way", "ways", "lot", "lots", "number", "amount", "form", "forms", "case", "cases", "result",
  "results", "process", "processes", "something", "anything", "everything", "nothing",
  // light verbs and auxiliaries
  "called", "make", "makes", "made", "making", "have", "has", "had", "having", "can", "could",
  "will", "would", "should", "may", "might", "must", "also", "used", "uses", "using", "use",
  "found", "known", "takes", "take", "taken", "gets", "get", "gives", "give", "given", "need",
  "needs", "help", "helps", "allow", "allows", "keep", "keeps", "become", "becomes",
  // adverbs, prepositions and connectives
  "often", "usually", "always", "never", "sometimes", "generally", "typically", "then", "than",
  "there", "here", "when", "while", "after", "before", "during", "between", "into", "onto",
  "across", "inside", "outside", "through", "within", "without", "about", "above", "below",
  "under", "over", "also", "just", "only", "very", "even", "still", "because", "since", "until",
  "though", "although", "however", "therefore", "thus", "these", "those", "their", "them",
  "they", "its", "his", "her", "she", "him", "you", "your", "our", "but", "not", "nor", "yet",
  "so", "if", "whose", "whom", "whether",
  // vague adjectives
  "large", "small", "big", "little", "basic", "typical", "common", "main", "major", "minor",
  "simple", "different", "similar", "important", "special", "specific", "general", "whole",
  "good", "great", "new", "old", "high", "low", "long", "short",
  // number words
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "twenty",
  "thirty", "forty", "fifty", "hundred", "thousand", "million", "first", "second", "third",
]);

/** A half-open character range [start, end) in a sentence string. */
export interface TermSpan {
  start: number;
  end: number;
}

interface WordSpan {
  word: string;
  start: number;
  end: number;
}

function sentenceWords(text: string): WordSpan[] {
  const out: WordSpan[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    out.push({ word: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * The one function that finds a term in a sentence: whole-word, case-insensitive match of a run
 * of 1..MAX_CHOICE_WORDS words, adjacent and in order, with only whitespace and/or hyphens
 * between matched words. Returns non-overlapping spans in order; [] for an empty or too-long term.
 */
export function findTermOffsets(sentence: string, term: string): TermSpan[] {
  const wanted = tokenize(term);
  if (wanted.length === 0 || wanted.length > MAX_CHOICE_WORDS) return [];
  const words = sentenceWords(sentence);
  const spans: TermSpan[] = [];
  let i = 0;
  while (i + wanted.length <= words.length) {
    let ok = true;
    for (let k = 0; k < wanted.length && ok; k++) {
      const w = words[i + k];
      if (w === undefined || w.word !== wanted[k]) {
        ok = false;
        break;
      }
      if (k > 0) {
        const prev = words[i + k - 1];
        if (prev === undefined || !/^[\s-]*$/.test(sentence.slice(prev.end, w.start))) ok = false;
      }
    }
    if (ok) {
      const first = words[i];
      const last = words[i + wanted.length - 1];
      if (first !== undefined && last !== undefined) spans.push({ start: first.start, end: last.end });
      i += wanted.length;
    } else {
      i += 1;
    }
  }
  return spans;
}

/**
 * Like findTermOffsets for a single-word `choice`, but also true when any sentence word satisfies
 * termsMatch (plural/stem variants); multi-word choices use findTermOffsets only.
 */
export function appearsIn(text: string, choice: string): boolean {
  const wanted = tokenize(choice);
  if (wanted.length === 0) return false;
  if (wanted.length === 1) {
    const q = wanted[0] ?? "";
    return tokenize(text).some((w) => termsMatch(q, w));
  }
  return findTermOffsets(text, choice).length > 0;
}

/** Key_Term filter, applied to Key_Terms and distractors alike. */
export function isKeyTermCandidate(term: string, acronyms: ReadonlySet<string>): boolean {
  const t = term.trim().toLowerCase();
  if (t.length === 0) return false;
  if (STOPWORDS.has(t) || QUIZ_STOPWORDS.has(t)) return false;
  if (!/\p{L}/u.test(t)) return false;
  return t.length >= 4 || acronyms.has(t);
}

/** Choice display form: trimmed, whitespace-collapsed, lower case unless every word is an acronym. */
export function displayChoice(term: string, acronyms: ReadonlySet<string>): Choice {
  const words = term.trim().split(/\s+/).filter((w) => w.length > 0);
  const lower = words.map((w) => w.toLowerCase());
  const allAcronyms = lower.length > 0 && lower.every((w) => acronyms.has(w));
  return (allAcronyms ? lower.map((w) => w.toUpperCase()) : lower).join(" ");
}

/** True when two Choices count as the same answer. */
export function choicesMatch(a: Choice, b: Choice): boolean {
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (na === nb) return true;
  const ta = tokenize(na);
  const tb = tokenize(nb);
  if (ta.length === 0 || ta.length !== tb.length) return false;
  return ta.every((w, i) => termsMatch(w, tb[i] ?? ""));
}

/** Distinct Content words of a sentence or prompt (tokens passing isKeyTermCandidate). */
export function contentWords(text: string, acronyms: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const tok of tokenize(text)) if (isKeyTermCandidate(tok, acronyms)) out.add(tok);
  return out;
}

const BACK_REFERENCE =
  /^\s*(?:it|its|this|these|they|their|those|he|she|such|both|here|then|therefore|thus|as a result|the products?|the results?)(?![\p{L}\p{N}])/iu;

/** True when a sentence opens with a reference to earlier text (minimum opener list plus a few more). */
export function startsWithBackReference(sentence: string): boolean {
  return BACK_REFERENCE.test(sentence);
}

/**
 * True when `span` lies at or after the first relative-clause marker (", which/who/whom/whose",
 * " that/who/which"). Conservative: skips the sentence when in doubt. A span before any marker
 * (the main clause) returns false.
 */
export function inDependentClause(sentence: string, span: TermSpan): boolean {
  const marker = /,\s*(?:which|who|whom|whose)(?![\p{L}\p{N}])|\s(?:that|who|which)(?![\p{L}\p{N}])/iu.exec(
    sentence,
  );
  if (marker === null) return false;
  return span.start >= marker.index;
}

/** Number of distinct content words left in the stem after `span` is blanked. */
export function stemContentWordCount(
  sentence: string,
  span: TermSpan,
  acronyms: ReadonlySet<string>,
): number {
  const stem = `${sentence.slice(0, span.start)} _ ${sentence.slice(span.end)}`;
  return contentWords(stem, acronyms).size;
}

/** Number of words (runs of letters/digits) in a sentence. */
export function wordCount(sentence: string): number {
  return tokenize(sentence).length;
}
