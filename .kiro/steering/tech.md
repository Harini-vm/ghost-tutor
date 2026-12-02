---
inclusion: always
---

# Tech stack & conventions

## Stack
- React 18 + TypeScript (strict) + Vite. Static build only — deployable to GitHub Pages/Vercel/Netlify.
- Styling: CSS modules + CSS custom properties (design tokens in `src/ui/theme/tokens.css`). No UI kit.
- LLM: WebLLM (`@mlc-ai/web-llm`) as default backend; optional Ollama at `http://localhost:11434`.
  Both implement one `LlmBackend` interface in `src/core/llm/`.
- Retrieval: BM25 keyword search implemented in `src/core/retrieve/` (no embedding model — keeps the app small and fast). Index is built at ingest time and stored in IndexedDB.
- PDF parsing: `pdfjs-dist`. Storage: IndexedDB via `idb`. PWA: `vite-plugin-pwa`.
- Tests: Vitest + `fast-check` for property-based tests; Playwright for 2–3 end-to-end flows.

## Rules
- Heavy work (parsing, embedding, similarity search, LLM) runs in Web Workers, never the main thread.
- `src/core/**` is pure TypeScript with no React imports and no network calls (except the
  model loader and the Ollama backend, which live in `src/core/llm/`).
- Pin exact dependency versions. Prefer fewer dependencies.
- Every pure function in `src/core` gets unit tests; invariants listed in specs get `fast-check` property tests.
- No `any`. Validate all imported data (`.ghost` files) with a schema (zod) before use.
- Keep bundle lean: lazy-load the LLM and embedding models; show progress while loading.

## Commands
- `npm run dev` · `npm run build` · `npm test` · `npm run test:e2e` · `npm run lint`
