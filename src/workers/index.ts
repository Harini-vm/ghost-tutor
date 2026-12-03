import { chunkPage, loadPdfJs, parse } from '../core/ingest';
import type { Chunk } from '../core/ingest';
import { build } from '../core/retrieve';
import type { BM25Index } from '../core/retrieve';

export type WorkerRequest =
  | { type: 'ingest'; discId: string; files: File[] }
  | { type: 'cancel' };

export type WorkerResponse =
  | { type: 'progress'; fraction: number } // processed_pages / total_pages, 0..1
  | { type: 'file-error'; fileName: string; message: string }
  | { type: 'done'; chunks: Chunk[]; index: BM25Index }
  | { type: 'cancelled' }
  | { type: 'fatal-error'; message: string };

export interface WorkerHandler {
  /** Handles a request. For `ingest`, resolves when the run has finished. */
  handle(request: WorkerRequest): Promise<void>;
  /** Sets the cancel flag; checked before each page. Same as handling a `cancel` request. */
  cancel(): void;
}

const isPdf = (name: string): boolean => name.toLowerCase().endsWith('.pdf');

/** Cheap page count: PDF page count from pdf.js metadata, 1 for .md/.txt. */
async function countPages(file: File): Promise<number> {
  if (!isPdf(file.name)) return 1;
  const pdfjs = await loadPdfJs();
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy();
  }
}

/** Lets pending messages (e.g. `cancel`) be delivered between pages. */
const yieldToEventLoop = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Creates the message handler for the Index_Worker. All output goes through
 * `post`, so it can be driven without a real Worker.
 */
export function createWorkerHandler(post: (message: WorkerResponse) => void): WorkerHandler {
  let cancelled = false;
  let running = false;

  async function ingest(discId: string, files: File[]): Promise<void> {
    cancelled = false;
    try {
      // Total pages are known up front so progress is exact.
      const pageCounts: number[] = [];
      for (const file of files) {
        try {
          pageCounts.push(await countPages(file));
        } catch {
          pageCounts.push(1); // parse() below reports the real problem
        }
      }
      const totalPages = pageCounts.reduce((a, b) => a + b, 0);
      let processedPages = 0;
      const postProgress = (): void =>
        post({
          type: 'progress',
          fraction: totalPages === 0 ? 1 : Math.min(1, processedPages / totalPages),
        });

      const chunks: Chunk[] = [];
      for (const [i, file] of files.entries()) {
        const fileTotal = pageCounts[i] ?? 1;
        const fileStart = processedPages;
        const fileChunks: Chunk[] = [];
        try {
          const pages = await parse(file);
          for (const page of pages) {
            await yieldToEventLoop();
            if (cancelled) {
              post({ type: 'cancelled' });
              return;
            }
            for (const c of chunkPage(page.text, page.pageNumber, file.name)) {
              // Review Fix 5: id and discId are assigned before indexing.
              fileChunks.push({ ...c, id: crypto.randomUUID(), discId });
            }
            processedPages++;
            postProgress();
          }
          chunks.push(...fileChunks);
        } catch (err) {
          // A failing file contributes zero chunks; the run continues.
          const detail = err instanceof Error ? err.message : '';
          const message = detail.includes(file.name)
            ? detail
            : `"${file.name}" could not be processed and was skipped.`;
          post({ type: 'file-error', fileName: file.name, message });
        }
        // Blank/failed pages still count so progress reaches 1.
        if (processedPages !== fileStart + fileTotal) {
          processedPages = fileStart + fileTotal;
          postProgress();
        }
      }

      if (cancelled) {
        post({ type: 'cancelled' });
        return;
      }
      post({ type: 'done', chunks, index: build(discId, chunks) });
    } catch {
      post({
        type: 'fatal-error',
        message: 'Something went wrong while reading your files. Please try again.',
      });
    }
  }

  return {
    cancel() {
      cancelled = true;
    },
    async handle(request) {
      if (request.type === 'cancel') {
        cancelled = true;
        return;
      }
      if (running) {
        post({ type: 'fatal-error', message: 'A disc is already being read. Please wait for it to finish.' });
        return;
      }
      running = true;
      try {
        await ingest(request.discId, request.files);
      } finally {
        running = false;
      }
    },
  };
}

// Wire up as a real Worker only when running inside one.
const scope = globalThis as unknown as {
  WorkerGlobalScope?: unknown;
  postMessage: (message: WorkerResponse) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};
if (typeof scope.WorkerGlobalScope !== 'undefined' && self instanceof (scope.WorkerGlobalScope as typeof Object)) {
  const handler = createWorkerHandler((m) => scope.postMessage(m));
  scope.onmessage = (event) => {
    void handler.handle(event.data);
  };
}
