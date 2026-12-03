# Ghost Tutor

**The 90s CD-ROM study disc, resurrected as an offline AI tutor.**

Put your notes on a "disc", ask questions in a séance, and get answers that come only from your notes, with
sources. Everything runs in your browser. Nothing is uploaded.

**Live demo: <https://ghost-tutor.vercel.app/>**

> **Try it:** click **Load demo disc**, ask *"what do mitochondria do"*, then ask *"who won the cricket world cup?"*
>
> The first question is answered from the notes, with a citation chip you can open to read the source text.
> The second gets *"The spirits are silent — your notes don't cover this."* Ghost Tutor would rather say
> nothing than guess.

## Features

- **Discs from your own notes.** Add PDF, TXT and Markdown files (up to 50 MiB per disc). Parsing and indexing
  run in a Web Worker with a real progress percentage.
- **BM25 retrieval, no embedding model.** The index is built when you insert the disc and stored in IndexedDB.
  Matching tolerates plurals and word stems ("photo" finds "photosynthesis") without confusing look-alikes
  ("mitochondria" does not match "mitosis").
- **Grounding gate.** Stopwords are removed from the question. If fewer than half of the remaining terms appear
  in the retrieved chunks, or nothing scores above zero, the answer is the silent reply and no model is called.
- **Citations.** Every answer lists the file and page it came from. Click a chip to read the source chunk.
- **Whisper mode (default, no GPU needed).** Works in any modern browser, including phones and school laptops.
  It quotes the 2 or 3 best-matching sentences from your notes, cleans up Markdown tables, and cites them.
- **Optional full ghost.** One click on *Summon the ghost* downloads Llama 3.2 1B Instruct (about 0.9 GB, once)
  and runs it on your GPU through WebLLM and WebGPU (Chrome or Edge on desktop). Answers stream in with a Stop
  button, and the model only answers from the retrieved chunks. The form works the whole time it downloads.
- **Light ghost fallback.** If the GPU runs out of memory, the request is retried once with SmolLM2 360M. If the
  GPU fails again, Ghost Tutor drops back to whisper mode and remembers that. *Try the full ghost* resets it.
- **Offline PWA.** The app, the demo notes and the WebLLM runtime are precached. After the first visit it works
  without a network.
- **GhostOS 95 desktop.** Draggable windows, a taskbar, a Start menu, a skippable BIOS-style boot screen, and
  full-screen sheets on phones. The look is original: no Microsoft logos, icons or sounds.
- **Accessibility.** Everything works from the keyboard, with visible focus rings. Text colours meet WCAG AA
  (the lowest text contrast used is 4.98:1). Animations stop under `prefers-reduced-motion`.
- **Your disc, your call.** Delete a disc, with its chunks, index and chat history, behind a confirm dialog.

## Architecture

```mermaid
flowchart LR
  subgraph insert["Insert disc (Web Worker)"]
    files["PDF / TXT / MD files"] --> parser["Parser"]
    parser --> chunker["Chunker<br/>800 chars, 100 overlap"]
    chunker --> bm25["BM25 index builder"]
  end

  bm25 --> idb[("IndexedDB<br/>discs, chunks, indexes, chat history")]

  subgraph seance["Séance (ask a question)"]
    question["Question"] --> retrieve["Retrieve top 5 chunks<br/>BM25 + partial-word matching"]
    idb --> retrieve
    retrieve --> gate{"Grounding gate"}
    gate -- "not covered" --> silent["The spirits are silent"]
    gate -- "covered" --> ready{"Full ghost ready?"}
    ready -- "no (default)" --> whisper["Whisper mode<br/>best sentences from the notes"]
    ready -- "yes" --> llm["WebLLM<br/>Llama 3.2 1B (WebGPU)"]
  end

  whisper --> answer["Answer + citation chips"]
  llm --> answer
```

All pure logic (chunker, BM25, retrieval, gate, whisper) lives in `src/core` with no React and no network calls.
The WebLLM runtime is a separate lazy chunk, so the main bundle stays at about 260 kB and is never loaded for
whisper mode.

## Privacy

Your notes, chunks, search index, chats and settings stay in your browser's IndexedDB and localStorage. There are
no accounts, servers, analytics, remote logging or API keys. The one network request the app can make is the
optional model download when you click *Summon the ghost*, which fetches the model files once and caches them.

## How Kiro built this

Ghost Tutor was built spec-first in Kiro.

- **Specs** (`.kiro/specs/`, each with requirements, design and tasks):
  - `insert-disc`: the ingest pipeline. Parser, chunker, BM25 indexer, IndexedDB store, Index Worker and the
    Insert Disc UI.
  - `seance-chat`: retrieval, the grounding gate, citations, the LLM backend, streaming and chat history.
  - `haunted-polish`: window manager, Start menu, boot screen, demo disc, delete disc, whisper text cleanup.
- **Steering** (`.kiro/steering/`): `product.md`, `tech.md` and `structure.md` are always loaded and carry the
  non-negotiables (offline and private, grounded or silent, pure `src/core`, pinned versions). `ui-haunting.md`
  loads only when editing `src/ui/**` and holds the GhostOS 95 design and accessibility rules.
- **Agent hooks** (`.kiro/hooks/`):
  - **Test ghost** runs `npx vitest --run` whenever a file in `src/core` is saved.
  - **Haunted but accessible** has an agent review each saved `src/ui/**/*.tsx` against `ui-haunting.md` for
    keyboard focus, AA contrast and reduced motion. It reports problems and does not edit files.
- **Property-based tests** (fast-check): four suites in `tests/` check that chunks reproduce the source text and
  stay within the size limit, that BM25 finds any term it indexed and survives a serialise round trip, that the
  grounding gate and stopword handling follow the spec for any input, and that chat history keeps its order.

**Bugs caught along the way**

| Bug | How it was found | Fix |
| --- | --- | --- |
| Negative IDF: very common terms could score zero or below, so chunks that matched were ranked as misses | Design review of `insert-disc` | `idf = ln(1 + (N − n + 0.5) / (n + 0.5))`, so every matching chunk scores above zero |
| Stopwords passing the gate: a question like "what is the" could match chunks and reach the model | Design review of `seance-chat` | Strip stopwords first; no query terms means the silent reply, with a property test |
| "mitochondria" matched "mitosis" (shared prefix "mito"), so whisper answers led with the wrong sentences | Real testing on the demo disc | Stricter `termsMatch` (plural or a long shared prefix), exact matches weighted double, regression tests |
| GPU device loss on an AMD D3D11 laptop (`ModelNotLoadedError`, "Object has already been disposed") | Real testing on that hardware | Reset the engine, retry once on the light model, then fall back to whisper mode and remember it |

## Demo disc

**Load demo disc** (in the My Discs window) ingests `public/demo/biology.md`, a short set of cell-biology
notes, so you can try Ghost Tutor without bringing your own files.

**Source and licence:** the notes were written for this project from widely taught, textbook-level facts about
cells, mitochondria, photosynthesis, DNA and mitosis. No text was copied from a book or website. They are
dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), so you can
reuse or replace them freely.

## Run locally

Needs Node.js 20.19+ or 22.12+ (developed on Node 24). The full ghost needs WebGPU (Chrome or Edge on desktop);
everything else works in any modern browser.

```bash
npm install
npm run dev        # development server
npm run build      # static build in dist/, deployable to Vercel, Netlify or GitHub Pages
```

## Tests

`npm test` runs **129 tests in 20 files** with Vitest: unit tests, the four fast-check property suites, and jsdom
UI tests against a fake IndexedDB. `npm run test:e2e` runs the Playwright flows in `e2e/` (run
`npx playwright install chromium` once first). `npm run lint` runs ESLint.

## Tech stack

React 19, TypeScript (strict), Vite, CSS modules with design tokens, `idb` (IndexedDB), `pdfjs-dist`,
`@mlc-ai/web-llm`, `vite-plugin-pwa`, Vitest, fast-check, Playwright and ESLint. Dependency versions are pinned
exactly.

## Not built yet

Spaced-repetition quizzes and `.ghost` export and import for sharing discs. `zod` is already installed for
validating imports.

## Licences

- **Code:** [MIT](LICENSE).
- **Llama 3.2** (the optional full ghost, downloaded on request and not bundled) is under the
  [Llama 3.2 Community License](https://www.llama.com/llama3_2/license/).
- **Demo notes** (`public/demo/biology.md`): CC0 1.0, as described above.
