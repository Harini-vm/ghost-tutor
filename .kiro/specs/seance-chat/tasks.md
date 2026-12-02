# Implementation Plan: Séance Chat

## Overview

Build bottom-up: pure retrieval/grounding/prompt logic, then chat persistence, then the LLM backend and worker, then the Séance UI, then wiring into My Discs. The existing BM25 `build`/`search`/`tokenize`, `Disc`, `Chunk`, and the `ghost-tutor` IndexedDB are reused. Language: TypeScript. Tests use vitest, fast-check and fake-indexeddb, which are already dependencies. `@mlc-ai/web-llm` is already installed.

## Tasks

- [x] 1. Retrieval and grounding logic
  - [x] 1.1 Implement retrieval and grounding in `src/core/retrieve`
    - Add `TOP_K = 5`, `SCORE_THRESHOLD` (single named constant), `STOPWORDS`, and `queryTerms(question)`
    - Add `RetrievedChunk`, `retrieve(index, question, chunksById)` wrapping the existing `search` and joining Chunk text and metadata
    - Add `shouldAnswer(terms, retrieved, topScore)`: false if no terms, fewer than half of distinct terms occur in the retrieved texts, or the top score is below the threshold
    - Add `dedupeCitations(...)` and the `Citation` type, de-duplicating by fileName and pageNumber
    - Add `isBlankQuestion(question)` helper used by the UI to reject empty or whitespace questions
    - Review Fix 1: `SCORE_THRESHOLD = 0` (answer only if topScore > 0)
    - Review Fix 2: coverage compares Query_Terms against `tokenize(chunk.text)` tokens (whole-token match, not substring)
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 2.1a, 2.3a, 2.4, 3.1, 3.1a, 3.3_

  - [x] 1.2 Write property test for retrieval invariants
    - **Property 1: Retrieval invariants**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4**

  - [x] 1.3 Write property test for the grounding gate
    - **Property 2: Grounding gate matches the documented formula**
    - **Validates: Requirements 2.3a, 2.4**

  - [x] 1.4 Write property test for stopword-only questions
    - **Property 3: Stopword-only questions yield no query terms**
    - **Validates: Requirements 2.6**

  - [x] 1.5 Write property test for citations
    - **Property 4: Citation validity, completeness and deduplication**
    - **Validates: Requirements 3.1, 3.1a, 3.3**

  - [ ]* 1.6 Write unit tests for `retrieve` wiring and blank-question rejection
    - Cover `""`, `"   "`, and `"\n\t"`
    - _Requirements: 1.1, 1.5_

- [x] 2. Prompt building and LLM backend
  - [x] 2.1 Implement prompt building, model selection, and backend in `src/core/llm`
    - Export `SILENT_REPLY`, `MODEL_ID_F16`, `MODEL_ID_F32`, and `selectModelId(hasShaderF16)`
    - Implement `buildPrompt(question, chunks)` with the grounding instruction, the exact `SILENT_REPLY` fallback instruction, and each Chunk's text
    - Define the `LlmBackend` interface and a `createWebLlmBackend()` using WebLLM's built-in `CreateWebWorkerMLCEngine` (Review Fix 4): `init` with progress, streaming `generate`, Stop via `engine.interruptGenerate()`
    - Review Fix 3: `hasShaderF16 = (await navigator.gpu.requestAdapter())?.features.has('shader-f16') ?? false`, checked before engine creation
    - Review Fix 6: temperature 0.2, max_tokens 350; system message = grounding instruction; user message = labelled chunks + question
    - Add a pure `appendToken(answer, token)` accumulator
    - _Requirements: 2.1, 2.2, 2.5, 4.1, 4.2, 4.2a, 4.5, 6.1_

  - [ ]* 2.2 Write property test for streaming concatenation
    - **Property 5: Streaming concatenation**
    - **Validates: Requirements 6.1**

  - [x] 2.3 Write unit tests for `buildPrompt` and `selectModelId`
    - _Requirements: 2.1, 2.2, 2.5, 4.2a_

- [x] 3. Chat_Store
  - [x] 3.1 Implement the chat store
    - Bump `DB_VERSION` to 2 in `src/core/db/index.ts` and add the `chatHistory` store (key `id`, index `discId`) in an upgrade branch that leaves existing stores intact (Review Fix 7: handle oldVersion 0 -> 2 and 1 -> 2; create `chatHistory` only if missing)
    - Add `src/core/chat/index.ts` with `ChatTurn`, `saveTurn`, and `loadHistory` (by `discId` index, sorted by `createdAt`)
    - _Requirements: 7.1, 7.2, 7.3, 7.5_

  - [x] 3.2 Write property test for the chat history round trip
    - **Property 6: Chat history round trip**
    - **Validates: Requirements 7.1, 7.2, 7.5**

  - [ ]* 3.3 Write unit test for per-Disc history isolation
    - _Requirements: 7.3_

- [ ] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Llm_Worker
  - [x] 5.1 Implement the worker
    - Review Fix 4: create `src/workers/llm-worker.ts` using WebLLM's built-in `WebWorkerMLCEngineHandler` (no custom message protocol)
    - The UI side creates the engine once with `CreateWebWorkerMLCEngine` and reuses it across questions
    - Leave `src/workers/index.ts` (the ingest worker) unchanged
    - _Requirements: 4.1, 4.5, 4.7, 6.1, 6.4, 6.6_

  - [ ]* 5.2 Write unit tests for the worker handler with a mocked `LlmBackend`
    - Cover tokens, done, stop, and error messages
    - _Requirements: 4.7, 6.1, 6.6_

- [ ] 6. Séance UI in `src/ui/features/seance`
  - [x] 6.1 Build the Séance window component
    - Load the Disc's index, chunks, and Chat_History on open and render saved turns in order
    - Reject blank questions with an inline error and no retrieval
    - Run retrieve, then the `shouldAnswer` gate. On "silent", show `SILENT_REPLY` and make no LLM call. Otherwise build the prompt and stream tokens from the worker
    - Show the "The ghost is thinking…" indicator until the first token
    - Add a Stop button that keeps and saves the partial answer
    - Show de-duplicated citation chips, and show the Chunk text when a chip is clicked
    - Save the turn on completion, stop, or silent reply. On save failure show an error and keep the conversation visible
    - _Requirements: 0.1, 1.5, 2.3a, 3.1, 3.1a, 3.2, 6.1, 6.5, 6.6, 7.1, 7.2, 7.4_

  - [x] 6.2 Add the WebGPU gate, model download UI, and error messages
    - If `navigator.gpu` is missing, show the themed "Chrome or Edge on desktop required" message and start no download
    - Review Fix 5: when the model is not cached, show a "Summon the ghost (~0.9 GB, one-time download)" button (size as a named constant); download starts only on click
    - During download show "Installing from disc 1 of 3" with a live percentage
    - Use `selectModelId` based on the shader-f16 feature
    - Show plain-language errors, with no stack traces, for load and generation failures
    - Make no network calls with question or Chunk text
    - _Requirements: 4.2a, 4.3, 4.4, 4.6, 4.7, 5.1, 5.2_

  - [-] 6.3 Add "spirit writing" styling
    - Add a CSS module animation for the newest streamed text, disabled under `prefers-reduced-motion`
    - _Requirements: 6.2, 6.3_

  - [ ] 6.4 Write UI unit tests for the WebGPU gate and Stop (required, Review Fix 9)
    - WebGPU missing shows the Chrome/Edge message and never starts a download
    - Stop keeps and saves the partial answer
    - _Requirements: 5.1, 5.2, 6.6_

  - [ ]* 6.5 Write remaining UI unit tests with a mocked backend and store
    - Cover the thinking indicator, save failure keeping the conversation, load/generation error text, and the reduced-motion class
    - _Requirements: 4.7, 5.1, 5.2, 6.3, 6.5, 6.6, 7.4_

- [ ] 7. Wire into the desktop
  - [ ] 7.1 Open a Séance window from My Discs
    - Make clicking a Disc in My Discs open a Séance window for that Disc via `src/ui/desktop`
    - Export the feature from `src/ui/features/seance/index.ts`
    - _Requirements: 0.1_

  - [ ]* 7.2 Write a test that clicking a Disc opens its Séance window
    - _Requirements: 0.1_

- [ ] 8. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests validate the six correctness properties in design.md
- WebLLM download, caching, and streaming need a real WebGPU browser and are checked manually
- The Review Additions in requirements.md override the earlier criteria
- The Review Fixes in design.md override earlier design text and are folded into tasks 1.1, 2.1, 3.1, 5.1, 6.2 and 6.4

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "1.4", "1.5", "1.6", "2.2", "2.3", "3.2", "3.3"] },
    { "id": 2, "tasks": ["4"] },
    { "id": 3, "tasks": ["5.1"] },
    { "id": 4, "tasks": ["5.2", "6.1"] },
    { "id": 5, "tasks": ["6.2"] },
    { "id": 6, "tasks": ["6.3"] },
    { "id": 7, "tasks": ["6.4", "6.5", "7.1"] },
    { "id": 8, "tasks": ["7.2"] },
    { "id": 9, "tasks": ["8"] }
  ]
}
```
