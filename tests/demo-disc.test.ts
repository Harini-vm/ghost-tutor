import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../src/core/db';
import { listDiscs } from '../src/core/disc';
import { queryTerms, retrieve, search, shouldAnswer, whisperAnswer } from '../src/core/retrieve';
import {
  DEMO_DISC_NAME,
  insertDemoDisc,
  type IngestRunner,
} from '../src/ui/features/insert-disc/demo-disc';
import { createWorkerHandler } from '../src/workers';

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

/** Drives the real Index_Worker handler in-process, as the Web Worker would. */
const runThroughWorkerHandler: IngestRunner = (discId, files) =>
  new Promise((resolveRun, reject) => {
    const handler = createWorkerHandler((m) => {
      if (m.type === 'done') resolveRun({ chunks: m.chunks, index: m.index });
      else if (m.type === 'fatal-error' || m.type === 'file-error') reject(new Error(m.message));
    });
    void handler.handle({ type: 'ingest', discId, files });
  });

function demoFile(): File {
  const text = readFileSync(resolve(process.cwd(), 'public/demo/biology.md'), 'utf8');
  return new File([text], 'biology.md', { type: 'text/markdown' });
}

describe('insertDemoDisc', () => {
  it('ingests the bundled notes: disc, file metadata, chunks and a searchable index', async () => {
    const disc = await insertDemoDisc(demoFile(), runThroughWorkerHandler);

    expect(disc.name).toBe(DEMO_DISC_NAME);
    const stored = (await listDiscs())[0];
    expect(stored?.id).toBe(disc.id);
    expect(stored?.files.map((f) => f.name)).toEqual(['biology.md']);

    const db = await getDb();
    const chunks = await db.getAllFromIndex('chunks', 'discId', disc.id);
    const index = await db.get('indexes', disc.id);
    expect(chunks.length).toBeGreaterThan(0);
    expect(index?.docCount).toBe(chunks.length);
    expect(chunks.map((c) => c.text).join(' ')).toContain('Photosynthesis');

    // The demo disc answers the questions the product promises (including a partial word).
    const hit = search(index!, 'photo');
    const texts = new Map(chunks.map((c) => [c.id, c.text]));
    expect(texts.get(hit[0]!.chunkId)).toMatch(/photosynthesis/i);
  });

  it('answers "what do mitochondria do" with the mitochondria sentence first, not mitosis', async () => {
    const disc = await insertDemoDisc(demoFile(), runThroughWorkerHandler);
    const db = await getDb();
    const chunks = await db.getAllFromIndex('chunks', 'discId', disc.id);
    const index = (await db.get('indexes', disc.id))!;
    const question = 'what do mitochondria do';
    const retrieved = retrieve(index, question, new Map(chunks.map((c) => [c.id, c])));
    const terms = queryTerms(question);
    expect(shouldAnswer(terms, retrieved, retrieved[0]?.score ?? 0)).toBe(true);

    const answer = whisperAnswer(terms, retrieved);
    expect(answer).toMatch(/^Mitochondria/);
    expect(answer).not.toMatch(/mitosis/i);
  });

  it('does not create a second demo disc when loaded again', async () => {
    const first = await insertDemoDisc(demoFile(), runThroughWorkerHandler);
    const second = await insertDemoDisc(demoFile(), runThroughWorkerHandler);
    expect(second.id).toBe(first.id);
    expect(await listDiscs()).toHaveLength(1);
  });

  it('removes the empty disc and rethrows when ingestion fails', async () => {
    const failing: IngestRunner = () => Promise.reject(new Error('worker failed'));
    await expect(insertDemoDisc(demoFile(), failing)).rejects.toThrow('worker failed');
    expect(await listDiscs()).toEqual([]);
  });
});
