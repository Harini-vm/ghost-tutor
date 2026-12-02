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
