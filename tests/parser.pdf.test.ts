// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from '../src/core/ingest';

// Node has no Web Worker, so pdf.js falls back to its in-process "fake worker".
// The workerSrc URL set by parse() is resolved by Vite at build time and does not
// exist on disk under Vitest, so preload the real worker module the way pdf.js
// supports for this case: via globalThis.pdfjsWorker.
beforeAll(async () => {
  // The modern pdf.js build calls Uint8Array.prototype.toHex, which current
  // browsers ship but Node 24 does not. Shim it for the test runtime only.
  const proto = Uint8Array.prototype as Uint8Array & { toHex?: () => string };
  proto.toHex ??= function (this: Uint8Array): string {
    return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
  };
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import(
    'pdfjs-dist/build/pdf.worker.min.mjs'
  );
});

describe('parse: PDF fixture', () => {
  it('extracts text per page with 1-based page numbers', async () => {
    // tests/fixtures/two-page.pdf: page 1 and page 2 each contain one known line.
    const bytes = readFileSync(resolve(process.cwd(), 'tests/fixtures/two-page.pdf'));
    const file = new File([bytes], 'two-page.pdf', { type: 'application/pdf' });

    const pages = await parse(file);

    expect(pages.map((p) => p.pageNumber)).toEqual([1, 2]);
    expect(pages[0]?.text).toBe('Alpha page one photosynthesis');
    expect(pages[1]?.text).toBe('Beta page two mitochondria');
  });
});
