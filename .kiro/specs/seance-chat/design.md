# Design Document

## Overview

Séance chat is a client-only Q&A feature over one Disc's Chunks. The student opens a Disc, types a question, and gets a grounded, streamed answer with citations, or the Silent_Reply when the notes don't cover it. Everything runs in the browser: BM25 retrieval (reused from insert-disc) selects Chunks, a WebLLM model running in a Web Worker generates the answer from only those Chunks, and the exchange is saved to IndexedDB per Disc.

Given the 2-day hackathon scope, this design reuses insert-disc's infrastructure wherever possible instead of introducing anything new:

- **BM25Index**, **Chunk**, **Disc**, and the `ghost-tutor` IndexedDB database (`src/core/db`) are reused as-is from insert-disc. No changes to their shape.
- A new `chatHistory` object store is added to the same database (version bump), following the same `idb`-wrapped pattern as `discs`/`chunks`/`indexes`.
- One new Web Worker role (`Llm_Worker`) is added, separate from the existing ingestion `Index_Worker`, because the two run independently (ingesting a new disc and chatting about another should not block each other) and because WebLLM's engine is stateful and long-lived, unlike the ingest worker's one-shot-per-run design.
- The grounding decision (Requirement 2/2.3a) and the streaming/citation logic are small pure functions in `src/core/retrieve` and `src/core/llm`, kept separate from WebLLM/IndexedDB plumbing so they're unit- and property-testable without a browser or GPU.

## Architecture

```mermaid
flowchart LR
    UI["Seance_UI\n(src/ui/features/seance)"] -- question --> Retriever["Retriever\n(src/core/retrieve)"]
    Retriever -- "BM25Index.search" --> UI
    UI -- "gate(queryTerms, chunks, topScore)" --> Gate["Grounding gate\n(src/core/retrieve)"]
    Gate -- answer/silent decision --> UI
    UI -- "postMessage(prompt)" --> Worker["Llm_Worker\n(src/workers)"]
    Worker --> Engine["LlmBackend (WebLLM)\n(src/core/llm)"]
    Engine -- "tokens (stream)" --> Worker
    Worker -- "token / done / error" --> UI
    UI --> ChatStore["Chat_Store\n(src/core/db)"]
    ChatStore --> IDB[("IndexedDB\nghost-tutor")]
    UI -. reads .-> DiscStore["Disc_Store + Indexer\n(reused from insert-disc)"]
    DiscStore --> IDB
```

Flow for one question:

1. Student opens a Disc from My Discs; `Seance_UI` loads that Disc's `BM25Index` (via the existing `indexes` store) and its `Chat_History` (new `chatHistory` store), rendering saved turns in original order (Req 0, 7.2).
2. On submit, the UI rejects an empty/whitespace question locally without calling the Retriever (1.5).
3. The UI removes stopwords from the question to get `Query_Terms` (2.1a), calls `search(index, question, Top_K)` to get up to 5 scored Chunks (1.1–1.4), then calls the pure `shouldAnswer` gate with `Query_Terms`, the retrieved Chunks' text, and the top score (2.3a).
4. If the gate says "silent": the UI shows `Silent_Reply` immediately, no `LlmBackend` call is made, and the turn (question, `Silent_Reply`, no citations) is saved (2.3a, 7.1).
5. If the gate says "answer": the UI builds a prompt from the question and the retrieved Chunks' text (2.1, 2.2, 2.5) and posts it to the `Llm_Worker`.
6. The `Llm_Worker` lazily creates (or reuses) its WebLLM engine and streams completion tokens back to the UI one at a time (4.1, 6.1). The UI appends each token to the displayed answer and applies the "spirit writing" effect unless `prefers-reduced-motion` is set (6.1–6.3).
7. A Stop button aborts the in-progress generation; the tokens received so far remain displayed and are what gets saved (6.6).
8. When generation finishes (completes or is stopped), the UI derives de-duplicated Citations from the Chunks actually used in the prompt (3.1, 3.1a, 3.3) and saves the turn via `Chat_Store` (7.1). A save failure shows an error but keeps the conversation on screen (7.4).

Model loading (first use only): before the first prompt of a session, the UI checks `navigator.gpu`. If absent, it shows the "Chrome or Edge on desktop required" message and never starts a download (Req 5). Otherwise it creates the WebLLM engine with an `initProgressCallback`, showing the reported download size up front and "Installing from disc 1 of 3" with a live percentage while downloading (4.3, 4.4); WebLLM's own cache (IndexedDB-backed, internal to the library) makes later sessions skip the download (4.5).

## Components and Interfaces

### Retriever (`src/core/retrieve`, extends the existing module)

Reuses `build`/`search`/`serialize`/`deserialize`/`tokenize` from insert-disc unchanged. Adds:

```ts
/** Maximum Chunks returned per question. */
export const TOP_K = 5;

/** Minimum top BM25 score required to call the LlmBackend. */
export const SCORE_THRESHOLD = 1.0; // one named constant, tuned during testing

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'of', 'to', 'in', 'on', 'for',
  'and', 'or', 'how', 'why', 'what', 'when', 'where', 'who', 'does', 'do',
  'did', 'that', 'this', 'it', 'be', 'with', 'as', 'by', 'at', 'from',
]);

/** Lowercases, tokenizes, and drops English stopwords (2.1a). */
export function queryTerms(question: string): string[] {
  return tokenize(question).filter((t) => !STOPWORDS.has(t));
}

export interface RetrievedChunk {
  chunkId: string;
  score: number;
  fileName: string;
  pageNumber: number;
  text: string;
}

/** Retrieves at most TOP_K Chunks for one Disc's index, joined with Chunk text/metadata. */
export function retrieve(
  index: BM25Index,
  question: string,
  chunksById: Map<string, Chunk>,
): RetrievedChunk[];

/**
 * Pure grounding decision (2.3a): true means "call the LlmBackend",
 * false means "show Silent_Reply".
 *  - false if terms is empty
 *  - false if fewer than half of the distinct terms occur in the retrieved chunk texts
 *  - false if topScore < SCORE_THRESHOLD (topScore 0 when no chunks)
 */
export function shouldAnswer(
  terms: string[],
  retrieved: RetrievedChunk[],
  topScore: number,
): boolean;
```

`retrieve` is a thin wrapper around the existing `search` that looks up each result's `Chunk` (for `fileName`/`pageNumber`/`text`) via a `chunksById` map the UI builds once per Disc from `Disc_Store`'s `chunks` (indexed by `discId`, already in the schema). This keeps `BM25Index` itself unchanged — it still stores only `chunkId`s, matching insert-disc's design.

### LlmBackend (`src/core/llm`)

```ts
/** Tuned so the prompt stays grounded only in the supplied Chunks (2.2, 2.5). */
export function buildPrompt(question: string, chunks: { text: string }[]): string;

export const MODEL_ID_F16 = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';
export const MODEL_ID_F32 = 'Llama-3.2-1B-Instruct-q4f32_1-MLC';

/** Picks the model id based on a GPU feature flag (4.2a). */
export function selectModelId(hasShaderF16: boolean): string;

export interface GenerateOptions {
  onToken: (token: string) => void;
  signal?: AbortSignal; // Stop button (6.6)
}

export interface LlmBackend {
  /** Resolves once the engine is created/cached; reports progress via onProgress. */
  init(onProgress: (report: { text: string; progressFraction?: number }) => void): Promise<void>;
  /** Streams tokens for one prompt via onToken; resolves when generation ends or is aborted. */
  generate(prompt: string, options: GenerateOptions): Promise<void>;
}

/** WebLLM-backed implementation; the only implementation used in the app. */
export function createWebLlmBackend(): LlmBackend;
```

`buildPrompt` concatenates a fixed instruction block (answer only from the Chunks below; if they don't contain the answer, reply with exactly `"The spirits are silent — your notes don't cover this."`) with the question and the retrieved Chunks' text, each labeled with file name and page number so the Model's own citations-free answer stays traceable back to source text. `SILENT_REPLY` is exported as the one named constant and reused by both the prompt template and the UI's local silent-path rendering, so the two can never drift out of sync.

`createWebLlmBackend` wraps `@mlc-ai/web-llm`'s `CreateMLCEngine(modelId, { initProgressCallback })` for `init`, and `engine.chat.completions.create({ messages: [...], stream: true })` for `generate`, forwarding each streamed delta to `onToken` and stopping early if `options.signal` is aborted ([WebLLM API reference](https://webllm.mlc.ai/docs/user/api_reference.html), [basic usage](https://webllm.mlc.ai/docs/user/basic_usage.html)). `hasShaderF16` is read from `engine`'s reported GPU adapter info before engine creation, per WebLLM's documented model variants.

### Llm_Worker (`src/workers`, new file `src/workers/llm-worker.ts`)

A second, independent worker (the existing `src/workers/index.ts` stays the ingest worker only):

```ts
export type LlmWorkerRequest =
  | { type: 'init' }
  | { type: 'generate'; prompt: string }
  | { type: 'stop' };

export type LlmWorkerResponse =
  | { type: 'progress'; text: string; progressFraction?: number }
  | { type: 'ready' }
  | { type: 'token'; token: string }
  | { type: 'done' }
  | { type: 'stopped' }
  | { type: 'error'; message: string };
```

Mirrors the existing worker's shape (exported `createLlmWorkerHandler(post)` for testability, wired to real `Worker` globals only when running inside one), reusing the same pattern already proven in `src/workers/index.ts`. Keeping it a separate file/worker means an ingestion run and a chat session never contend for the same message queue, and the (large, GPU-bound) WebLLM engine is created at most once per tab and reused across questions within a session (4.5 is about the model cache; the engine instance itself is also kept warm for the session as a performance detail, not a correctness requirement).

### Chat_Store (`src/core/db` + `src/core/disc`-adjacent module `src/core/chat`)

```ts
export interface Citation {
  fileName: string;
  pageNumber: number;
}

export interface ChatTurn {
  id: string;         // crypto.randomUUID()
  discId: string;
  question: string;
  answer: string;      // SILENT_REPLY text when ungrounded
  citations: Citation[];
  createdAt: number;   // epoch ms, also the ordering key
}

export interface ChatStore {
  /** Appends one turn to a Disc's history. */
  saveTurn(turn: ChatTurn): Promise<void>;
  /** Returns a Disc's history in original (createdAt) order. */
  loadHistory(discId: string): Promise<ChatTurn[]>;
}
```

- `src/core/db`'s schema gains a fourth store, `chatHistory` (key `id`, index `discId`), added via an `upgrade` branch for `DB_VERSION = 2` (the existing `discs`/`chunks`/`indexes` stores and their data are untouched by the version bump).
- `saveTurn` is a single `put`; `loadHistory` uses the `discId` index and sorts by `createdAt`, so one Disc's turns are always disjoint from another's by construction of the index query (7.3) and are returned in original order (7.2).
- Derive Citations as `dedupeCitations(retrieved.map(r => ({ fileName: r.fileName, pageNumber: r.pageNumber })))`, a pure function in `src/core/retrieve` (3.1, 3.1a, 3.3), so it is exercised by the same property test as retrieval.

### Seance_UI (`src/ui/features/seance`)

- A window (mounted in `src/ui/desktop`, opened by clicking a Disc in My Discs — Requirement 0) showing: saved `Chat_History` on open, a question input, the streaming answer area, citation chips, and a Stop button while generating.
- Capability gate on first open: `navigator.gpu` missing → themed "Chrome or Edge on desktop required" message, no engine/init call (5.1, 5.2).
- Input validation: empty/whitespace question shows an inline error and performs no retrieval call (1.5).
- "The ghost is thinking…" indicator shown from submit until the first token arrives, then hidden (6.5).
- Streaming text gets a CSS animation class unless `window.matchMedia('(prefers-reduced-motion: reduce)').matches` (6.3).
- Plain-language error messages (no stack traces) for: WebGPU missing, model load failure, generation failure, and chat-save failure, each keeping the rest of the UI (including any partial answer) visible (4.7, 7.4).
- Sends only the constructed prompt string to the `Llm_Worker`; never calls `fetch`/`XMLHttpRequest` anywhere in this feature (4.6).

## Data Models

```ts
// Reused unchanged from insert-disc: Disc, Chunk, BM25Index (see insert-disc/design.md).

// New: one row per question/answer exchange.
interface ChatTurn {
  id: string;
  discId: string;
  question: string;
  answer: string;
  citations: { fileName: string; pageNumber: number }[];
  createdAt: number;
}
```

IndexedDB layout (database `ghost-tutor`, bumped to `DB_VERSION = 2`):

| Store         | Key    | Value       | Indexes  |
|---------------|--------|-------------|----------|
| `discs`       | `id`   | `Disc`      | —        |
| `chunks`      | `id`   | `Chunk`     | `discId` |
| `indexes`     | `discId` | `BM25Index` | —      |
| `chatHistory` | `id`   | `ChatTurn`  | `discId` |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Retrieval, the grounding gate, citation derivation, streaming accumulation, and chat persistence are the pure, input-sensitive pieces of this feature, so they are the properties worth testing with property-based testing. WebLLM engine creation/download/caching, worker plumbing, and visual/animation details are covered by unit and manual checks instead (see Testing Strategy), the same split insert-disc used for Parser/worker/UI versus Chunker/BM25.

### Property 1: Retrieval invariants

For all Discs (a `discId` and a set of Chunks belonging to it) and any question string, retrieving Chunks for that question against that Disc's index returns at most `TOP_K` Chunks, with scores in non-increasing order, and every returned Chunk is a member of that Disc's original Chunk set.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4**

### Property 2: Grounding gate matches the documented formula

For all term lists, retrieved-chunk text sets, and top scores, `shouldAnswer(terms, retrieved, topScore)` returns `false` if and only if `terms` is empty, or fewer than half of the distinct terms in `terms` occur in the retrieved chunks' text, or `topScore` is below `SCORE_THRESHOLD`; otherwise it returns `true`.

**Validates: Requirements 2.3, 2.4**

### Property 3: Stopword-only questions yield no query terms

For all questions composed only of words drawn from the stopword list (in any case, with any whitespace/punctuation separating them), `queryTerms(question)` returns an empty array.

**Validates: Requirements 2.6**

### Property 4: Citation validity, completeness and deduplication

For all sets of retrieved Chunks used in a prompt, the derived Citation list contains no duplicate (fileName, pageNumber) pairs, every Citation's (fileName, pageNumber) pair matches at least one retrieved Chunk, and every distinct (fileName, pageNumber) pair present among the retrieved Chunks is represented by exactly one Citation.

**Validates: Requirements 3.1, 3.3**

### Property 5: Streaming concatenation

For all sequences of token strings, appending each token to the displayed answer in order, one at a time, produces a final displayed answer equal to the concatenation of all tokens in order.

**Validates: Requirements 6.1**

### Property 6: Chat history round trip

For all sequences of chat turns (question, answer, citations) for a Disc, saving them in order and then loading that Disc's history returns an array equal to the saved sequence, in the same order.

**Validates: Requirements 7.1, 7.2, 7.5**

**Property reflection:** Requirements 1.1–1.4 are stated by the spec itself as one combined "retrieval invariants" criterion, so Property 1 covers all four in a single assertion rather than three redundant length/order/membership properties. Requirement 2.6 (stopword-only questions get the Silent_Reply) is a direct corollary of Property 2 (empty `terms` ⇒ `false`) composed with Property 3 (stopword-only ⇒ empty `terms`); stating it as a third, separate property would just be those two properties chained, so it is validated by Property 3 plus the existing Property 2 rather than restated. Requirements 3.1, 3.1a and 3.3 describe one derivation function (retrieved Chunks → Citations) and are merged into Property 4 covering validity, completeness, and dedup together. Requirements 7.1 and 7.2 ("persisted" and "loaded in original order") are both implied by the order-preserving equality check in Property 6's round trip, so no separate persistence-only property is stated.

## Error Handling

- **Invalid question** (empty/whitespace): caught in the UI before calling the Retriever; shown as an inline error, no Retriever/LlmBackend call (1.5).
- **Ungrounded question** (gate returns `false`): not an error — the UI shows `SILENT_REPLY` and still saves the turn; the `LlmBackend` is never invoked (2.3a, 7.1).
- **WebGPU unavailable**: detected once per session before any engine work; themed message, no download started (5.1, 5.2).
- **Model load failure** (`init` rejects): plain-language message, no stack trace, question remains in the input so the student can retry (4.7).
- **Generation failure** (`generate` rejects for a reason other than user-initiated stop): plain-language message; any tokens already streamed stay visible but the turn is not marked complete/saved as a success — it is saved with the partial answer the same way a Stop does, so no work is silently lost (4.7, mirrors 6.6).
- **User stop** (`AbortSignal` fired from the Stop button): not an error; generation ends, the partial answer is kept and saved as the turn's answer (6.6).
- **Chat save failure** (`saveTurn` rejects): plain-language error shown; the conversation (including the just-produced answer) remains visible on screen rather than being cleared (7.4).

## Testing Strategy

**Property-based tests** (fast-check, already a project dependency, `fc.assert(fc.property(...), { numRuns: 100 })` or higher), one test per property:

- Property 1 (Retrieval invariants): arbitraries for a small set of synthetic Chunks (varying `fileName`/`pageNumber`/`text`) and a query string; build a `BM25Index` with the existing `build`, call `retrieve`, assert length ≤ `TOP_K`, non-increasing scores, and chunk membership.
- Property 2 (Grounding gate): arbitraries for a list of terms, a list of retrieved chunk texts, and a numeric top score; assert `shouldAnswer`'s result against the documented boolean formula computed independently in the test.
- Property 3 (Stopword-only questions): arbitrary non-empty sequences drawn from the stopword list, joined with arbitrary whitespace/case variants; assert `queryTerms` returns `[]`.
- Property 4 (Citation validity/dedup): arbitraries for a list of retrieved Chunks (with possibly-repeated `(fileName, pageNumber)` pairs); assert the dedup/validity/completeness invariants on the derived Citation list.
- Property 5 (Streaming concatenation): `fc.array(fc.string())` for token sequences; fold them through the UI's accumulation reducer; assert equality with `tokens.join('')`.
- Property 6 (Chat history round trip): `fc.array` of arbitrary `ChatTurn`-shaped records (minus `id`, assigned by the store) for one `discId`, using `fake-indexeddb` (already a dev dependency); `saveTurn` each in order, then `loadHistory` and assert deep, order-preserving equality.
- Each test is tagged with a comment referencing its design property, for example:
  `// Feature: seance-chat, Property 6: Chat history round trip — for all chat turn sequences, saving then loading a Disc's history returns the same sequence in the same order`
- Each property is implemented as a single property-based test (not split across multiple `it` blocks).

**Unit / example tests** (vitest):

- Retrieval wiring: `retrieve` joins BM25 results with `Chunk` metadata correctly for a couple of representative discs (1.1–1.3 as a sanity check alongside Property 1).
- Empty/whitespace question: UI validation rejects `""`, `"   "`, `"\n\t"`; Retriever/LlmBackend are not called (1.5).
- Prompt builder: contains the question, the grounding instruction, the exact `SILENT_REPLY` fallback instruction, and each supplied Chunk's text, for 1- and multi-chunk cases (2.1, 2.2, 2.5).
- `selectModelId`: `true` → `MODEL_ID_F16`, `false` → `MODEL_ID_F32` (4.2a).
- Model download UI: mocked `initProgressCallback` reports drive the displayed size-before-download and the "Installing from disc 1 of 3" percentage text (4.3, 4.4).
- Load/generation failure: mocked `LlmBackend.init`/`generate` rejections render a plain-language message with no stack-trace substring (4.7).
- WebGPU gate: `navigator.gpu` undefined renders the Chrome/Edge message and never calls `LlmBackend.init` (5.1, 5.2).
- Reduced motion: `matchMedia` mocked true/false toggles the animation class on streamed text (6.3).
- "Thinking" indicator: shown before the first token, hidden after (6.5).
- Stop button: emits a few tokens, click Stop, assert the displayed text is exactly the tokens-so-far and `saveTurn` is called with that partial answer (6.6).
- Citation click: given a citation and its source Chunk, the lookup displays that Chunk's text (3.2).
- Chat history isolation: turns saved under two different `discId`s; `loadHistory` for each returns only its own turns (7.3).
- Chat save failure: mocked `saveTurn` rejection shows an error and leaves the on-screen conversation intact (7.4).

Not tested by either category, per the requirements themselves and consistent with insert-disc's treatment of analogous criteria: 2.4 (single named constant — code review), 4.1/4.5 (WebLLM streaming and its internal caching — manual check, requires WebGPU + a real model download), 4.2/4.6 (model choice and no-network — code review, same grep-based check insert-disc used for 3.3), 6.2/6.4 (visual effect styling and worker-thread responsiveness — architectural/visual, not computable).

## Review Fixes (these override anything above)

1. SCORE_THRESHOLD = 0 (answer only if topScore > 0). BM25 scores on small discs are ~0.1-2, so 1.0 would silence every question. The Query_Term coverage rule (>= half of distinct terms) is the real grounding gate.
2. Coverage check: compare Query_Terms against tokenize(chunk.text) tokens (whole-token match, not substring).
3. shader-f16 detection: const adapter = await navigator.gpu.requestAdapter(); hasShaderF16 = adapter?.features.has('shader-f16') ?? false; done before engine creation.
4. Worker: use WebLLM's built-in CreateWebWorkerMLCEngine (UI side) + WebWorkerMLCEngineHandler (in src/workers/llm-worker.ts) instead of custom messages. Stop = engine.interruptGenerate(). LlmBackend interface stays the same.
5. No automatic download: when the model is not cached, show a "Summon the ghost (~0.9 GB, one-time download)" button (size as a named constant). Download starts only on click. This satisfies 4.3.
6. Generation settings: temperature 0.2, max_tokens 350; system message holds the grounding instruction; user message holds the labelled chunks + question.
7. DB upgrade: the upgrade callback must handle oldVersion 0 -> 2 and 1 -> 2 (create chatHistory only if missing).
8. README note: model is Llama 3.2 (Llama 3.2 Community License), downloaded from Hugging Face on first use.
9. Test scope (hackathon): required = Properties 1, 2, 3, 4, 6 + unit tests for prompt builder, selectModelId, WebGPU gate, Stop. All other tests optional (marked *).