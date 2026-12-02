# Design Document

## Overview

Insert Disc is a client-only ingestion pipeline. A student creates a Disc, adds PDF/Markdown/text files, and the app parses, chunks, indexes (BM25) and persists everything to IndexedDB, with a disc-drive-themed progress UI. There is no backend: all work happens in the renderer and in a single Web Worker.

Given the 2-day hackathon scope, the design favors the smallest correct implementation over configurability:

- One Web Worker handles parsing, chunking and indexing for one ingestion run at a time (no worker pool, no concurrency).
- BM25 is a small hand-written implementation (no new dependency) so it can be serialized to a plain JSON-able object for IndexedDB storage and for the round-trip property.
- `idb` (already a dependency) wraps IndexedDB access in `src/core/db`.
- `pdfjs-dist` (already a dependency) is used for PDF text extraction, running inside the worker.

## Architecture

```mermaid
flowchart LR
    UI["Insert_Disc_UI\n(src/ui/features/insert-disc)"] -- postMessage(files, discId) --> Worker["Index_Worker\n(src/workers)"]
    Worker -- "progress / result / error" --> UI
    Worker --> Ingest["Ingest_Service\n(src/core/ingest)\nParser + Chunker"]
    Worker --> Indexer["Indexer (BM25)\n(src/core/retrieve)"]
    UI --> DiscStore["Disc_Store\n(src/core/disc + src/core/db)"]
    Worker -. "chunks + index (transferable result)" .-> DiscStore
    DiscStore --> IDB[("IndexedDB")]
```

Flow for adding files to a disc:

1. UI validates file extensions and the running total size against `Disc_Size_Limit` before dispatching anything to the worker (Requirement 2).
2. UI posts the raw `File`s (structured-clone-able) and the target `discId` to the Index_Worker.
3. The worker runs Parser → Chunker → Indexer sequentially per file, posting `{ type: "progress", fraction }` messages after each page.
4. On completion the worker posts `{ type: "done", chunks, indexData }`. On a per-file failure it posts `{ type: "file-error", fileName, message }` and continues with remaining files (Requirement 8).
5. The UI hands the result to `Disc_Store`, which writes the Disc metadata, Chunks and serialized index in one IndexedDB transaction (Requirement 7).
6. Cancellation: the UI posts `{ type: "cancel" }`; the worker checks a cancellation flag between pages and stops before starting the next page, posting `{ type: "cancelled" }`. The UI discards the partial result; nothing partial is ever sent to `Disc_Store` (Requirement 6).

Each ingestion run is independent and single-threaded inside the worker, so "WHILE ingestion is running the main thread SHALL remain responsive" (5.2) is satisfied structurally: all parsing/chunking/indexing CPU work happens off the main thread.

## Components and Interfaces

### Parser (`src/core/ingest`)

```ts
interface ParsedPage {
  pageNumber: number; // 1-based
  text: string;
}

interface Parser {
  parse(file: File): Promise<ParsedPage[]>;
}
```

- `.pdf` → `pdfjs-dist`: one `ParsedPage` per PDF page with extractable text; pages with no extractable text are omitted (3.4).
- `.md` / `.txt` → read as UTF-8 via `file.text()`; a single `ParsedPage` with `pageNumber: 1` (3.2).
- Extension matching is case-insensitive (`Supported_File`).
- No `fetch`/`XMLHttpRequest` calls anywhere in this module (3.3) — enforced by code review / grep in CI rather than a runtime check.

### Chunker (`src/core/ingest`)

```ts
interface Chunk {
  fileName: string;
  pageNumber: number;
  startOffset: number; // offset into the page's text
  text: string;
}

function chunkPage(pageText: string, pageNumber: number, fileName: string): Chunk[];
```

Algorithm (word-boundary sliding window):

1. Split `pageText` into word tokens, tracking each token's start/end offset in `pageText`.
2. Greedily accumulate tokens into a chunk until adding the next token would exceed `Max_Chunk_Size` (800).
3. If a single token itself exceeds `Max_Chunk_Size`, hard-split that token every `Max_Chunk_Size` characters (4.2).
4. The next chunk starts `Chunk_Overlap` (100) characters before the previous chunk's end, snapped backward to the nearest word boundary at or before that point, so no chunk exceeds `Max_Chunk_Size` and chunks still cover every character.
5. Drop any chunk that is only whitespace (4.4).
6. Record `startOffset` so `pageText.slice(startOffset, startOffset + text.length) === text` always holds (4.6).

### Indexer / BM25 (`src/core/retrieve`)

```ts
interface IndexedChunkRef {
  chunkId: string;
  termFrequencies: Record<string, number>;
  length: number; // token count, for length normalization
}

interface BM25Index {
  discId: string;
  docCount: number;
  avgDocLength: number;
  docFrequency: Record<string, number>; // term -> number of chunks containing it
  docs: IndexedChunkRef[];
}

interface Indexer {
  build(discId: string, chunks: Chunk[]): BM25Index;
  search(index: BM25Index, query: string, topN?: number): { chunkId: string; score: number }[];
  serialize(index: BM25Index): string; // JSON.stringify under the hood
  deserialize(data: string): BM25Index;
}
```

- Tokenization: lowercase, split on non-alphanumeric runs. Same tokenizer used for indexing and querying.
- Standard BM25 scoring (k1 = 1.2, b = 0.75) over `termFrequencies` / `docFrequency` / `avgDocLength`.
- `BM25Index` is a plain JSON-serializable object (no functions, no Maps) specifically so `serialize`/`deserialize` is a trivial, provably-correct round trip (5.5) and so it can be stored directly as an IndexedDB value.
- Each Disc's index is a separate `BM25Index` object keyed by `discId`; indexes are never merged (5.4).

### Index_Worker (`src/workers`)

Thin message-passing shell with no business logic of its own:

```ts
type WorkerRequest =
  | { type: "ingest"; discId: string; files: File[] }
  | { type: "cancel" };

type WorkerResponse =
  | { type: "progress"; fraction: number } // processed_pages / total_pages, 0..1
  | { type: "file-error"; fileName: string; message: string }
  | { type: "done"; chunks: Chunk[]; index: BM25Index }
  | { type: "cancelled" }
  | { type: "fatal-error"; message: string };
```

The worker computes `total_pages` as the sum of pages across all files (PDF page count via a cheap pdfjs metadata read, 1 for `.md`/`.txt`), then increments `processed_pages` as each page is parsed, so progress is exact rather than estimated (6.2).

### Disc_Store (`src/core/disc` + `src/core/db`)

```ts
interface Disc {
  id: string;
  name: string;
  subject: string;
  files: { name: string; size: number }[];
  totalSize: number;
  createdAt: number;
}

interface DiscStore {
  createDisc(name: string, subject: string): Promise<Disc>;
  listDiscs(): Promise<Disc[]>;
  getDisc(id: string): Promise<Disc | undefined>;
  addFilesMeta(discId: string, files: { name: string; size: number }[]): Promise<void>;
  commitIngestion(discId: string, chunks: Chunk[], index: BM25Index): Promise<void>;
}
```

- `src/core/db` owns a single `idb` database (`ghost-tutor`) with object stores `discs`, `chunks` (indexed by `discId`), and `indexes` (keyed by `discId`, storing the serialized `BM25Index`).
- `createDisc` rejects empty/whitespace `name` or `subject` before touching IndexedDB (1.2); the UI surfaces the rejection as an error message.
- `commitIngestion` writes to `chunks` and `indexes` in one `idb` transaction (7.1); if the transaction aborts, `idb`'s promise rejects and no partial write is visible, so prior data is unchanged (7.3, 8.3).

### Insert_Disc_UI (`src/ui/features/insert-disc`)

- Form for name/subject → calls `DiscStore.createDisc`, shows validation errors inline (1.2).
- File picker / drop zone: filters by extension client-side, shows a per-file error for rejected extensions (2.2) and a size-limit error naming current size and limit when the limit would be exceeded (2.3).
- Progress view: disc-drive spin animation bound to the worker's `progress` fraction, rendered as `Math.round(fraction * 100)`; shows "100% — Disc ready" on `done` (6.1, 6.2, 6.3).
- Cancel button posts `{ type: "cancel" }` and, on the worker's `cancelled` response, discards the in-memory partial result without calling `commitIngestion` (6.4, 6.5).
- Renders `file-error` / `fatal-error` messages as plain text naming the file, never a raw stack trace (8.1, 8.2, 8.4).

## Data Models

```ts
// Disc: one per subject collection
interface Disc {
  id: string;            // crypto.randomUUID()
  name: string;
  subject: string;
  files: { name: string; size: number }[];
  totalSize: number;      // bytes, sum of files[].size
  createdAt: number;      // epoch ms
}

// Chunk: one per text segment
interface Chunk {
  id: string;             // crypto.randomUUID()
  discId: string;
  fileName: string;
  pageNumber: number;     // 1-based
  startOffset: number;    // offset into the source page text
  text: string;            // length <= Max_Chunk_Size (800)
}

// BM25Index: one per disc, fully JSON-serializable
interface BM25Index {
  discId: string;
  docCount: number;
  avgDocLength: number;
  docFrequency: Record<string, number>;
  docs: { chunkId: string; termFrequencies: Record<string, number>; length: number }[];
}
```

IndexedDB layout (via `idb`, database `ghost-tutor`):

| Store     | Key        | Value                         | Indexes          |
|-----------|------------|--------------------------------|-------------------|
| `discs`   | `id`       | `Disc`                         | —                 |
| `chunks`  | `id`       | `Chunk`                        | `discId`          |
| `indexes` | `discId`   | `BM25Index` (already a plain object; `idb` handles (de)serialization under the hood) | — |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The Chunker and the BM25 Indexer are the two pure, input-sensitive pieces of this feature, so they are the properties worth testing with property-based testing. Persistence, UI rendering, file-extension filtering and worker plumbing are covered by unit/integration tests instead (see Testing Strategy).

### Property 1: Chunk reconstruction

For all page texts, every Chunk produced by the Chunker records a `startOffset` such that slicing the page text from `startOffset` for the Chunk's text length equals the Chunk text, and the union of all Chunks' covered ranges includes every non-whitespace character of the page text.

**Validates: Requirements 4.6**

### Property 2: Page validity

For all documents (sequences of pages, each with its own page number) processed by the Chunker, every Chunk produced references a page number that exists in that document.

**Validates: Requirements 4.7**

### Property 3: Chunk size bound

For all page texts, every Chunk produced by the Chunker is non-empty (contains at least one non-whitespace character) and its text length is at most `Max_Chunk_Size` (800 characters).

**Validates: Requirements 4.8, 4.4**

### Property 4: BM25 search finds a containing chunk

For all non-empty sets of Chunks and any term drawn from the text of one of those Chunks, building a BM25 index over the Chunks and searching for that term returns that Chunk in the results with a score greater than zero.

**Validates: Requirements 5.3**

### Property 5: BM25 index serialization round trip

For all BM25 indexes built from a set of Chunks and any query, deserializing a serialized copy of the index and searching it returns the same ranked results (same chunk ids in the same order with the same scores) as searching the original index.

**Validates: Requirements 5.5**

**Property reflection:** the reconstruction property (coverage) already implies well-formed, contiguous chunk boundaries, so no separate overlap/contiguity property is stated. The size-bound property is kept distinct because it constrains an upper limit on individual chunk length rather than coverage, and it also folds in non-emptiness/whitespace-dropping (4.4) rather than stating that as its own property. The BM25 search property and the serialization round-trip property are kept separate because they validate different operations — search correctness versus serialization fidelity — even though both exercise the same `BM25Index` structure.

## Error Handling

- **Validation errors** (blank disc name/subject, unsupported extension, size-limit exceeded): caught synchronously in the UI before any worker/DB call; rendered as inline plain-language messages naming the offending file or field (Requirements 1.2, 2.2, 2.3, 8.4).
- **Per-file parse failures** (corrupt file, no extractable text): caught inside the worker around each file's parse step; reported via a `file-error` message and the worker continues with the next file so one bad file never aborts the run (Requirements 8.1, 8.2). The failing file contributes zero Chunks.
- **Worker-fatal errors** (e.g. an unexpected exception outside the per-file try/catch): reported via `fatal-error`; the UI stops the progress animation and shows a plain-language message, no stack trace (Requirement 8.4).
- **Cancellation** is treated as a controlled stop, not an error: the worker checks a cancellation flag before starting each page, and on cancellation posts `cancelled` instead of `done`. The UI drops the in-memory partial `chunks`/`index` and never calls `commitIngestion`, so the Disc_Store's prior state is untouched (Requirements 6.4, 6.5).
- **Persistence failures**: `commitIngestion`'s single `idb` transaction either fully commits or fully aborts. On rejection, the UI shows a plain-language persistence error; because nothing partial was written, previously persisted Discs/Chunks/indexes remain exactly as they were (Requirements 7.3, 8.3).

## Testing Strategy

**Property-based tests** (fast-check, already a project dependency, `fc.assert(fc.property(...), { numRuns: 100 })` or higher):

- Chunker: `fc.string()` / custom arbitraries for page text (including long unbroken "words" and strings that are entirely whitespace) combined with `fc.integer()` page numbers feed Properties 1–3.
- BM25: arbitraries for small sets of short "chunk" strings (`fc.array(fc.string({ minLength: 1 }), { minLength: 1 })`) feed Property 4 (pick a term from a generated chunk's tokens) and Property 5 (serialize/deserialize round trip after building an index from the same generated chunks).
- Each test is tagged with a comment referencing its design property, for example:
  `// Feature: insert-disc, Property 1: Chunk reconstruction — for all page texts, slicing at startOffset reproduces the chunk text and all non-whitespace characters are covered`
- Each property is implemented as a single property-based test (not split across multiple `it` blocks).

**Unit / example tests** (vitest):

- Disc_Store: create with blank name/subject is rejected (1.2); reload returns previously created discs unchanged, using `fake-indexeddb` or an in-memory `idb` mock (1.3, 7.2).
- File filtering: `.pdf`/`.PDF`/`.md`/`.TXT` accepted, `.docx` rejected with a named error (2.1, 2.2); size-limit boundary cases at limit−1/limit/limit+1 bytes (2.3); file name/size recorded on success (2.4).
- Parser: a small fixture `.pdf` yields one page per page with text and 1-based numbers; a fixture with a blank page omits it (3.1, 3.4); a `.md`/`.txt` fixture yields a single page 1 (3.2).
- Chunker: hard-split of a single word longer than `Max_Chunk_Size` (4.2); overlap is present between consecutive chunks of the same page (4.1) — these mechanics are exercised by targeted examples alongside the properties above.
- Indexer: two discs' indexes never share entries (5.4); building over a disc's chunks produces an index object (5.1).
- Progress: fraction-to-percentage rounding at 0, 0.5, 1, and a rounding edge like 0.005 → 1% vs 0% (6.2); 100%/"ready" state on completion (6.3).
- Worker cancellation: cancel mid-run stops before the next page and the Disc_Store is left untouched by that run (6.4, 6.5).
- Persistence: commit writes disc+chunks+index atomically (7.1); a simulated transaction failure leaves prior data unchanged and surfaces a UI error (7.3, 8.3).
- Bad files: a corrupt fixture produces a named error and ingestion continues with remaining files (8.1); all error messages rendered are plain strings with no stack trace content (8.4).

Not tested by either category, per the requirements themselves: 3.3 (no network calls — verified by code review, e.g. grepping `src/core/ingest` for `fetch`/`XMLHttpRequest`), 5.2 and 6.1 (architectural/visual guarantees, not computable assertions).

## Review Fixes (apply these; they override anything above)

1. BM25 IDF: use the non-negative form idf = ln(1 + (N - n + 0.5) / (n + 0.5)) so every matching chunk scores > 0 (Req 5.3).
2. Prototype-safe maps: create termFrequencies and docFrequency with Object.create(null) and read them with Object.hasOwn(obj, term) ? obj[term] : 0, so terms like "constructor" or "toString" work. Add a unit test indexing and searching the word "constructor".
3. Tokenizer: lowercase, split on /[^\p{L}\p{N}]+/u (Unicode letters/digits) so Tamil/Hindi notes are indexed; drop empty tokens. Property 4 must pick its term from the tokenizer output.
4. Chunker overlap: the next chunk start = previous end - 100, snapped FORWARD to the next word start (overlap <= 100). The start offset MUST strictly increase every iteration (guarantees termination, including for hard-split long words).
5. Chunk ids: the worker assigns id (crypto.randomUUID()) and discId to each Chunk BEFORE indexing; the worker's Chunk type is the same as the Data Models Chunk.
6. pdf.js in the worker: import from "pdfjs-dist" and set GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString(). Add one Vitest test that parses a tiny fixture PDF.
7. Dev dependency: add fake-indexeddb (pinned exact) for Disc_Store tests.
8. Test scope (hackathon): required = Properties 1-5 + unit tests for 1.2, 2.1-2.3, 3.2, Review Fix 2 and 6.4. Mark the remaining unit tests as optional tasks.