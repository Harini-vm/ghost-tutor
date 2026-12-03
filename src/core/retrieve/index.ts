import type { Chunk } from "../ingest";

export interface IndexedChunkRef {
  chunkId: string;
  termFrequencies: Record<string, number>;
  /** Token count, used for length normalization. */
  length: number;
}

/** Per-disc BM25 index. Plain JSON-serializable object. */
export interface BM25Index {
  discId: string;
  docCount: number;
  avgDocLength: number;
  /** term -> number of chunks containing it. */
  docFrequency: Record<string, number>;
  docs: IndexedChunkRef[];
}

const K1 = 1.2;
const B = 0.75;

/** Lowercase and split on runs of non-letter/non-digit characters; drops empty tokens. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

/**
 * True when a query term and a document term count as the same word. Any of:
 * - they are identical;
 * - both are at least 4 characters, the shorter is a prefix of the longer, and the longer is at
 *   most 2 characters longer (plurals: "cell" ~ "cells");
 * - they share a prefix of at least max(5, shorter length - 3) characters.
 * So "photo" and "photosynthetic" match "photosynthesis", but "mitochondria" does not match
 * "mitosis", "plant" does not match "planet", and "cat" never matches "category".
 */
export function termsMatch(q: string, d: string): boolean {
  if (q === d) return true;
  const shorter = q.length <= d.length ? q : d;
  const longer = shorter === q ? d : q;
  if (shorter.length >= 4 && longer.startsWith(shorter) && longer.length - shorter.length <= 2) return true;
  let prefix = 0;
  while (prefix < shorter.length && q[prefix] === d[prefix]) prefix += 1;
  return prefix >= Math.max(5, shorter.length - 3);
}

function lookup(map: Record<string, number>, term: string): number {
  return Object.hasOwn(map, term) ? (map[term] ?? 0) : 0;
}

function toNullProto(map: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  for (const key of Object.keys(map)) out[key] = map[key] ?? 0;
  return out;
}

/** Builds a BM25 index over the chunks of a single disc. */
export function build(discId: string, chunks: Chunk[]): BM25Index {
  const docFrequency: Record<string, number> = Object.create(null);
  const docs: IndexedChunkRef[] = [];
  let totalLength = 0;

  for (const chunk of chunks) {
    const tokens = tokenize(chunk.text);
    const termFrequencies: Record<string, number> = Object.create(null);
    for (const token of tokens) {
      termFrequencies[token] = lookup(termFrequencies, token) + 1;
    }
    for (const term of Object.keys(termFrequencies)) {
      docFrequency[term] = lookup(docFrequency, term) + 1;
    }
    totalLength += tokens.length;
    docs.push({ chunkId: chunk.id, termFrequencies, length: tokens.length });
  }

  return {
    discId,
    docCount: docs.length,
    avgDocLength: docs.length === 0 ? 0 : totalLength / docs.length,
    docFrequency,
    docs,
  };
}

/** Ranks chunks by BM25 score for the query; only chunks with score > 0 are returned. */
export function search(
  index: BM25Index,
  query: string,
  topN?: number,
): { chunkId: string; score: number }[] {
  const queryTokens = [...new Set(tokenize(query))];
  // Expand each query term to the vocabulary terms it matches; each doc term is scored once.
  const vocabulary = Object.keys(index.docFrequency);
  const terms = new Set<string>();
  for (const q of queryTokens) {
    for (const d of vocabulary) if (termsMatch(q, d)) terms.add(d);
  }
  const N = index.docCount;
  const results: { chunkId: string; score: number }[] = [];

  for (const doc of index.docs) {
    let score = 0;
    for (const term of terms) {
      const tf = lookup(doc.termFrequencies, term);
      if (tf === 0) continue;
      const n = lookup(index.docFrequency, term);
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const norm =
        index.avgDocLength === 0 ? 1 : 1 - B + (B * doc.length) / index.avgDocLength;
      score += (idf * (tf * (K1 + 1))) / (tf + K1 * norm);
    }
    if (score > 0) results.push({ chunkId: doc.chunkId, score });
  }

  results.sort((a, b) => b.score - a.score);
  return topN === undefined ? results : results.slice(0, topN);
}

/** Maximum chunks returned per question. */
export const TOP_K = 5;

/**
 * The top BM25 score must be strictly greater than this to call the LLM.
 * 0 means "answer only if topScore > 0"; the Query_Term coverage rule is the real gate.
 */
export const SCORE_THRESHOLD = 0;

export const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "an", "the", "is", "are", "was", "were", "am", "be", "been", "of", "to", "in",
  "on", "for", "and", "or", "how", "why", "what", "when", "where", "who", "which",
  "does", "do", "did", "that", "this", "it", "with", "as", "by", "at", "from",
]);

/** Lowercases, tokenizes, and drops English stopwords. */
export function queryTerms(question: string): string[] {
  return tokenize(question).filter((t) => !STOPWORDS.has(t));
}

/** True when the question is empty or whitespace only. */
export function isBlankQuestion(question: string): boolean {
  return question.trim().length === 0;
}

export interface RetrievedChunk {
  chunkId: string;
  score: number;
  fileName: string;
  pageNumber: number;
  text: string;
}

export interface Citation {
  fileName: string;
  pageNumber: number;
}

/**
 * Retrieves at most TOP_K chunks of the index's disc, joined with chunk text/metadata.
 * Blank questions and stopword-only questions perform no query.
 */
export function retrieve(
  index: BM25Index,
  question: string,
  chunksById: Map<string, Chunk>,
): RetrievedChunk[] {
  if (isBlankQuestion(question)) return [];
  const terms = queryTerms(question);
  if (terms.length === 0) return [];
  const out: RetrievedChunk[] = [];
  for (const hit of search(index, terms.join(" "))) {
    const chunk = chunksById.get(hit.chunkId);
    if (!chunk || chunk.discId !== index.discId) continue;
    out.push({
      chunkId: hit.chunkId,
      score: hit.score,
      fileName: chunk.fileName,
      pageNumber: chunk.pageNumber,
      text: chunk.text,
    });
    if (out.length >= TOP_K) break;
  }
  return out;
}

/**
 * Grounding decision: true means call the LlmBackend, false means show the Silent_Reply.
 * False if there are no terms, fewer than half of the distinct terms are matched
 * (see termsMatch) by a token in the retrieved texts, or topScore does not exceed SCORE_THRESHOLD.
 */
export function shouldAnswer(
  terms: string[],
  retrieved: RetrievedChunk[],
  topScore: number,
): boolean {
  const distinct = new Set(terms);
  if (distinct.size === 0) return false;
  if (!(topScore > SCORE_THRESHOLD)) return false;
  const seen = new Set<string>();
  for (const r of retrieved) for (const tok of tokenize(r.text)) seen.add(tok);
  const tokens = [...seen];
  let covered = 0;
  for (const t of distinct) if (tokens.some((tok) => termsMatch(t, tok))) covered++;
  return covered * 2 >= distinct.size;
}

/** De-duplicates citations by fileName and pageNumber, keeping first-seen order. */
export function dedupeCitations(items: Citation[]): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const { fileName, pageNumber } of items) {
    const key = JSON.stringify([fileName, pageNumber]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ fileName, pageNumber });
  }
  return out;
}

export function serialize(index: BM25Index): string {
  return JSON.stringify(index);
}

/** Parses a serialized index, restoring null-prototype term maps. */
export function deserialize(data: string): BM25Index {
  const raw = JSON.parse(data) as BM25Index;
  return {
    discId: raw.discId,
    docCount: raw.docCount,
    avgDocLength: raw.avgDocLength,
    docFrequency: toNullProto(raw.docFrequency),
    docs: raw.docs.map((d) => ({
      chunkId: d.chunkId,
      termFrequencies: toNullProto(d.termFrequencies),
      length: d.length,
    })),
  };
}

/** Prefix the UI puts before a whisper answer. */
export const WHISPER_PREFIX = "The ghost whispers from your notes:";
/** Most sentences a whisper answer contains. */
export const WHISPER_MAX_SENTENCES = 3;

/** Whisper ranking: an exact term match counts double a prefix/plural match. */
const WHISPER_EXACT_WEIGHT = 2;
const WHISPER_PREFIX_WEIGHT = 1;

/** Fewest words a fragment needs to be quoted in a whisper answer. */
const WHISPER_MIN_WORDS = 3;

/** Strips Markdown from one line-sized fragment. Table separator rows become "". */
export function stripMarkdown(fragment: string): string {
  if (fragment.includes("|")) {
    if (/^[\s|:-]*-[\s|:-]*$/.test(fragment)) return "";
    // A table row reads as one sentence: cells joined with " — ", ending in ".".
    const row = fragment
      .split("|")
      .map((cell) => cell.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim())
      .filter((cell) => cell.length > 0)
      .join(" — ");
    return /[.!?]$/.test(row) || row === "" ? row : `${row}.`;
  }
  return fragment
    .replace(/\*\*|__/g, "")
    .replace(/^\s*#+\s*/, "")
    .replace(/^\s*[-*]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits text into clean sentences. Newlines (so list items, headings and table rows)
 * and sentence punctuation end a sentence. Fragments under WHISPER_MIN_WORDS words are dropped.
 */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map(stripMarkdown)
    .filter((s) => s.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= WHISPER_MIN_WORDS);
}

/**
 * Offline fallback answer, built without an LLM. Picks up to WHISPER_MAX_SENTENCES
 * sentences from the retrieved chunks that match the most distinct query terms, scoring an
 * exact match 2 and a prefix or plural match 1 (ties go to the higher-ranked chunk, then the earlier sentence), and returns them in
 * reading order, joined with spaces. Returns "" when no sentence contains a term.
 */
export function whisperAnswer(terms: string[], retrieved: RetrievedChunk[]): string {
  const wanted = new Set(terms);
  if (wanted.size === 0) return "";
  const seen = new Set<string>();
  const candidates: { sentence: string; score: number; order: number }[] = [];
  let order = 0;
  for (const chunk of retrieved) {
    for (const sentence of splitSentences(chunk.text)) {
      order += 1;
      if (seen.has(sentence)) continue;
      seen.add(sentence);
      const present = new Set(tokenize(sentence));
      let score = 0;
      for (const term of wanted) {
        if (present.has(term)) score += WHISPER_EXACT_WEIGHT;
        else if ([...present].some((tok) => termsMatch(term, tok))) score += WHISPER_PREFIX_WEIGHT;
      }
      if (score > 0) candidates.push({ sentence, score, order });
    }
  }
  const picked = [...candidates]
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, WHISPER_MAX_SENTENCES)
    .sort((a, b) => a.order - b.order);
  if (picked.length === 0) return "";
  return picked.map((c) => c.sentence).join(" ");
}

/**
 * Plain-text version of Markdown notes, using the same rules as whisper answers: table rows become
 * "cell — cell — cell." lines, separator rows and blank lines are dropped, and `|`, `**`, `__`, leading `#`
 * and list markers are removed, and horizontal rules are dropped. Every other line keeps its own line.
 */
export function cleanMarkdownText(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:[-*_]\s*){3,}$/.test(line)) // horizontal rules: "---", "***", "* * *"
    .map(stripMarkdown)
    .filter((line) => line.length > 0)
    .join("\n");
}
