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
  const terms = [...new Set(tokenize(query))];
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

