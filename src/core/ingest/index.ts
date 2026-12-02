/** Maximum characters in a single Chunk's text. */
export const MAX_CHUNK_SIZE = 800;

/** Maximum characters shared between consecutive Chunks of the same page. */
export const CHUNK_OVERLAP = 100;

export interface ParsedPage {
  /** 1-based page number. */
  pageNumber: number;
  text: string;
}

export interface Chunk {
  id: string;
  discId: string;
  fileName: string;
  /** 1-based page number. */
  pageNumber: number;
  /** Offset into the source page's text. */
  startOffset: number;
  /** Length <= MAX_CHUNK_SIZE. */
  text: string;
}

const isWs = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/**
 * Split one page of text into overlapping chunks (word-boundary greedy,
 * hard-splitting words longer than MAX_CHUNK_SIZE). The id and discId are
 * assigned later by the worker.
 */
export function chunkPage(
  pageText: string,
  pageNumber: number,
  fileName: string,
): Omit<Chunk, 'id' | 'discId'>[] {
  const n = pageText.length;
  const chunks: Omit<Chunk, 'id' | 'discId'>[] = [];
  const skipWs = (i: number): number => {
    while (i < n && isWs(pageText[i])) i++;
    return i;
  };

  let start = skipWs(0);
  while (start < n) {
    const limit = Math.min(start + MAX_CHUNK_SIZE, n);
    let end = limit;
    if (limit < n && !isWs(pageText[limit])) {
      let w = limit - 1;
      while (w > start && !isWs(pageText[w])) w--;
      if (w > start) end = w; // else: single long word, hard split at limit
    }
    const text = pageText.slice(start, end);
    if (text.trim().length > 0) {
      chunks.push({ fileName, pageNumber, startOffset: start, text });
    }
    if (end >= n) break;

    // Next start: back up by the overlap, then snap forward to a word start.
    let next = Math.max(end - CHUNK_OVERLAP, start + 1);
    if (next < end) {
      if (!isWs(pageText[next]) && !isWs(pageText[next - 1])) {
        while (next < end && !isWs(pageText[next])) next++;
      }
      next = skipWs(next);
    }
    if (next > end || next < end) {
      // Never skip past unread text: if snapping overshot, resume at end.
      if (next > end) next = end;
    }
    next = skipWs(next);
    start = next > start ? next : skipWs(end);
  }
  return chunks;
}
