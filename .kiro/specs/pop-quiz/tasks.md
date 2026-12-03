# Implementation Plan: Pop Quiz

## Overview

Implementation is in TypeScript, as used in the design. Pure logic goes in `src/core/quiz/` (no React, no network). Tests go in `tests/` (`*.test.ts`, and `*.prop.test.ts` with fast-check, at least 100 runs each). No new dependencies are expected; `zod`, `idb`, `fast-check` and `fake-indexeddb` are already present.

The plan has 10 required top-level tasks. Unit tests and the fixture, timing and purity tests are required sub-tasks. Property-based tests are optional sub-tasks marked with `*`.

## Tasks

- [x] 1. Shared sentence helpers, types and term matching
  - [x] 1.1 Export `splitSentences` and `stripMarkdown` from `src/core/retrieve/index.ts`
    - Change visibility only. Bodies stay unchanged and `whisperAnswer` is untouched.
    - _Requirements: 2.2, 3.3_

  - [x] 1.2 Create `src/core/quiz/types.ts` and `src/core/quiz/terms.ts`
    - `types.ts`: `Choice`, `Question`, `answerKey`, `QuizMode`, `QUIZ_SIZE`, `GeneratorResult`.
    - `terms.ts`: constants (`QUIZ_MIN_WORDS`, `QUIZ_MAX_WORDS`, `MAX_CHOICE_WORDS`, `MIN_SHARED_CONTENT_WORDS`, `MIN_STEM_CONTENT_WORDS`, `DISTRACTOR_LENGTH_WINDOW = 0.5`), `QUIZ_STOPWORDS` (general-purpose only, no demo-specific words), `findTermOffsets`, `appearsIn`, `isKeyTermCandidate`, `displayChoice`, `choicesMatch`, `contentWords`, `startsWithBackReference`, `inDependentClause`, `stemContentWordCount`, `wordCount`.
    - Import only `tokenize`, `termsMatch` and `STOPWORDS` from `src/core/retrieve`.
    - _Requirements: 3.3, 3.4, 3.6, 3.11, 11.2_

  - [x] 1.3 Write unit tests in `tests/quiz-terms.test.ts`
    - Cover each exported function with the cases listed in the design's Testing Strategy: whole words only, case-insensitive, hyphen and space gaps, comma gap rejected, 4-word and empty terms return `[]`, acronym exception (DNA, ATP), `QUIZ_STOPWORDS` rejections, back-reference openers, dependent clauses, stem content-word count.
    - Also test that `splitSentences` and `stripMarkdown` are exported.
    - _Requirements: 12.1_

- [x] 2. Sentence catalog
  - [x] 2.1 Create `src/core/quiz/catalog.ts`
    - Implement `buildSentenceCatalog`: stitch overlapping Chunks per (fileName, pageNumber) by `startOffset`, walk lines for headings (Sections), pipe tables (`<row label> — <column header>: <cell>` entries with `blankable` spans), bold terms and acronyms, split prose with `splitSentences`, drop duplicates, number entries, fill `termFrequency` and Section `terms`.
    - Implement `appearsInRelatedSentence` with the optional lookup argument.
    - _Requirements: 2.1, 2.2, 3.3, 3.8_

  - [x] 2.2 Write unit tests in `tests/quiz-catalog.test.ts`
    - Use the biology fixture (`public/demo/biology.md` through the real `chunkPage`): seven Section headings in order, table entries such as `Mitochondria — Function: Release usable energy from food.` with `blankable` limited to label and cell text, `emphasised` contents, acronyms `{dna, atp}`, stable ids.
    - Chunk-boundary independence: the catalog from overlapping Chunks equals the catalog from one whole-page Chunk.
    - `appearsInRelatedSentence` accepts and rejects the right terms, with and without `lookup`.
    - _Requirements: 2.1, 12.1_

- [x] 3. Whisper generator
  - [x] 3.1 Create `src/core/quiz/whisper.ts`
    - `createRng` (mulberry32), `shuffle`, `rankKeyTerms` (per-Section tf-idf, emphasis weight 3), `blankTerm`, `generateWhisperQuiz` with the eligibility rules, seed-driven candidate order, distractor filters (same-Section first, no fallback to general vocabulary), lower-case display choices and answer position from `rng`.
    - Draw from `rng` in the order the design fixes, so the same seed gives the same Questions.
    - _Requirements: 2.2, 2.3, 2.4, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 5.4_

  - [x] 3.2 Write unit tests in `tests/quiz-whisper.test.ts`
    - Cover `createRng`, `shuffle`, `rankKeyTerms`, `blankTerm` and `generateWhisperQuiz` with the cases in the design: tf-idf order and emphasis weight, `dna` and `atp` ranked, double-occurrence terms rejected, glue and header terms rejected, stem-variant leak rejected, heading-leak check, no capitalised choices except acronyms, `, which …` clause skipped, stem with at least 4 content words, table-row prompt form, fewer questions instead of vocabulary fallback, same seed gives same output, seeds 1 and 2 differ.
    - _Requirements: 3.3, 3.4, 3.9, 5.4, 12.1_

  - [x] 3.3 Write the biology fixture test in `tests/quiz-whisper-fixture.test.ts`
    - Read `public/demo/biology.md` with `readFileSync`, run it through the real `chunkPage` and `buildSentenceCatalog`, and assert `generateWhisperQuiz` returns at least 5 Questions for each seed 1, 2, 3, 4 and 5.
    - Fallback rule: if this test fails, first change `DISTRACTOR_LENGTH_WINDOW` in `terms.ts` from 0.5 to 0.6 and re-run. Only if it still fails, review another rule. Do not edit the fixture and do not add demo-specific words to `QUIZ_STOPWORDS`.
    - _Requirements: 2.3, 3.2, 3.6_

  - [ ]* 3.4 Write property tests in `tests/quiz-whisper.prop.test.ts` for answer and blanking
    - **Property 1: Answer appears once in the source sentence and never in the stem**
    - **Property 2: Selection and blanking agree**
    - **Property 3: Blank round-trip**
    - **Validates: Requirements 3.3, 3.4, 3.10, 3.12**

  - [ ]* 3.5 Write property tests in `tests/quiz-whisper-choices.prop.test.ts` for choices
    - **Property 4: Distractors are absent from the source and its related sentences**
    - **Property 5: Distractor eligibility**
    - **Property 6: Skip rule for too few distractors**
    - **Property 7: Unique choices**
    - **Property 8: Choices share one casing convention**
    - **Validates: Requirements 3.6, 3.7, 3.11, 5.4**

  - [ ]* 3.6 Write property tests in `tests/quiz-whisper-seed.prop.test.ts` for isolation and seeds
    - **Property 11: Whisper cross-disc word isolation**
    - **Property 15: Seeded determinism**
    - **Property 16: Retry gives different questions on the demo disc**
    - **Validates: Requirements 2.7, 3.9, 7.5**

- [x] 4. Ghost prompt, schema and question acceptance
  - [x] 4.1 Create `src/core/quiz/prompt.ts` and `src/core/quiz/schema.ts`
    - `buildQuizPrompt` with `MAX_CATALOG_SENTENCES = 40`, even sampling, id-based JSON instructions and no text from outside the catalog.
    - `RawQuestionSchema`, `QuizResponseSchema` and `extractAndValidate` (never throws; reuses `sanitizeAnswer` from `src/core/llm`).
    - _Requirements: 4.1, 4.2, 4.3, 4.9_

  - [x] 4.2 Create `src/core/quiz/ghost.ts`
    - `acceptQuestion` with the seven rules in the design, normalising choices with `displayChoice` and taking sentence, citation and section from the catalog entry.
    - `generateGhostQuiz` with `GHOST_TIMEOUT_SECONDS = 60`, an `AbortController` tied to the timer and the caller's signal, `onProgress` after each token, and resolving to `[]` on invalid output, error, timeout or abort.
    - _Requirements: 4.1, 4.2, 4.4, 4.5, 4.6, 4.7_

  - [x] 4.3 Write unit tests in `tests/quiz-prompt.test.ts`, `tests/quiz-schema.test.ts` and `tests/quiz-ghost.test.ts`
    - `buildQuizPrompt`: ids, headings, ineligible sentences omitted, instructions present.
    - `extractAndValidate`: fenced JSON, JSON with leading prose, garbage.
    - `acceptQuestion`: one accept case and one reject case per rule, wrong `correctIndex`, multi-word key adjacent versus separated, related-sentence distractor.
    - `generateGhostQuiz` with stub backends: valid JSON, throwing backend, timeout with fake timers, aborted signal.
    - _Requirements: 4.1, 4.2, 4.4, 4.6, 4.7, 4.9, 12.1_

  - [ ]* 4.4 Write property tests in `tests/quiz-schema.prop.test.ts`
    - **Property 18: Validation never throws**
    - **Property 19: Quiz schema round trip**
    - **Validates: Requirements 4.9, 4.10**

  - [ ]* 4.5 Write property tests in `tests/quiz-ghost.prop.test.ts`
    - **Property 9: Accepted ghost questions are grounded in their sentence**
    - **Property 10: A wrong correctIndex is rejected**
    - Also run Properties 4, 7 and 8 against `acceptQuestion` output.
    - **Validates: Requirements 3.6, 3.7, 3.11, 4.4**

- [x] 5. Quiz generator orchestration and scoring
  - [x] 5.1 Create `src/core/quiz/generator.ts` and `src/core/quiz/index.ts`
    - `generateQuiz`: build the catalog once, return an empty result when chunks or index are missing, whisper mode via `generateWhisperQuiz`, ghost mode via `generateGhostQuiz` with a whisper fill for the shortfall (`excludeSentenceIds`, `count`). The result `mode` is `'ghost'` only if at least one ghost Question was accepted.
    - `scoreMessage` with the four ratio bands.
    - `index.ts` re-exports the public API.
    - _Requirements: 2.3, 2.4, 3.1, 4.5, 4.6, 4.7, 4.8, 5.1, 5.2, 5.3, 5.6, 7.2, 7.3, 11.1_

  - [x] 5.2 Write unit tests in `tests/quiz-generator.test.ts` and `tests/quiz-score.test.ts`
    - Ghost mode with 2 valid ghost Questions and a whisper fill of 3 with no duplicate source sentences, `mode` reporting, whisper mode without I/O, empty disc, tiny disc returning fewer than 5.
    - `scoreMessage` boundaries `(5,5)`, `(4,5)`, `(3,5)`, `(2,5)`.
    - _Requirements: 2.4, 4.5, 5.2, 5.3, 7.2, 12.1_

  - [x] 5.3 Write the timing test in `tests/quiz-whisper-timing.test.ts`
    - Run the biology fixture through the real pipeline, call `buildSentenceCatalog` and `generateWhisperQuiz` on the main thread, repeat a few times, and assert the median and max are under 200 ms.
    - _Requirements: 2.5_

  - [ ]* 5.4 Write property tests in `tests/quiz-generator.prop.test.ts`
    - **Property 12: Cross-disc isolation for disjoint-vocabulary Discs**
    - **Property 13: Distinct source sentences per session**
    - **Property 14: Exact-size sessions when material allows**
    - **Property 17: Bounds (0..5 questions, 4 choices)**
    - **Validates: Requirements 2.3, 2.4, 2.8, 4.5, 5.6**

  - [ ]* 5.5 Write property tests in `tests/quiz-score.prop.test.ts`
    - **Property 20: Score message is a total function with correct bands**
    - **Property 21: Score bounds**
    - **Validates: Requirements 7.2, 7.3, 7.4**

- [x] 6. Persistence: DB v3, quiz store and disc deletion
  - [x] 6.1 Create `src/core/quiz/store.ts` and bump `src/core/db/index.ts` to `DB_VERSION = 3`
    - `store.ts`: `QuizResult`, `QuizResultSchema`, `saveQuizResult`, `listQuizResults` (validates each record with zod and drops invalid ones, newest first), `summarizeResults` (pure).
    - `db`: add the `quizResults` store type and an `oldVersion < 3` upgrade branch that creates it with key path `id` and a `discId` index only if missing. The other stores stay untouched.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.9, 8.11_

  - [x] 6.2 Extend `deleteDisc` in `src/core/disc/index.ts`
    - Add `quizResults` to the existing transaction and delete that Disc's records by the `discId` index, inside the existing try/abort block.
    - _Requirements: 9.1, 9.2, 9.3_

  - [x] 6.3 Write unit tests in `tests/quiz-store.test.ts`, `tests/quiz-db-upgrade.test.ts` and the existing delete-disc test file
    - Store: save-then-list, invalid records ignored, `summarizeResults` on a fixed list.
    - Upgrade: open a version 2 database with rows in `discs`, `chunks`, `indexes` and `chatHistory`, reopen at version 3, assert `quizResults` and its `discId` index exist and the old rows are unchanged. A fresh install creates all five stores.
    - `deleteDisc`: the deleted disc's results are removed, other discs' results remain, and a forced failure leaves everything in place.
    - _Requirements: 8.2, 8.3, 8.4, 9.1, 9.2, 9.3, 12.1, 12.4_

  - [ ]* 6.4 Write property tests in `tests/quiz-store.prop.test.ts`
    - **Property 22: Quiz result write-read round trip**
    - **Property 24: Reader ignores invalid records**
    - **Validates: Requirements 8.10, 8.11**

  - [ ]* 6.5 Write property tests in `tests/quiz-db.prop.test.ts`
    - **Property 23: Delete isolation**
    - **Property 25: DB upgrade preserves existing data**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 9.1, 9.3, 9.4**

- [x] 7. Quiz screen
  - [x] 7.1 Create `src/ui/features/quiz/use-quiz-session.ts`
    - State machine with phases `loading`, `empty`, `tooFewNotes`, `loadError`, `question` and `end`. It calls `generateQuiz` with a seed and the current mode, owns an `AbortController` for Stop, exposes elapsed seconds and characters received, tracks the score, and calls `saveQuizResult` only on entering `end`. Retry uses a new random seed.
    - _Requirements: 1.5, 1.6, 4.6, 4.7, 5.1, 5.2, 5.3, 5.5, 6.7, 7.4, 7.5, 8.5_

  - [x] 7.2 Create `QuizScreen.tsx`, `quiz.module.css` and `index.ts` in `src/ui/features/quiz/`
    - Default-export `QuizScreen` with the props in the design. `index.ts` exports `QuizScreenLazy` through `safeLazy`.
    - Render: the loading copy with Stop and "N / 60 s · N chars", the status line ("Whisper mode" or "Full ghost"), the empty, too-few-notes and load-error messages, the "From:" line and the "Fill in the blank:" instruction, the radio group labelled by instruction and stem, the Citation_Chip, "Question N of M" and the "material for N questions" line.
    - Feedback: "Correct" or "Wrong" as text in an `aria-live="polite"` region, the Source_Sentence with the answer emphasised using `findTermOffsets`, the correct Choice for a wrong answer, and Next or See score controls.
    - Keyboard: number keys 1 to 4, Escape closes, and focus moves to the prompt on Next.
    - End screen: `S/N — message` heading focused on mount, best score and attempts from `summarizeResults`, Retry and Close, and the save-failure message.
    - _Requirements: 1.5, 4.6, 4.8, 5.1, 5.2, 5.3, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.5, 7.6, 7.7, 8.7, 8.8, 10.1, 10.3, 10.4, 10.10, 11.5_

  - [x] 7.3 Write UI tests in `tests/quiz-ui.test.tsx`
    - Follow the patterns in `seance-ui.test.tsx`. Cover number-key selection, one answer per question, "From:" present and absent, "Fill in the blank:" instruction, Next focus, End_Screen heading focus, Escape closing without a save call, the save-failure message, and the radiogroup labelling and live-region text.
    - _Requirements: 6.3, 6.6, 6.7, 6.8, 7.7, 8.8, 10.1, 10.3, 10.4, 12.1_

- [x] 8. Séance integration, styling and accessibility
  - [x] 8.1 Wire the Pop_Quiz_Button into `src/ui/features/seance/Seance.tsx`
    - Add a "Pop Quiz" dock button, disabled while `generating` with `aria-describedby` pointing at a visually hidden reason, and kept enabled when the full ghost is not ready.
    - On click, render `QuizScreenLazy` inside the Séance `Window` under `Suspense` with the themed fallback. Pass `chunks`, `index`, `fullGhostReady` and `backend`, and let `onClose` return to the conversation with no store write.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 3.1, 11.4, 11.5_

  - [x] 8.2 Finish `quiz.module.css` and mascot wiring
    - Use only tokens from `tokens.css`, a visible focus ring on every interactive element, and a single scrolling content area with a non-scrolling header so a Question, its 4 Choices and Next fit at 1366×768 without horizontal scroll.
    - Under 768px, show a full-bleed sheet with choices at least 44px tall.
    - Wire `GhostMascot` moods (`answering`, `idle`, `silent`) with the `scene-motion` timings, and remove all animation and transitions under `prefers-reduced-motion: reduce`.
    - _Requirements: 10.2, 10.5, 10.6, 10.7, 10.8, 10.9_

  - [x] 8.3 Write Séance tests for the button
    - Add cases to the existing Séance UI tests: Pop Quiz button is present, disabled with a description while generating, enabled when the ghost is not ready, and reduced-motion suppresses the mood animation classes.
    - _Requirements: 1.1, 1.3, 1.4, 10.5, 11.4, 12.1_

- [x] 9. End-to-end and purity checks
  - [x] 9.1 Write the Playwright flow in `e2e/pop-quiz.spec.ts`
    - Open the demo disc, start Pop Quiz in whisper mode, answer 5 Questions with the keyboard, and assert the End_Screen "S/N — message" heading.
    - _Requirements: 12.5, 12.6_

  - [x] 9.2 Write the purity test in `tests/quiz-purity.test.ts`
    - Read every file under `src/core/quiz/` and assert there are no React imports, no `fetch`, `XMLHttpRequest` or `WebSocket` use, and no `any` type annotations.
    - _Requirements: 2.6, 11.2, 11.3_

- [x] 10. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property-based tests and can be skipped for a faster MVP. Required unit, fixture, timing, upgrade and purity tests are not optional.
- Requirement 12.5 also asks for a manual Playwright MCP run against the dev server or the live site. That run is not a coding task, so the plan covers it with the stored Playwright test in 9.1.
- Each property test file must tag every test with `// Feature: pop-quiz, Property N: <title>` and run at least 100 cases.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3", "2.1"] },
    { "id": 3, "tasks": ["2.2", "3.1", "4.1", "6.1"] },
    { "id": 4, "tasks": ["3.2", "3.3", "3.4", "3.5", "3.6", "4.2", "6.2"] },
    { "id": 5, "tasks": ["4.3", "4.4", "4.5", "5.1", "6.3", "6.4", "6.5"] },
    { "id": 6, "tasks": ["5.2", "5.3", "5.4", "5.5", "7.1"] },
    { "id": 7, "tasks": ["7.2"] },
    { "id": 8, "tasks": ["7.3", "8.1", "8.2"] },
    { "id": 9, "tasks": ["8.3", "9.1", "9.2"] },
    { "id": 10, "tasks": ["10"] }
  ]
}
```
