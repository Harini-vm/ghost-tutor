// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createWorkerHandler } from '../src/workers';
import type { WorkerResponse } from '../src/workers';

// Same pdf.js setup as parser.pdf.test.ts (no Web Worker under Node).
beforeAll(async () => {
  const proto = Uint8Array.prototype as Uint8Array & { toHex?: () => string };
  proto.toHex ??= function (this: Uint8Array): string {
    return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
  };
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import(
    'pdfjs-dist/build/pdf.worker.min.mjs'
  );
});

describe('worker cancellation', () => {
  it('stops before the next page, posts cancelled, and never posts done', async () => {
    const bytes = readFileSync(resolve(process.cwd(), 'tests/fixtures/two-page.pdf'));
    const file = new File([bytes], 'two-page.pdf', { type: 'application/pdf' });

    const messages: WorkerResponse[] = [];
    // eslint-disable-next-line prefer-const
    let handler: ReturnType<typeof createWorkerHandler>;
    handler = createWorkerHandler((m) => {
      messages.push(m);
      // Cancel as soon as the first page has been processed (mid-run).
      if (m.type === 'progress' && messages.filter((x) => x.type === 'progress').length === 1) {
        void handler.handle({ type: 'cancel' });
      }
    });

    await handler.handle({ type: 'ingest', discId: 'disc-1', files: [file] });

    const types = messages.map((m) => m.type);
    expect(types).toEqual(['progress', 'cancelled']);
    expect(types).not.toContain('done');
    const first = messages[0];
    expect(first?.type === 'progress' && first.fraction).toBe(0.5);
  });
});
