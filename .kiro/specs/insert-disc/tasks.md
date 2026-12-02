# Implementation Plan: Insert Disc

## Overview

TypeScript implementation of the client-only ingestion pipeline: shared types, Chunker, BM25 Indexer, Parser, Disc_Store (IndexedDB via `idb`), Index_Worker, and the Insert_Disc_UI. Pure logic (Chunker, BM25) is built and tested first, then persistence, then the worker and UI wiring. The "Review Fixes" section in design.md overrides earlier design text and is applied in the tasks below. Required tests are Properties 1-5 plus unit tests for 1.2, 2.1-2.3, 3.2, the "constructor" term, the fixture PDF parse, and 6.4. All other tests are optional.

## Tasks

- [x] 1. Set up dependencies and shared types
  - Add `fake-indexeddb` as a pinned exact dev dependency in package.json (no `^` or `~`)
  - Define `Chunk` (with `id`, `discId`, `fileName`, `pageNumber`, `startOffset`, `text`) and `ParsedPage` in `src/core/ingest/index.ts`
  - Define `BM25Index` and the `Disc` type in their modules (`src/core/retrieve/index.ts`, `src/core/disc/index.ts`); export the constants `MAX_CHUNK_SIZE = 800`, `CHUNK_OVERLAP = 100`, `DISC_SIZE_LIMIT = 52_428_800`
  - Confirm Vitest and fast-check are available and runnable with `vitest --run`
  - _Requirements: 4.1, 4.3, 2.3, 5.1_

- [x] 2. Implement the Chunker
  - [x] 2.1 Implement `chunkPage(pageText, pageNumber, fileName)` in `src/core/ingest`
    - Word-boundary greedy accumulation up to `MAX_CHUNK_SIZE`; hard-split any single token longer than 800 characters
    - Review Fix 4: next start = previous end - 100, snapped FORWARD to the next word start (overlap <= 100); the start offset MUST strictly increase on every iteration so the loop always terminates, including for hard-split long words
    - Drop whitespace-only chunks; record `startOffset` so `pageText.slice(startOffset, startOffset + text.length) === text`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

  - [x] 2.2 Write property test for chunk reconstruction
    - File: `tests/chunker.property.test.ts`; use arbitraries that include long unbroken words and whitespace-only strings
    - **Property 1: Chunk reconstruction**
    - **Validates: Requirements 4.6**

  - [x] 2.3 Write property test for page validity
    - **Property 2: Page validity**
    - **Validates: Requirements 4.7**

  - [x] 2.4 Write property test for chunk size bound
    - **Property 3: Chunk size bound**
    - **Validates: Requirements 4.8, 4.4**

- [x] 3. Implement the BM25 Indexer
  - [x] 3.1 Implement tokenizer, `build`, `search`, `serialize`, `deserialize` in `src/core/retrieve`
    - Review Fix 3: tokenizer lowercases and splits on `/[^\p{L}\p{N}]+/u`, dropping empty tokens; export it for reuse by tests
    - Review Fix 1: idf = ln(1 + (N - n + 0.5) / (n + 0.5)); k1 = 1.2, b = 0.75
    - Review Fix 2: create `termFrequencies` and `docFrequency` with `Object.create(null)` and read with `Object.hasOwn(obj, term) ? obj[term] : 0`
    - Keep the index a plain JSON-serializable object, one index per `discId`
    - _Requirements: 5.1, 5.3, 5.4, 5.5_

  - [x] 3.2 Write property test for BM25 search finds a containing chunk
    - File: `tests/bm25.property.test.ts`; pick the term from the tokenizer output of a generated chunk (Review Fix 3)
    - **Property 4: BM25 search finds a containing chunk**
    - **Validates: Requirements 5.3**

  - [x] 3.3 Write property test for BM25 serialization round trip
    - **Property 5: BM25 index serialization round trip**
    - **Validates: Requirements 5.5**

  - [x] 3.4 Write unit test indexing and searching the word "constructor"
    - Also cover "toString" to confirm prototype-safe maps
    - File: `tests/bm25.test.ts`
    - _Requirements: 5.3_

  - [ ]* 3.5 Write unit test that two discs' indexes never share entries
    - _Requirements: 5.4_

- [ ] 4. Implement the Parser
  - [x] 4.1 Implement `parse(file)` in `src/core/ingest`
    - Case-insensitive extension dispatch; `.md`/`.txt` read as UTF-8 via `file.text()` into one page numbered 1
    - `.pdf` via `pdfjs-dist`; Review Fix 6: `GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString()`
    - Omit pages with no extractable text; throw a plain-language error for corrupt files and for files with no extractable text; no network calls in this module
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 8.1, 8.2_

  - [x] 4.2 Write unit test for `.md`/`.txt` parsing
    - Verify a single page numbered 1 and that `.TXT` / `.MD` are accepted
    - File: `tests/parser.test.ts`
    - _Requirements: 3.2_

  - [ ] 4.3 Write Vitest test that parses a tiny fixture PDF
    - Add a small fixture PDF under `tests/fixtures/`; assert 1-based page numbers and text extraction
    - _Requirements: 3.1_

  - [ ]* 4.4 Write unit tests for blank-page omission and corrupt-file errors
    - _Requirements: 3.4, 8.1, 8.2_

- [ ] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement Disc_Store and IndexedDB layer
  - [x] 6.1 Implement `src/core/db` and `src/core/disc`
    - `idb` database `ghost-tutor` with stores `discs` (key `id`), `chunks` (key `id`, index `discId`), `indexes` (key `discId`)
    - `createDisc` (rejects blank name/subject before touching the DB; id via `crypto.randomUUID()`), `listDiscs`, `getDisc`, `addFilesMeta`, `commitIngestion` (chunks + index + disc metadata in one transaction)
    - _Requirements: 1.1, 1.2, 1.3, 2.4, 7.1, 7.2, 7.3, 8.3_

  - [x] 6.2 Write unit tests for Disc_Store with `fake-indexeddb`
    - Blank or whitespace name/subject is rejected and no Disc is created
    - Created discs are returned unchanged by a fresh `listDiscs`
    - File: `tests/disc-store.test.ts`
    - _Requirements: 1.1, 1.2, 1.3_

  - [ ]* 6.3 Write unit tests for atomic commit and failure rollback
    - A simulated transaction failure leaves prior data unchanged
    - _Requirements: 7.1, 7.3, 8.3_

- [x] 7. Implement the Index_Worker
  - [x] 7.1 Implement the worker in `src/workers/index.ts`
    - Handle `ingest` and `cancel` requests; compute `total_pages` up front, parse each file, chunk each page, post `progress` (processed_pages / total_pages) after each page
    - Review Fix 5: assign `id` (`crypto.randomUUID()`) and `discId` to every Chunk BEFORE building the index
    - Per-file try/catch posting `file-error` and continuing; `fatal-error` for anything else; check the cancel flag before each page and post `cancelled`; post `done` with chunks and index
    - Keep the message-handling logic in an exported function that takes a `postMessage` callback so it can be tested without a real Worker
    - _Requirements: 3.1, 3.2, 5.1, 5.2, 6.2, 6.4, 8.1, 8.2, 8.3_

  - [x] 7.2 Write unit test for worker cancellation
    - Cancel mid-run: the handler stops before the next page, posts `cancelled`, and no `done` message is sent
    - File: `tests/worker.test.ts`
    - _Requirements: 6.4, 6.5_

  - [ ]* 7.3 Write unit tests for progress fraction and bad-file continuation
    - _Requirements: 6.2, 8.1_

- [x] 8. Implement Insert_Disc_UI and wire everything together
  - [x] 8.1 Implement file validation helpers in `src/ui/features/insert-disc`
    - `.pdf`/`.md`/`.txt` accepted case-insensitively; others rejected with a message naming the file and listing supported formats
    - Size check against `DISC_SIZE_LIMIT` (existing total + new files) with a message showing current size and the limit
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 8.2 Write unit tests for file validation
    - `report.PDF` and `.TXT` accepted, `.docx` rejected with a named error; size boundary at limit-1, limit, limit+1
    - File: `tests/insert-disc-validation.test.ts`
    - _Requirements: 2.1, 2.2, 2.3_

  - [x] 8.3 Build the Insert Disc feature component and export it from `src/ui/features/insert-disc/index.ts`
    - Create-disc form (name, subject) with inline validation errors
    - File picker using the validation helpers; on accept, start the worker, with progress displayed as `Math.round(fraction * 100)%` and a disc-drive reading animation
    - Cancel button posts `cancel` and discards partial results without calling `commitIngestion`
    - On `done`, call `addFilesMeta` and `commitIngestion`, then show 100% and "Disc ready"; show plain-language messages for `file-error`, `fatal-error` and persistence failures (no stack traces)
    - Mount the feature in the existing desktop shell (`src/ui/desktop`) as a window
    - _Requirements: 1.1, 1.2, 2.2, 2.3, 2.4, 6.1, 6.2, 6.3, 6.4, 6.5, 7.1, 7.3, 8.1, 8.2, 8.4_

  - [ ]* 8.4 Write unit tests for progress percentage rounding and plain-language error display
    - _Requirements: 6.2, 6.3, 8.4_

- [ ] 9. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Show discs in the My Discs window
  - [x] 10.1 List discs in My Discs and refresh on changes
    - In `src/App.tsx`, replace the placeholder "No discs yet." in the My Discs window with a list from `DiscStore.listDiscs()`, showing each disc's name, subject and file count
    - Load the list on app start; refresh it after a disc is created and after ingestion completes (for example via callbacks or props from `InsertDisc`)
    - Keep the empty state "No discs yet." when the list is empty
    - Add one Vitest unit test that the list renders discs
    - Keep the change minimal
    - _Requirements: 1.3, 7.2_

## Notes

- Tasks marked with `*` are optional and can be skipped for the hackathon MVP
- Review Fixes 1-8 in design.md override earlier design text and are folded into tasks 1, 2.1, 3.1, 3.4, 4.1, 4.3, 7.1 and the optional-test choices
- Property tests validate universal correctness properties; unit tests validate specific examples
- Requirements 3.3, 5.2 and 6.1 are verified by code structure and review, not automated tests

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "4.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "4.2", "6.1", "8.1"] },
    { "id": 3, "tasks": ["2.3", "3.3", "4.3", "6.2", "8.2"] },
    { "id": 4, "tasks": ["2.4", "3.4", "4.4", "6.3"] },
    { "id": 5, "tasks": ["3.5"] },
    { "id": 6, "tasks": ["5"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["7.2", "8.3"] },
    { "id": 9, "tasks": ["7.3", "8.4"] },
    { "id": 10, "tasks": ["9"] },
    { "id": 11, "tasks": ["10.1"] }
  ]
}
```
