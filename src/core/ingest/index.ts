import { loadChunk } from '../chunks';
/** Maximum characters in a single Chunk's text. */
export const MAX_CHUNK_SIZE = 800;

/** Maximum characters shared between consecutive Chunks of the same page. */
export const CHUNK_OVERLAP = 100;

export interface ParsedPage {
  /** 1-based page number. */
  pageNumber: number;
  text: string;
}

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** Loads pdf.js on demand, so text files never pull it in. A missing or broken chunk throws a ChunkLoadError. */
export function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  return loadChunk(
    () => import('pdfjs-dist'),
    (m) => typeof m?.getDocument === 'function',
  );
}

async function parsePdf(file: File): Promise<ParsedPage[]> {
  const pdfjs = await loadPdfJs();
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  const doc = await task.promise;
  const pages: ParsedPage[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : ''))
        .join('')
        .trim();
      page.cleanup();
      if (text.length > 0) pages.push({ pageNumber: i, text });
    }
  } finally {
    await task.destroy();
  }
  return pages;
}

/**
 * Parse a supported file (.pdf, .md, .txt; case-insensitive) into pages.
 * Pages without extractable text are omitted. Throws an Error with a
 * plain-language message for corrupt files or files with no extractable text.
 * Performs no network calls.
 */
export async function parse(file: File): Promise<ParsedPage[]> {
  const ext = extensionOf(file.name);
  let pages: ParsedPage[];
  try {
    if (ext === '.md' || ext === '.txt') {
      const text = await file.text();
      pages = text.trim().length > 0 ? [{ pageNumber: 1, text }] : [];
    } else if (ext === '.pdf') {
      pages = await parsePdf(file);
    } else {
      throw new Error(
        `"${file.name}" is not a supported file type. Use a PDF, Markdown (.md) or text (.txt) file.`,
      );
    }
  } catch (err) {
    if (ext !== '.md' && ext !== '.txt' && ext !== '.pdf') throw err;
    throw new Error(
      `"${file.name}" could not be read. The file may be damaged or is not a valid ${ext.slice(1).toUpperCase()} file.`,
      { cause: err },
    );
  }
  if (pages.length === 0) {
    throw new Error(`"${file.name}" has no readable text, so there is nothing to study from it.`);
  }
  return pages;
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
