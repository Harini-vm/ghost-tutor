import { addFilesMeta, commitIngestion, createDisc, deleteDisc, listDiscs } from '../../../core/disc';
import type { Disc } from '../../../core/disc';
import type { Chunk } from '../../../core/ingest';
import type { BM25Index } from '../../../core/retrieve';
import type { WorkerRequest, WorkerResponse } from '../../../workers';

export const DEMO_DISC_NAME = 'Demo: Biology';
export const DEMO_DISC_SUBJECT = 'Biology';
export const DEMO_FILE_NAME = 'biology.md';
export const DEMO_LOAD_ERROR =
  "The demo disc couldn't be loaded. Please reload the page and try again.";

/** Chunks and index produced by the ingest pipeline for one run. */
export interface IngestResult {
  chunks: Chunk[];
  index: BM25Index;
}

/** Runs the ingest pipeline on files for a disc; the real one uses the Index_Worker. */
export type IngestRunner = (
  discId: string,
  files: File[],
  onProgress?: (fraction: number) => void,
) => Promise<IngestResult>;

/** Runs `src/workers` in a real Web Worker, the same pipeline Insert Disc uses. */
export const runIngestInWorker: IngestRunner = (discId, files, onProgress) =>
  new Promise<IngestResult>((resolve, reject) => {
    const worker = new Worker(new URL('../../../workers/index.ts', import.meta.url), { type: 'module' });
    const finish = (): void => worker.terminate();
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.fraction);
      } else if (msg.type === 'done') {
        finish();
        resolve({ chunks: msg.chunks, index: msg.index });
      } else if (msg.type === 'fatal-error' || msg.type === 'file-error' || msg.type === 'cancelled') {
        finish();
        reject(new Error(msg.type === 'cancelled' ? 'cancelled' : msg.message));
      }
    };
    worker.onerror = () => {
      finish();
      reject(new Error('The ingest worker failed.'));
    };
    const request: WorkerRequest = { type: 'ingest', discId, files };
    worker.postMessage(request);
  });

/**
 * Creates the demo disc from the bundled notes and ingests it. If the demo disc already exists
 * with files, it is returned unchanged so the button never creates duplicates.
 */
export async function insertDemoDisc(
  file: File,
  runIngest: IngestRunner,
  onProgress?: (fraction: number) => void,
): Promise<Disc> {
  const existing = (await listDiscs()).find((d) => d.name === DEMO_DISC_NAME && d.files.length > 0);
  if (existing) return existing;
  const disc = await createDisc(DEMO_DISC_NAME, DEMO_DISC_SUBJECT);
  try {
    const { chunks, index } = await runIngest(disc.id, [file], onProgress);
    await addFilesMeta(disc.id, [{ name: file.name, size: file.size }]);
    await commitIngestion(disc.id, chunks, index);
  } catch (err) {
    // Do not leave an empty demo disc behind.
    await deleteDisc(disc.id).catch(() => undefined);
    throw err;
  }
  return { ...disc, files: [{ name: file.name, size: file.size }], totalSize: file.size };
}

/** Fetches the bundled demo notes (precached by the PWA, so this works offline). */
export async function fetchDemoFile(): Promise<File> {
  const response = await fetch(`${import.meta.env.BASE_URL}demo/${DEMO_FILE_NAME}`);
  if (!response.ok) throw new Error(DEMO_LOAD_ERROR);
  return new File([await response.text()], DEMO_FILE_NAME, { type: 'text/markdown' });
}
