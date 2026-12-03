# Design Document

## Overview

Pop Quiz adds a 5-question quiz, generated only from the Chunks of the Disc currently open in the Séance, reachable from a button in the Séance dock. It reuses the existing retrieval and LLM infrastructure instead of inventing parallel versions:

- **Sentence splitting and Markdown cleanup** are lifted out of `whisperAnswer`'s private helpers in `src/core/retrieve` and exported so whisper answers, the Whisper_Generator and the Ghost_Generator all build `Source_Sentence`s the same way.
- **`tokenize`, `termsMatch`, `STOPWORDS`, `Citation`** from `src/core/retrieve` are reused unchanged. The `BM25Index` is still passed to the quiz, but only to decide whether the Disc has been indexed at all (Req 5.1); Key_Term ranking no longer reads its chunk-level `docFrequency` (see "Deviations from requirements.md").
- **LlmBackend** (`init`/`generate` with `onToken` and `AbortSignal`) is reused unchanged from `src/core/llm`; the Ghost_Generator calls `generate` with its own quiz prompt the same way Séance calls it with a chat prompt, and reuses `sanitizeAnswer` before JSON-extracting the output.
- **IndexedDB** (`src/core/db`, `idb`, the `upgrade`/`blocking`/`terminated` pattern) gets one more store (`quizResults`) via a `DB_VERSION` bump from 2 to 3, following the same "only create if missing" branch the `chatHistory` store used for the 1 → 2 bump.
- **`deleteDisc`** (`src/core/disc`) is extended to delete a Disc's `quizResults` in the same transaction it already uses for `chunks`/`indexes`/`chatHistory`.
- **UI shell**: the Quiz_Screen is a new lazy-loaded window content mounted inside the Séance `Window` (reusing `fill`), using the existing `safeLazy` helper from `src/ui/three/safe-lazy.ts` so a stale deploy reloads once instead of crashing, and `GhostMascot`/`scene-motion` moods are reused for the quiz's feedback moments.

All question generation, scoring and persistence logic is pure TypeScript in `src/core/quiz` (no React, no network), per `tech.md` and `structure.md`. Everything runs on the main thread: the 200 ms budget (Req 2.5) is met by keeping the Whisper_Generator's work to string/array/map operations over a Disc already loaded in memory, with one catalog pass and one term-to-sentence lookup built per session.

### Design terms added by this design

- **Answer_Key**: the Choice at `choices[correctIndex]`. `requirements.md` calls it "the correct Choice"; this design uses Answer_Key (and `answerKey` in code) so it cannot be confused with "a choice that happens to occur in the notes". Every grounding rule below is stated about the Answer_Key.
- **Section**: a run of the Disc's text under one Markdown heading (or, in text with no headings, one blank-line-separated paragraph). Sections are the "documents" used for Key_Term ranking and the "context" shown above a question.
- **Content word**: a token that passes the Key_Term filters (below) except for the "must be a ranked term" part. Used to measure how much two sentences share.
- **Concept_Term**: a Key_Term that names a concept rather than an action or a quality. A token is a Concept_Term when it is in a heading, in bold, in a table's first column, an acronym, or in the prose sentences of 2 or more Sections (`CONCEPT_MIN_SECTIONS`; table value cells do not count, because they are terse verb phrases such as "Release usable energy from food"). It is excluded when it occurs 2 or more times (`FRAGMENT_MIN_OCCURRENCES`) and every occurrence is followed by the same content word, which marks it as a fragment of a compound ("amino" in "amino acids"); a single occurrence is not evidence ("Magma rises" is not a compound). Only Concept_Terms are ranked, blanked or offered as whisper distractors, so the grammar of a stem never gives the answer away (no verb blanks such as "controls", no adjective distractors such as "green" or "usable"). Stored as `SentenceCatalog.concepts`.

### Deviations from requirements.md

`requirements.md` is not edited. Where this design is stricter than, or differs from, a requirement it says so here; the requirement IDs stay valid for everything else.

| Requirement | Design-level change |
|---|---|
| 2.1, 3.2 | Key_Terms are ranked by tf-idf with document frequency counted per Section, computed from the Sentence_Catalog, not by IDF over chunks from `BM25Index.docFrequency`. The `BM25Index` only gates the "no notes" case (5.1). |
| 3.1 (Key_Term definition in the Glossary) | Key_Term also excludes `QUIZ_STOPWORDS`, and the 4-letter minimum has an exception for ALL-CAPS acronyms of 2 to 5 letters (DNA, ATP). Whisper Questions further restrict Key_Terms to Concept_Terms (see "Design terms"). |
| 3.3 | The Key_Term must occur in the Source_Sentence exactly once, and the sentence must have 6 to 35 words and not start with a back-reference ("It", "This", "The products", …; the pronoun list is a minimum, not a closed list). The blanked term must not sit inside a dependent relative clause (", which …", "that …", "who …") whose antecedent is not in the sentence, and the stem left after blanking must keep at least 4 content words. |
| 3.5, 3.7, 3.11 | All four Choices are shown in lower case, except acronyms, so capitalization never reveals the Answer_Key. The Answer_Key is the lower-cased (or acronym-cased) form of the blanked token, not the token with its original casing. |
| 3.6 | Distractors come only from other ranked Key_Terms of the same Disc, which are all Concept_Terms (same Section preferred), never from the general vocabulary, and must pass extra filters (length window `DISTRACTOR_LENGTH_WINDOW`, absent from the source sentence and from closely related sentences). The related-sentence rule is shared with ghost Questions (4.4) through one helper, `appearsInRelatedSentence`. |
| 3.12 | The blank round-trip holds case-insensitively, because the Answer_Key is lower-cased. |
| 4.4 | "Occurs in the Chunk" becomes "occurs in the sentence named by `sentenceId`". Choices are 1 to 3 words; multi-word answers need all tokens adjacent and in order. The prompt must share 2 or more content words with that sentence and must not contain the Answer_Key. Choices must also differ under `termsMatch`. A ghost distractor must not appear in any other sentence related to the cited one (2 or more shared content words), and the cited sentence passes the same back-reference, dependent-clause and stem-size eligibility as a whisper sentence. |
| 6.1, 6.4 | The Quiz_Screen additionally shows the Section heading ("From: Photosynthesis") above each question when the Section has one. |
| 6.1 | Every Question shows the instruction "Fill in the blank:" above the stem, directly after the "From: <heading>" line (or first, when there is no heading). The instruction is shown for ghost Questions too, so the screen reads the same in both modes. |
| 2.3 | Requirement 2.3 still holds ("at least Quiz_Size valid Questions can be built"), but "valid" is now stricter, so small Discs can yield fewer than 5 questions more often. |

## Architecture

```mermaid
flowchart TD
    Btn["Pop_Quiz_Button\n(Seance.tsx dock)"] -- click --> Screen["QuizScreen\n(src/ui/features/quiz, lazy)"]
    Screen -- "Chunk[], BM25Index (gate only)" --> Gen["generateQuiz()\n(src/core/quiz/generator.ts)"]
    Gen --> Catalog["buildSentenceCatalog()\n(src/core/quiz/catalog.ts)\nstitch pages, sections, table rows,\nbold/heading terms, acronyms"]
    Gen -- "Full_Ghost_Ready?" --> Decision{whisper or ghost}
    Decision -- no GPU / not ready --> Whisper["generateWhisperQuiz()\n(src/core/quiz/whisper.ts)"]
    Decision -- ready --> Ghost["generateGhostQuiz()\n(src/core/quiz/ghost.ts)"]
    Whisper --> Terms["terms.ts\nfindTermOffsets, filters,\nQUIZ_STOPWORDS"]
    Ghost --> Terms
    Ghost -- "Prompt" --> LLM["LlmBackend.generate\n(src/core/llm, reused)"]
    LLM -- "streamed text" --> Ghost
    Ghost -- "validate() zod, then acceptQuestion()" --> Schema["QuizResponseSchema\n(src/core/quiz/schema.ts)"]
    Ghost -- "invalid/partial/timeout/abort" --> Whisper
    Whisper --> Questions["Question[]"]
    Ghost --> Questions
    Questions --> Screen
    Screen -- "on End_Screen" --> Store["saveQuizResult() / listQuizResults()\n(src/core/quiz/store.ts)"]
    Store --> IDB[("IndexedDB ghost-tutor\nquizResults store")]
    Screen -. mood .-> Mascot["GhostMascot\n(src/ui/three, reused)"]
```

Flow for one `Quiz_Session`:

1. The student activates the Pop_Quiz_Button in the Séance dock. The Séance already holds the Current_Disc's `Chunk[]` and `BM25Index` in memory (`allChunks`, `indexRef`), so the `QuizScreen` is mounted with those as props — no extra DB read on open, matching Req 2.1.
2. `QuizScreen` calls `generateQuiz({ chunks, index, mode, backend, seed })`, where `mode` is `'whisper'` if `!fullGhostReady` (the same flag the Séance computes) and `'ghost'` otherwise (Req 3.1, 11.4). `generateQuiz` calls `buildSentenceCatalog(chunks)` once.
3. **Catalog**: `buildSentenceCatalog` stitches each page's overlapping Chunks back into the page text, walks it line by line to find headings (Sections), table rows, bold terms and acronyms, and emits one `CatalogEntry` per clean sentence, with its Section heading and the spans of text that may be blanked.
4. **Whisper path**: `generateWhisperQuiz` ranks Key_Terms by per-Section tf-idf, takes the top 10 in a seed-shuffled order, picks a seed-shuffled eligible sentence for each, blanks the single occurrence found by `findTermOffsets`, builds distractors from other Key_Terms, and returns up to `QUIZ_SIZE` Questions synchronously (Req 2.5, 3.2–3.12).
5. **Ghost path**: `generateGhostQuiz` builds a numbered-sentence prompt from the eligible catalog sentences (capped in size), calls `backend.generate` with an `AbortController` tied to a 60 s timer and the Stop control, extracts/validates JSON against `QuizResponseSchema`, accepts valid questions through `acceptQuestion` (sentence-level grounding), and fills any shortfall from `generateWhisperQuiz` using sentences not already used (Req 4.1–4.7, 2.3, 2.4).
6. `QuizScreen` renders one `Question` at a time with its Section line, 4 choices, a citation chip and progress text; selecting a choice locks it, shows "Correct"/"Wrong" as text plus the Source_Sentence, and reveals "Next" / "See score" (Req 6.1–6.8).
7. After the last Question, the End_Screen shows `"S/N — message"` from `scoreMessage(s, n)`, saves one `QuizResult` via `saveQuizResult`, and loads the Disc's best score/attempt count via `listQuizResults` (Req 7.1–7.4, 8.5, 8.7). Closing before this point makes no store call (Req 1.6).
8. Retry calls `generateQuiz` again with a new random seed and whatever `mode` is current at that moment (Req 7.5). Because the seed also shuffles which Key_Terms and which sentences are used (see Whisper_Generator), a retry gives a different set of questions on the same Disc.

## Components and Interfaces

### `src/core/quiz/types.ts` — shared types

```ts
import type { Citation } from '../retrieve';

/** One answer option of a Question, already normalised (trimmed; lower case except acronyms). */
export type Choice = string;

export interface Question {
  prompt: string;
  /** Always length 4, pairwise distinct. */
  choices: Choice[];
  /** Index of the Answer_Key: choices[correctIndex]. */
  correctIndex: number;
  sourceSentence: string;
  citation: Citation;
  /** Heading of the Section the Source_Sentence is in; undefined when the Section has none. Shown as "From: …". */
  section?: string;
}

/** The Answer_Key of a Question (choices[correctIndex]). */
export function answerKey(q: Question): Choice;

export type QuizMode = 'whisper' | 'ghost';

/** Number of Questions in one Quiz_Session. */
export const QUIZ_SIZE = 5;

export interface GeneratorResult {
  questions: Question[];
  /** The mode that actually produced the session: 'ghost' only if at least one ghost Question was accepted. */
  mode: QuizMode;
}
```

### `src/core/quiz/terms.ts` — term matching and Key_Term filters (new, small)

This file holds the one function that locates a term in a sentence, plus the filters every other quiz module shares. It imports only `tokenize`, `termsMatch` and `STOPWORDS` from `src/core/retrieve`.

```ts
import { STOPWORDS, termsMatch, tokenize } from '../retrieve';

export const QUIZ_MIN_WORDS = 6;
export const QUIZ_MAX_WORDS = 35;
export const MAX_CHOICE_WORDS = 3;
export const MIN_SHARED_CONTENT_WORDS = 2;
/** Fewest content words the stem must keep after the blank is inserted. */
export const MIN_STEM_CONTENT_WORDS = 4;
/**
 * A distractor's length must lie within [answer * (1 - W), answer * (1 + W)] characters.
 * Single named constant: if the biology fixture test cannot reach 5 questions per seed, this is the
 * FIRST thing relaxed (0.5 -> 0.6), before any other rule is changed.
 */
export const DISTRACTOR_LENGTH_WINDOW = 0.5;

/**
 * Generic English filler that is never a good quiz answer or distractor, used in addition to
 * STOPWORDS. It is a general-purpose list (vague quantifiers, determiners, light verbs, generic
 * nouns and number words), for example: thing(s), many, most, some, each, every, other, another,
 * often, usually, called, make(s), made, example, ten, twenty, hundred, across, inside, outside,
 * large, small, basic, typical. It contains no subject-specific words and is not tuned to any
 * Disc or to the demo disc; it never contains acronyms. Any demo-specific exclusion (for example
 * a word the biology fixture test wants to keep out of the top terms) lives only in test setup,
 * never in this set.
 */
export const QUIZ_STOPWORDS: ReadonlySet<string>;

/** A half-open character range [start, end) in a sentence string. */
export interface TermSpan {
  start: number;
  end: number;
}

/**
 * THE one function that finds a term in a sentence. `term` is 1 to MAX_CHOICE_WORDS words;
 * it is split with `tokenize`, and the sentence is scanned with the same word rule
 * (runs of letters/digits, compared case-insensitively). A match is a run of sentence words equal
 * to the term's words, adjacent and in order, where the gap between consecutive matched words is
 * only whitespace and/or hyphens. Matches are whole words: "cell" does not match "cells". Returns
 * the non-overlapping spans, in order, from the start of the first matched word to the end of the
 * last; returns [] for an empty term or one longer than MAX_CHOICE_WORDS words.
 *
 * Both "does this sentence contain the term" (selection, grounding checks) and "which text do I
 * blank" (blanking) call this function, so they cannot disagree.
 */
export function findTermOffsets(sentence: string, term: string): TermSpan[];

/**
 * Like findTermOffsets for a single-word `choice`, but also true when any sentence word satisfies
 * termsMatch (plural/stem variants); for a multi-word `choice` it is findTermOffsets(...).length > 0.
 * Used wherever "appears in" must be conservative: distractors, stem-leak checks.
 */
export function appearsIn(text: string, choice: string): boolean;

/**
 * Key_Term filter, applied to Key_Terms and to distractors alike: not in STOPWORDS or
 * QUIZ_STOPWORDS; contains a letter; and length >= 4, OR the term is in `acronyms`
 * (ALL-CAPS words of 2 to 5 letters found in the Disc, kept in lower case in `acronyms`).
 */
export function isKeyTermCandidate(term: string, acronyms: ReadonlySet<string>): boolean;

/** Choice display form: trimmed, whitespace-collapsed, lower case unless every word is an acronym (then upper case). */
export function displayChoice(term: string, acronyms: ReadonlySet<string>): Choice;

/** True when two Choices count as the same answer: equal after trim/lower-case, or same word count with every word pair satisfying termsMatch. */
export function choicesMatch(a: Choice, b: Choice): boolean;

/** Distinct Content words of a sentence or prompt (tokens passing isKeyTermCandidate), as a set. */
export function contentWords(text: string, acronyms: ReadonlySet<string>): Set<string>;

/**
 * True when a sentence opens with a reference to earlier text, so it is not usable as a stand-alone
 * stem. The opener list (It, Its, This, These, They, Their, Those, He, She, The products,
 * The result(s)) is a MINIMUM, not a closed list: the implementation may add further back-reference
 * openers (for example "Such", "Both", "Here", "Then", "Therefore", "Thus", "As a result") and the
 * tests treat the list above as the floor.
 */
export function startsWithBackReference(sentence: string): boolean;

/**
 * True when `span` (the blanked term) lies inside a relative clause that depends on text outside the
 * sentence: the clause starts at ", which", ", who", ", whom", ", whose" or " that" / " who" /
 * " which" and the nearest preceding noun it could modify is not available in the sentence once the
 * clause is removed (that is, the clause is the sentence's main predicate frame, or fewer than 2
 * content words precede it). Example: "...called ATP, which the cell spends on ..." with the blank
 * inside the ", which ..." clause. Conservative: when in doubt it returns true and the sentence is
 * skipped. A term in the main clause, before any relative-clause marker, returns false.
 */
export function inDependentClause(sentence: string, span: TermSpan): boolean;

/**
 * Number of distinct content words (contentWords) left in the stem after `span` is replaced by the
 * blank marker. Used with MIN_STEM_CONTENT_WORDS: a stem with fewer than 4 content words is skipped.
 */
export function stemContentWordCount(sentence: string, span: TermSpan, acronyms: ReadonlySet<string>): number;

/** Number of words (runs of letters/digits) in a sentence. */
export function wordCount(sentence: string): number;
```

### `src/core/quiz/catalog.ts` — shared sentence model

```ts
import type { Chunk } from '../ingest';
import type { Citation } from '../retrieve';
import type { TermSpan } from './terms';

export interface CatalogEntry {
  id: number; // Sentence_Id, 0-based, stable within one catalog build
  sentence: string; // Source_Sentence: clean, >= 3 words (splitSentences' own floor)
  citation: Citation;
  /** Index into SentenceCatalog.sections. */
  sectionId: number;
  /** Heading text of that Section (markdown removed); undefined when it has none. */
  heading?: string;
  kind: 'prose' | 'table';
  /**
   * Character ranges of `sentence` in which a term may be blanked. For prose: the whole sentence.
   * For a table row sentence: the row-label cell and the value cell only, not the column header or
   * the " — " / ": " glue, so a blank always lies inside one cell.
   */
  blankable: TermSpan[];
  /** Distinct Content words (see terms.ts), precomputed for the "shares 2 content words" rules. */
  content: Set<string>;
}

export interface SectionInfo {
  id: number;
  heading?: string;
  /** Distinct lower-case tokens of the Section's sentences and heading. */
  terms: Set<string>;
}

export interface SentenceCatalog {
  entries: CatalogEntry[];
  /** Only Sections that contain at least one entry. */
  sections: SectionInfo[];
  /** Total occurrences of each token across all entries (tf over the Disc), in first-appearance order. */
  termFrequency: Map<string, number>;
  /** Tokens that appear in a heading, in bold, or in the first column of a table row. */
  emphasised: Set<string>;
  /** Lower-case forms of ALL-CAPS words of 2 to 5 letters (DNA -> "dna", ATP -> "atp"). */
  acronyms: Set<string>;
  /** Concept_Terms (see "Design terms"): the only tokens the Whisper_Generator ranks. */
  concepts: Set<string>;
}

/** Fewest Sections whose prose must contain a token for the "spread" route to Concept_Term. */
export const CONCEPT_MIN_SECTIONS = 2;
/** Fewest occurrences before "always followed by the same content word" marks a fragment. */
export const FRAGMENT_MIN_OCCURRENCES = 2;

/**
 * Builds the SentenceCatalog for a Disc's Chunks. Chunks are read as given by the caller, which
 * already filters by discId (Req 2.1). Steps, all pure string work on the Chunk text:
 *
 * 1. Stitch. Group Chunks by (fileName, pageNumber) in first-appearance order, sort each group by
 *    `startOffset`, and rebuild the page text by appending, for each Chunk, the part of `text` that
 *    starts at or after the previous end (`startOffset + text.length`). `chunkPage` overlaps
 *    consecutive Chunks by up to CHUNK_OVERLAP characters and cuts at word boundaries, so this
 *    removes duplicate sentences and reunites sentences that a Chunk boundary cut in half.
 * 2. Walk the stitched text line by line (this is the Markdown structure read; no parser library):
 *    - `^\s{0,3}#{1,6}\s+(.*)` starts a new Section whose heading is the cleaned text; the heading's
 *      tokens go into `emphasised`.
 *    - A pipe line followed by a separator line (`|---|---|`) starts a table: the first line holds
 *      the column headers, each following pipe line is a row. The first cell of a row is the row
 *      label; its tokens go into `emphasised` (first column). Each other cell becomes one table
 *      entry "<row label> — <column header>: <cell text>" (kind 'table', `blankable` = the label
 *      span and the cell-text span). Pipe lines with no separator line fall back to the existing
 *      `stripMarkdown` flattening as prose.
 *    - Any other line goes through the exported `splitSentences` (kind 'prose'). Text inside
 *      `**…**` or `__…__` on the line goes into `emphasised` before the markers are stripped.
 *    - Text before the first heading of a page, or a page with no headings at all, is split into
 *      Sections at blank lines (heading undefined), so tf-idf still has more than one "document".
 *    - Horizontal rules and blank lines are skipped (as `cleanMarkdownText` does).
 * 3. Acronyms: every word of 2 to 5 upper-case letters (`\b\p{Lu}{2,5}\b`) on a line that is not
 *    entirely upper case is recorded in `acronyms` in lower case.
 * 4. Number entries 0.. in reading order, drop exact duplicate sentences, drop Sections left with no
 *    entry, and fill `termFrequency` and each Section's `terms`.
 * 5. Concept_Terms: one pass over the entries' tokens (prose sentences whole; table entries per
 *    label and cell, so the " — Header: " glue is ignored) records, per token, its occurrence
 *    count, the Sections whose prose contains it, and whether it always has the same next word.
 *    `concepts` = tokens of `termFrequency` that are emphasised, acronyms, or in the prose of
 *    CONCEPT_MIN_SECTIONS or more Sections, minus fragments (FRAGMENT_MIN_OCCURRENCES or more
 *    occurrences, all followed by the same content word).
 */
export function buildSentenceCatalog(chunks: Chunk[]): SentenceCatalog;

/**
 * THE one "related sentence" rule, shared by the Whisper_Generator (distractor filter) and
 * acceptQuestion (rule 7). Returns true when `term` appears (appearsIn) in any catalog entry other
 * than `source` that shares at least MIN_SHARED_CONTENT_WORDS (2) content words with `source`
 * (compared with `entry.content`, words matched with termsMatch). Callers may pass a prebuilt
 * term-to-entry-ids lookup through the optional `lookup` argument; the result is identical.
 */
export function appearsInRelatedSentence(
  catalog: SentenceCatalog,
  source: CatalogEntry,
  term: string,
  lookup?: ReadonlyMap<string, readonly number[]>,
): boolean;
```

`buildSentenceCatalog` reuses the sentence-splitting logic in `whisperAnswer`. Today `splitSentences`/`stripMarkdown` in `src/core/retrieve/index.ts` are module-private; this design exports them (`export function splitSentences(text: string): string[]` and `export function stripMarkdown(fragment: string): string`, unchanged bodies). This is the one change to `src/core/retrieve`'s public surface; `whisperAnswer` itself is untouched. Whisper chat answers and prose quiz sentences therefore agree on what counts as one sentence. Table rows are the one deliberate difference: whisper chat keeps the flat `cell — cell — cell.` form, the quiz uses `<row label> — <column header>: <cell text>` so a stem always says which property of which row it is asking about.

For `public/demo/biology.md` this yields seven Sections (The cell, Organelles, Mitochondria, Photosynthesis, Respiration and photosynthesis compared, DNA and genes, Cell division; the title `# Cell Biology Basics` has no body and is dropped), table entries such as `Mitochondria — Function: Release usable energy from food.` and `Chloroplasts — Found in: Plant cells and algae.`, `emphasised` containing the headings' words, the bold row labels (nucleus, mitochondria, ribosomes, chloroplasts, membrane) and `acronyms` = {dna, atp}. The ranked Concept_Terms are nucleus, ribosomes, membrane, mitochondria, chloroplasts, photosynthesis, division, respiration, organelles, dna, cell, cells, glucose, molecule, energy and atp; verbs and adjectives from table cells or single Sections (controls, release, stores, absorbs, contain, tiny, green, usable) and the fragment amino are not among them.

### `src/core/quiz/whisper.ts` — Whisper_Generator

```ts
import type { CatalogEntry, SentenceCatalog } from './catalog';
import type { TermSpan } from './terms';
import type { Question } from './types';

/** Deterministic PRNG so the same seed always produces the same Quiz_Session (mulberry32). */
export function createRng(seed: number): () => number;

/** In-place-free Fisher–Yates shuffle driven by `rng`; returns a new array. */
export function shuffle<T>(items: readonly T[], rng: () => number): T[];

export interface KeyTerm {
  term: string;
  score: number;
}

/** Most top-ranked Key_Terms whose order the seed shuffles. */
export const KEY_TERM_POOL = 10;
/** Weight applied to terms that are in a heading, in bold, or in a table's first column. */
export const EMPHASIS_WEIGHT = 3;

/**
 * Ranks the Disc's terms by tf-idf with document frequency counted per Section:
 *   df    = number of Sections whose `terms` contain the term
 *   N     = catalog.sections.length
 *   idf   = ln(1 + (N - df + 0.5) / (df + 0.5))
 *   score = (1 + ln(tf)) * idf * (emphasised ? EMPHASIS_WEIGHT : 1),   tf = catalog.termFrequency
 * Only Concept_Terms (catalog.concepts) passing isKeyTermCandidate(term, catalog.acronyms) are
 * ranked, so only Concept_Terms can be blanked or become distractors. Sorted by score
 * descending, ties by first appearance in the catalog. Counting per Section (not per chunk) keeps
 * words that are spread over the whole Disc from ranking high, and the length rule keeps acronyms
 * such as DNA and ATP in the ranking.
 */
export function rankKeyTerms(catalog: SentenceCatalog): KeyTerm[];

/**
 * The one blanking function. Returns the blanked prompt and the removed span, or undefined.
 * It calls findTermOffsets(entry.sentence, term) and succeeds only when there is exactly one span
 * and that span lies entirely inside one `entry.blankable` range. The span is replaced by "_____".
 * It additionally returns undefined if the blanked prompt still contains a word satisfying
 * termsMatch with the term (a stem variant such as "mitochondrion" would give the answer away).
 */
export function blankTerm(
  entry: CatalogEntry,
  term: string,
): { prompt: string; span: TermSpan } | undefined;

export interface WhisperOptions {
  /** Sentence_Ids that must not be used (those already used by accepted ghost Questions). */
  excludeSentenceIds?: ReadonlySet<number>;
  /** How many Questions to build; defaults to QUIZ_SIZE. */
  count?: number;
}

/**
 * Builds up to `count` whisper Questions. See the algorithm below.
 */
export function generateWhisperQuiz(
  catalog: SentenceCatalog,
  rng: () => number,
  options?: WhisperOptions,
): Question[];
```

Algorithm (meets Req 2.5's 200 ms budget: one pass over the catalog vocabulary, one term-to-entries lookup built once, no I/O):

1. **Rank**: `rankKeyTerms(catalog)` gives the ranked Key_Terms, all of them Concept_Terms. Only these terms are blanked.
2. **Eligible sentences** for a term: entries that are not excluded or already used and that satisfy all of: `wordCount` from `QUIZ_MIN_WORDS` (6) to `QUIZ_MAX_WORDS` (35); not `startsWithBackReference` (table entries start with a row label, so they pass; the pronoun list is a minimum, not a closed list); `blankTerm(entry, term)` succeeds, which means the term occurs exactly once and inside one cell/sentence; the blanked span is not `inDependentClause(entry.sentence, span)` (so "…called ATP, which the cell spends on …" is skipped when the blank is inside the ", which …" clause); `stemContentWordCount(entry.sentence, span, acronyms) >= MIN_STEM_CONTENT_WORDS` (4); and no word of the entry's Section heading satisfies `termsMatch` with the term (otherwise the "From: …" line would give the answer away).
3. **Candidate order (Retry variety)**: take the first `KEY_TERM_POOL` ranked terms that have at least one eligible sentence, shuffle them with `rng`, then append the remaining ranked terms in rank order. For each term in that order, shuffle its eligible sentences with `rng` and try them in that order. A sentence is skipped first if `clashesWithEarlier(prompt, term, earlier)` holds, where `earlier` is `options.priorQuestions` followed by the Questions accepted so far: its stem contains (`appearsIn`) the Answer_Key of an earlier Question, or its Answer_Key appears in an earlier stem. The next candidate is tried instead; `generateQuiz` applies the same check to ghost Questions and passes them as `priorQuestions` to the whisper fill. The first sentence for which step 4 finds 3 distractors becomes the Question; if none does, the term is skipped (Req 5.4) and the next term is tried. Stop at `count` Questions or when the list is exhausted. A used sentence is never reused (Req 2.4).
4. **Distractors**: candidates are the other ranked Key_Terms of the Disc (so they are Concept_Terms and already pass `isKeyTermCandidate`, i.e. the same filters as the Key_Term itself). A candidate `d` for answer `a` is kept only if all hold:
   - `a.length * (1 - DISTRACTOR_LENGTH_WINDOW) <= d.length <= a.length * (1 + DISTRACTOR_LENGTH_WINDOW)` (characters; the constant is 0.5);
   - not `termsMatch(d, a)` in either direction;
   - `!appearsIn(source.sentence, d)`;
   - `!appearsInRelatedSentence(catalog, source, d)`: `d` does not occur in any other sentence that shares `MIN_SHARED_CONTENT_WORDS` (2) or more content words with the source. The helper is defined once in `catalog.ts` and `acceptQuestion` (rule 7) calls the same one;
   - no token of the source entry's Section heading satisfies `termsMatch` with it (a heading word names a category of the answer, e.g. "organelles" in the Organelles table, so it would also be correct);
   - not `termsMatch` with "cell" when the Section heading contains a cell word, or the stem says the answer is found in something (`FOUND_IN`: "found/located/present/occurs/lives/happens in|inside|within", or "in|inside|within [a|the|each|every|all|other] _____"), because "cell"/"cells" is then also a correct place;
   - not `termsMatch` with a distractor already chosen.
   Kept candidates are split into those present in the source's Section (`catalog.sections[sectionId].terms`) and the rest; each group is shuffled with `rng`, the same-Section group first, and the first 3 are taken. If fewer than 3 remain, this sentence fails. There is **no fallback to the general vocabulary**: when the Key_Terms cannot supply 3 distractors the question is skipped. The "other entries containing `d`" check uses a term-to-entry-ids lookup built once per call.
5. **Blanking**: the prompt and span come from `blankTerm`. The Answer_Key is `displayChoice(term, catalog.acronyms)`.
6. **Choice order**: all four Choices are passed through `displayChoice`, so all are lower case except acronyms (a Choice in `catalog.acronyms` is upper case). The Answer_Key is placed at `Math.floor(rng() * 4)` among them.
7. **Context and citation**: `section` is the entry's heading, `citation` is the entry's `citation`, `sourceSentence` is the entry's sentence.

`createRng(seed)` is a small, dependency-free PRNG (mulberry32 — public-domain algorithm, no new npm dependency, consistent with "prefer fewer dependencies"). `generateWhisperQuiz(catalog, createRng(seed), options)` is a pure function of its arguments and of the order in which it draws from the generator: pool shuffle first, then for each term in order the sentence shuffle, the two distractor-group shuffles and the position draw. The order is fixed by the algorithm, so the same catalog, seed and options always give the same Questions (Req 3.9). Different seeds change which Key_Terms of the top 10 are asked and in what order, which sentence is used for each, which same-Section distractors are drawn and where the Answer_Key sits, so a Retry on the same Disc gives different questions.

### `src/core/quiz/prompt.ts` — Ghost prompt builder

```ts
import type { SentenceCatalog } from './catalog';

/** Largest number of catalog sentences sent to the model, so the prompt fits a 1B-parameter context. */
export const MAX_CATALOG_SENTENCES = 40;

/**
 * Builds the system/user prompt for the Ghost_Generator. The user message lists up to
 * MAX_CATALOG_SENTENCES eligible sentences (QUIZ_MIN_WORDS..QUIZ_MAX_WORDS words, no back-reference
 * opener; evenly sampled across the catalog if there are more) as "[12] (Photosynthesis) <sentence>"
 * lines, the heading in brackets being omitted when the Section has none. The system message tells
 * the model to answer only with a JSON array of { sentenceId, prompt, choices, correctIndex }, and that:
 *  - sentences are referred to by id, never by text;
 *  - the answer (choices[correctIndex]) is 1 to 3 words copied exactly from the numbered sentence;
 *  - the other 3 choices are 1 to 3 words that do NOT appear in that sentence;
 *  - the question wording reuses words of the sentence but must not contain the answer;
 *  - no sentence id outside the list may be used.
 * No text outside the given sentences is included, so nothing of another Disc can leak in.
 */
export function buildQuizPrompt(catalog: SentenceCatalog): { system: string; user: string };
```

### `src/core/quiz/schema.ts` — validation

```ts
import { z } from 'zod';

/** One question as the LLM must emit it: no sentence text, file name or page number. */
export const RawQuestionSchema = z.object({
  sentenceId: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  choices: z.array(z.string().min(1).max(60)).length(4),
  correctIndex: z.number().int().min(0).max(3),
});
export const QuizResponseSchema = z.array(RawQuestionSchema);
export type RawQuestion = z.infer<typeof RawQuestionSchema>;

/**
 * Finds the first JSON array/object in `text` (the model sometimes wraps JSON in prose or code
 * fences), sanitizes it with the same mark-stripping `sanitizeAnswer` from src/core/llm applies to
 * chat answers, then parses and validates it against QuizResponseSchema. Never throws: returns
 * `{ ok: true, value }` or `{ ok: false }` for any input, including malformed JSON (Req 4.9).
 */
export function extractAndValidate(text: string): { ok: true; value: RawQuestion[] } | { ok: false };
```

The schema only checks shape. The content rules (1 to 3 words, grounding, prompt checks, uniqueness) live in `acceptQuestion`, because they need the catalog.

### `src/core/quiz/ghost.ts` — Ghost_Generator

```ts
import type { LlmBackend } from '../llm';
import type { SentenceCatalog } from './catalog';
import type { Question } from './types';

/** Seconds the Ghost_Generator waits for the LlmBackend before falling back to whisper. */
export const GHOST_TIMEOUT_SECONDS = 60;

export interface GhostProgress {
  elapsedSeconds: number;
  charsReceived: number;
}

/**
 * Asks `backend` for ghost Questions using buildQuizPrompt(catalog), streaming through onToken into
 * a buffer. Resolves with the Questions accepted by acceptQuestion() (below). Resolves to an empty
 * array (never rejects) on invalid/empty output, on the GHOST_TIMEOUT_SECONDS timeout, or when
 * `signal` is already aborted — in every one of those cases the caller falls back to the
 * Whisper_Generator for the missing slots (Req 4.5, 4.6, 4.7). `onProgress` is called after every
 * token with the elapsed seconds and characters received so far, for the Quiz_Screen's "12 / 60 s" display.
 */
export function generateGhostQuiz(
  backend: LlmBackend,
  catalog: SentenceCatalog,
  signal: AbortSignal,
  onProgress: (p: GhostProgress) => void,
): Promise<Question[]>;

/**
 * Accepts a RawQuestion only if ALL of these hold; otherwise returns undefined. Let `entry` be
 * catalog.entries[raw.sentenceId], `choices` the four choices after trim and whitespace collapse,
 * and `answerKey = choices[raw.correctIndex]`:
 *  1. `entry` exists and is eligible: QUIZ_MIN_WORDS..QUIZ_MAX_WORDS words, no back-reference opener
 *     (startsWithBackReference, whose pronoun list is a minimum), and, once the Answer_Key span is
 *     located by rule 3, that span is not inDependentClause(entry.sentence, span) and
 *     stemContentWordCount(entry.sentence, span, acronyms) >= MIN_STEM_CONTENT_WORDS (4). Rule 1 is
 *     evaluated after rule 3 has found the span; if rule 3 fails the question is rejected anyway.
 *  2. Every choice has 1 to MAX_CHOICE_WORDS (3) words and is not empty.
 *  3. The Answer_Key occurs in `entry.sentence` itself (not merely in its Chunk):
 *     findTermOffsets(entry.sentence, answerKey).length >= 1. For a multi-word key all words are
 *     adjacent and in order, as findTermOffsets defines.
 *  4. No other choice (a distractor) appears in `entry.sentence`: !appearsIn(entry.sentence, choice).
 *  5. The choices are pairwise distinct after trim and lower-case, and no two satisfy choicesMatch
 *     (so "mitochondria" and "mitochondrion" cannot both be offered).
 *  6. The prompt shares at least MIN_SHARED_CONTENT_WORDS (2) content words with `entry.sentence`
 *     (contentWords sets intersected, words compared with termsMatch) and does not contain the
 *     Answer_Key: !appearsIn(raw.prompt, answerKey).
 *  7. No distractor appears in a related sentence: for every choice other than the Answer_Key,
 *     !appearsInRelatedSentence(catalog, entry, choice). A related sentence is any other catalog
 *     entry that shares MIN_SHARED_CONTENT_WORDS (2) or more content words with `entry`. This is the
 *     same helper the Whisper_Generator uses, so the rule is defined once.
 * On success the Question's choices are normalised with displayChoice (lower case, acronyms
 * excepted), `correctIndex` is unchanged, and sourceSentence, citation and section come from `entry`.
 */
export function acceptQuestion(raw: RawQuestion, catalog: SentenceCatalog): Question | undefined;
```

Because rule 3 and rule 4 are both about the sentence named by `sentenceId`, a model that points `correctIndex` at a choice that is not in that sentence (a wrong answer key) is rejected, and so is a question whose distractor happens to be in the sentence (two correct answers).

### `src/core/quiz/generator.ts` — orchestration + scoring

```ts
import type { BM25Index } from '../retrieve';
import type { Chunk } from '../ingest';
import type { LlmBackend } from '../llm';
import type { GeneratorResult, QuizMode } from './types';

export interface GenerateQuizOptions {
  chunks: Chunk[];
  /** Only used to tell "this Disc is not indexed" apart from "this Disc has no usable sentences" (Req 5.1). */
  index: BM25Index | undefined;
  mode: QuizMode;
  seed: number;
  /** Only read when mode is 'ghost'. */
  backend?: LlmBackend;
  signal?: AbortSignal;
  onProgress?: (p: { elapsedSeconds: number; charsReceived: number }) => void;
}

/**
 * Builds the SentenceCatalog, then whisper- or ghost-generates up to QUIZ_SIZE Questions. In
 * 'ghost' mode, any shortfall (invalid output, timeout, abort, or fewer than QUIZ_SIZE accepted) is
 * filled with whisper Questions built (generateWhisperQuiz with `excludeSentenceIds` and `count`)
 * from catalog sentences not already used by the accepted ghost Questions, keeping every Question's
 * Source_Sentence distinct (Req 2.4, 4.5). `mode` in the result is 'ghost' only if at least one
 * ghost Question was accepted, else 'whisper' — this is what the Quiz_Screen's status line reads (Req 4.8).
 */
export function generateQuiz(options: GenerateQuizOptions): Promise<GeneratorResult>;

export type ScoreMessage =
  | 'the spirits are delighted'
  | 'the spirits are pleased'
  | 'the spirits are patient'
  | 'the spirits are restless';

/**
 * Score band by ratio s/n (n >= 1, 0 <= s <= n): 1 -> delighted; [0.8, 1) -> pleased;
 * [0.5, 0.8) -> patient; < 0.5 -> restless. Total function: every valid (s, n) maps to exactly one
 * message (Req 7.2, 7.3).
 */
export function scoreMessage(s: number, n: number): ScoreMessage;
```

`generateQuiz` is `async` only because the ghost path awaits `LlmBackend.generate`; in whisper mode it resolves synchronously (no `await` on I/O), so the Quiz_Screen can call it without a loading flash in whisper mode beyond one microtask.

### `src/core/quiz/store.ts` — persistence

```ts
import { z } from 'zod';
import type { QuizMode } from './types';

export interface QuizResult {
  id: string; // crypto.randomUUID()
  discId: string;
  score: number;
  total: number;
  mode: QuizMode;
  completedAt: number; // epoch ms
}

export const QuizResultSchema = z.object({
  id: z.string(),
  discId: z.string(),
  score: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  mode: z.union([z.literal('whisper'), z.literal('ghost')]),
  completedAt: z.number(),
});

/** Appends one Quiz_Result (Req 8.5). */
export async function saveQuizResult(result: QuizResult): Promise<void>;

/**
 * Returns a Disc's Quiz_Results, newest first, validating each with QuizResultSchema and silently
 * dropping records that fail validation (Req 8.11).
 */
export async function listQuizResults(discId: string): Promise<QuizResult[]>;

export interface BestScore {
  best: QuizResult | undefined; // undefined when there are no prior results
  attempts: number;
}

/** Derives the best (highest score/total ratio, ties -> most recent) result and attempt count (Req 8.7). */
export function summarizeResults(results: QuizResult[]): BestScore;
```

`saveQuizResult`/`listQuizResults` are the only functions in `src/core/quiz` that touch `getDb`; everything else in the module is a pure function of its arguments, per `tech.md`'s "no network calls, pure core" rule. `summarizeResults` is kept pure and separate from the DB read so it is unit/property-testable without `fake-indexeddb`.

### `src/core/db` changes

```ts
export const DB_VERSION = 3;

export interface GhostTutorDB extends DBSchema {
  discs: { key: string; value: Disc };
  chunks: { key: string; value: Chunk; indexes: { discId: string } };
  indexes: { key: string; value: BM25Index };
  chatHistory: { key: string; value: ChatTurn; indexes: { discId: string } };
  quizResults: { key: string; value: QuizResult; indexes: { discId: string } };
}
```

The `upgrade` callback gains a third branch, following the exact shape of the existing `chatHistory` branch:

```ts
if (oldVersion < 3 && !db.objectStoreNames.contains('quizResults')) {
  const results = db.createObjectStore('quizResults', { keyPath: 'id' });
  results.createIndex('discId', 'discId');
}
```

This runs for a fresh install (`oldVersion` 0, after the `< 1` and `< 2` branches create everything else) and for an upgrade from version 1 or 2, and never touches `discs`/`chunks`/`indexes`/`chatHistory` (Req 8.1–8.4). `getDb`/`closeDb`, the `blocking()`/`terminated()` handlers, and the module's shape are otherwise unchanged.

### `src/core/disc` change

`deleteDisc` adds `'quizResults'` to its transaction's store list and deletes that Disc's result ids the same way it already deletes `chunks`/`chatHistory` ids (via `tx.objectStore('quizResults').index('discId').getAllKeys(discId)`), inside the same try/abort block, so a failure anywhere in the transaction leaves all four of a Disc's stores and its `discs` row untouched (Req 9.1, 9.2).

### UI: `src/ui/features/quiz`

```
src/ui/features/quiz/
  index.ts              # re-exports QuizScreen (lazy-safe default export for safeLazy)
  QuizScreen.tsx         # default export: the whole quiz flow, mounted inside the Séance Window
  quiz.module.css
  use-quiz-session.ts    # state machine hook (see below)
```

```ts
// src/ui/features/quiz/QuizScreen.tsx
export interface QuizScreenProps {
  discId: string;
  chunks: Chunk[];
  index: BM25Index | undefined;
  fullGhostReady: boolean;
  backend?: LlmBackend; // same backend instance the Séance already created/holds
  onClose: () => void;
}
export default function QuizScreen(props: QuizScreenProps): JSX.Element;
```

**Mounting.** `Seance.tsx`'s dock gains a button:

```tsx
<button
  type="button"
  className={styles.button}
  disabled={generating}
  aria-describedby={generating ? 'pop-quiz-disabled-reason' : undefined}
  onClick={() => setQuizOpen(true)}
>
  Pop Quiz
</button>
{generating && (
  <span id="pop-quiz-disabled-reason" className={styles.visuallyHidden}>
    Pop Quiz is unavailable while the ghost is answering your question.
  </span>
)}
```

(Req 1.1, 1.4; `styles.visuallyHidden` mirrors the pattern already used in `Window.tsx`'s move hint.) When `quizOpen` is true, the Séance renders the lazily-loaded `QuizScreenLazy` from `src/ui/three/safe-lazy.ts`'s `safeLazy`, wrapped in `Suspense` with the themed fallback "The ghost is writing your quiz…" (Req 1.5, 11.5):

```ts
// src/ui/features/quiz/index.ts
import { safeLazy } from '../../three/safe-lazy';
export const QuizScreenLazy = safeLazy(
  () => import('./QuizScreen'),
  () => <p role="status">The quiz couldn't load. Close and reopen this disc to try again.</p>,
);
```

The `QuizScreen` replaces the Séance's own content inside the same `Window` (`fill`), rather than opening a second `Window`, since Req 1.6/1.2 describe it as part of the Séance window, and this avoids a second window-manager entry; `onClose` flips `quizOpen` back to `false` with no store write.

**State machine** (`use-quiz-session.ts`):

```ts
export type QuizSessionState =
  | { phase: 'loading' } // building catalog + generating; shows GHOST progress once mode is 'ghost'
  | { phase: 'empty' }                                   // 5.3: 0 valid questions
  | { phase: 'tooFewNotes' }                              // 5.1: no chunks/index
  | { phase: 'loadError' }                                // 5.5
  | { phase: 'question'; index: number; questions: Question[]; mode: QuizMode; answered?: { choice: number; correct: boolean } }
  | { phase: 'end'; score: number; total: number; mode: QuizMode };
```

Transitions: `loading → tooFewNotes` (no chunks/index) or `loading → empty` (generator returns 0 questions) or `loading → question` (generator returns 1..5 questions, `index: 0`); `question → question` (select a choice sets `answered`; "Next" advances `index` and clears `answered`); last question's "See score" → `end` (also triggers `saveQuizResult`); `end` "Retry" → `loading` with a fresh seed; any phase's "Close"/Escape → `onClose()` with no further store write unless already in `end` (which already saved).

**Screens and their key behaviors:**

- **Loading**: `role="status"` text "The ghost is writing your quiz…"; once `mode` resolves to `'ghost'` and generation is in flight, also shows a Stop button and `"{elapsed} / 60 s · {chars} chars"` next to it (Req 1.5, 4.6, 10.10); Stop calls `signal.abort()` via the same `AbortController` pattern Séance uses.
- **Too few notes** (5.1): themed message, a Close control, no question rendered.
- **Fewer than 5 but ≥ 1** (5.2): the question screen shows `"This disc has material for {total} questions."` above the first question instead of changing the progress format.
- **Empty** (5.3): "The spirits cannot find enough in these notes to ask a question…", Close control, no `QuizResult` saved.
- **Load error** (5.5): "The quiz couldn't load your notes. Close this window and reopen the disc to try again."
- **Question**: a context line `"From: {section}"` (omitted when `question.section` is undefined), then the instruction line `"Fill in the blank:"` (always shown), then the prompt (the stem). The radio group is labelled by the instruction and the stem together (`role="radiogroup" aria-labelledby` pointing at the instruction element and the stem element, so a screen reader reads "Fill in the blank: …"), 4 `role="radio"` choices, progress `"Question {index+1} of {total}"`, a `Citation_Chip` button (reusing the Séance's `.chip` style), number keys 1–4 bound via `onKeyDown` on the radiogroup container while unanswered (Req 6.1–6.3, 6.8, 10.1, 10.3). The "From:" line and the "Fill in the blank:" instruction sit in the non-scrolling header, in that order, above the stem and next to the progress text, so they never push the choices out of view at 1366×768.
- **Feedback** (after a choice is picked): choices become `disabled`/`aria-disabled`, an `aria-live="polite"` region announces `"Correct"`/`"Wrong"` followed by the Source_Sentence with the Answer_Key wrapped in `<strong>` (located with `findTermOffsets`), and for a wrong answer also states the Answer_Key text (Req 6.3, 6.4, 10.4). "Next" moves focus to the next prompt heading (`ref` + `.focus()`), "See score" on the last question goes to `end` (Req 6.6).
- **End**: heading `"{score}/{total} — {message}"` with `tabIndex={-1}` and auto-focus on mount (Req 7.1, 7.7), best-score/attempt line from `summarizeResults(await listQuizResults(discId))`, a Retry button, and a Close button; a `saveQuizResult` failure replaces nothing but adds `"Your score could not be saved. Free some storage space and take the quiz again."` below the score (Req 8.8).

**Mood wiring**: `QuizScreen` renders the same `GhostMascot` the Séance uses, driven by a local `mood` state: `'answering'` while `phase === 'loading'` and in ghost mode, `'idle'` otherwise, `'silent'` briefly after a wrong answer (reusing `SILENT_SECONDS`/`SWIRL_SECONDS` from `scene-motion.ts` so timings stay consistent app-wide); all mood transitions are skipped visually (mascot shows only the static/idle frame) under `prefers-reduced-motion: reduce`, exactly as `GhostMascot`'s existing scene already guarantees via `use-lazy-scene`/`SceneBoundary`.

**Mobile/1366×768 layout** (`quiz.module.css`, tokens only): the screen is one `display: flex; flex-direction: column` region with a single `overflow-y: auto` content area (choices + source sentence + controls) and a non-scrolling header (progress, then the "From:" line, then "Fill in the blank:", then the stem, plus the citation chip), mirroring Séance's `.dock`/`.turns` split; under 768px width the whole screen becomes a full-bleed sheet (`position: fixed; inset: 0` within the window body) with `min-height: 44px` choice buttons, matching `ui-haunting.md`'s mobile rule.

## Data Models

```ts
// src/core/quiz/types.ts
interface Question {
  prompt: string;
  choices: string[]; // length 4, normalised: lower case except acronyms
  correctIndex: number; // 0..3; choices[correctIndex] is the Answer_Key
  sourceSentence: string;
  citation: { fileName: string; pageNumber: number };
  section?: string; // heading of the Source_Sentence's Section, shown as "From: …"
}

// src/core/quiz/store.ts
interface QuizResult {
  id: string;
  discId: string;
  score: number;
  total: number;
  mode: 'whisper' | 'ghost';
  completedAt: number;
}

// src/core/quiz/catalog.ts
interface CatalogEntry {
  id: number;
  sentence: string;
  citation: { fileName: string; pageNumber: number };
  sectionId: number;
  heading?: string;
  kind: 'prose' | 'table';
  blankable: { start: number; end: number }[];
  content: Set<string>;
}

interface SentenceCatalog {
  entries: CatalogEntry[];
  sections: { id: number; heading?: string; terms: Set<string> }[];
  termFrequency: Map<string, number>;
  emphasised: Set<string>; // heading, bold or table-first-column tokens
  acronyms: Set<string>; // lower-case forms of ALL-CAPS 2–5 letter words
}
```

IndexedDB layout (database `ghost-tutor`, `DB_VERSION = 3`):

| Store         | Key  | Value        | Indexes  |
|---------------|------|--------------|----------|
| `discs`       | `id` | `Disc`       | —        |
| `chunks`      | `id` | `Chunk`      | `discId` |
| `indexes`     | `discId` | `BM25Index` | —     |
| `chatHistory` | `id` | `ChatTurn`   | `discId` |
| `quizResults` | `id` | `QuizResult` | `discId` |

`Question`, `CatalogEntry` and `SentenceCatalog` are transient (built per session, never persisted; the `Set`/`Map` fields are why the catalog is never stored); only `QuizResult` is stored.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**Property reflection notes** (redundancy removed before writing the list below):

- The old "answer-in-source (whisper)" property tested the Answer_Key against its whole Chunk. That is replaced by Property 1, which is stronger: the Answer_Key occurs **exactly once in the source sentence** and never in the stem. The citation-is-a-page-of-the-sentence check is folded into Property 1 instead of being its own property.
- Selection and blanking used to be tested only indirectly. Property 2 tests that they agree (they both come from `findTermOffsets`), and Property 3 (blank round-trip) is kept separately because it checks the text reconstruction, not the agreement. 3.4/3.5/3.8 remain covered by 1–3.
- The old distractor property is split by reason: Property 4 (distractors absent from the source sentence and from its related sentences, for both generators, through the one shared helper `appearsInRelatedSentence`) is the grounding guarantee and is tested on its own; Property 5 covers the whisper-only pool and filter rules (Key_Term pool, length window, `termsMatch`). Property 6 (skip rule) uses Property 5's definition of "usable", so it states only the consequence.
- "Unique choices" now includes the `termsMatch` rule and applies to both generators (Property 7). Casing (Property 8) is separate because it constrains the display form, not distinctness.
- The old ghost property "accepted ⇒ answer in chunk" is replaced by Property 9 (sentence-level grounding plus the prompt rules). Property 10 (wrong `correctIndex` rejected, right index accepted) is the paired property that proves `acceptQuestion` checks the *key*, not just the presence of any choice, and is not subsumed by Property 9.
- Property 15 (same seed ⇒ same output) and Property 16 (different seeds ⇒ different output on the fixture) are separate: one is universal, the other is deliberately limited to a stated fixture and seed set, because "different seeds always differ" is false for tiny Discs.
- 2.1/2.2 are implementation-structure criteria, not independently observable outputs; they are validated by the cross-disc isolation properties (11, 12) instead of a redundant "reads only its own chunks" property. 7.2's "total function" framing is the same function as the score-message-bands property (20); stated once. 8.6/9.3 are subsumed by the delete-isolation property (23) and the write-read round trip (22). 4.9's "ghost choices/source occur in Disc 1" clause is covered by extending Property 12 to ghost-accepted questions rather than a separate ghost-only isolation property, since `acceptQuestion`'s own grounding check already guarantees it structurally; Property 12 confirms it end to end.

### Property 1: Answer appears once in the source sentence and never in the stem

For all Discs (built from generated Chunks, including Markdown tables and headings) and all seeds, every Question produced by `generateWhisperQuiz` has `findTermOffsets(sourceSentence, answerKey(q))` of length exactly 1; the stem `prompt` contains no occurrence of the Answer_Key (`findTermOffsets(prompt, answerKey)` is empty and no stem word satisfies `termsMatch` with it); and every word of `sourceSentence` occurs among the words of the Chunks of the page named by the Question's citation.

**Validates: Requirements 3.3, 3.4, 3.10**

### Property 2: Selection and blanking agree

For all catalog entries and all terms of 1 word, `blankTerm(entry, term)` returns a result if and only if `findTermOffsets(entry.sentence, term)` has exactly one span that lies inside one of `entry.blankable`, and no word of the blanked prompt satisfies `termsMatch` with the term; when it returns a result, the prompt contains exactly one `"_____"` and its removed span equals that single span.

**Validates: Requirements 3.3, 3.4**

### Property 3: Blank round-trip

For all Questions produced by `generateWhisperQuiz`, replacing the `"_____"` marker in the prompt with the Answer_Key reproduces `sourceSentence` when both are compared in lower case (the Answer_Key is lower-cased, so the comparison is case-insensitive). Requirement 3.12 is therefore kept with a case-insensitive comparison.

**Validates: Requirements 3.12**

### Property 4: Distractors are absent from the source and its related sentences

For all Questions produced by `generateWhisperQuiz`, and for all Questions returned by `acceptQuestion`, none of the 3 Choices other than the Answer_Key satisfies `appearsIn(sourceSentence, choice)`, and none satisfies `appearsInRelatedSentence(catalog, entry, choice)` for the entry that supplied the Question, that is, none appears in any other catalog sentence sharing 2 or more content words with the source sentence.

**Validates: Requirements 3.6, 4.4**

### Property 5: Distractor eligibility

For all Discs and seeds, every distractor of a whisper Question is a ranked Key_Term of the same Disc (so it is a Concept_Term and passes `isKeyTermCandidate`), its length is within `DISTRACTOR_LENGTH_WINDOW` (0.5, that is 50%) of the Answer_Key's length, it does not satisfy `termsMatch` with the Answer_Key or with another distractor, and it does not appear in any other catalog sentence that shares 2 or more content words with the source sentence.

**Validates: Requirements 3.6**

### Property 6: Skip rule for too few distractors

For all Discs, no Key_Term for which fewer than 3 distractors pass Property 5's rules, for every eligible sentence, appears as the Answer_Key of any Question in the generator's output; there is no fallback to other vocabulary terms.

**Validates: Requirements 5.4**

### Property 7: Unique choices

For all Questions produced by `generateWhisperQuiz` or `acceptQuestion`, the 4 Choices are non-empty and pairwise distinct after trim and lower-case, and no two satisfy `choicesMatch` (so a word and its plural or stem variant never appear together).

**Validates: Requirements 3.11, 4.4**

### Property 8: Choices share one casing convention

For all Questions produced by `generateWhisperQuiz` or `acceptQuestion`, every Choice equals its own lower-cased form, or is an acronym of 2 to 5 ALL-CAPS letters; so capitalization never distinguishes the Answer_Key from the distractors. This is a design-level rule (the requirements only say the Choices are distinct); it cites the nearest requirement, 3.7.

**Validates: Requirements 3.7**

### Property 9: Accepted ghost questions are grounded in their sentence

For all catalogs and all raw ghost questions, if `acceptQuestion(raw, catalog)` returns a Question then: the Answer_Key (1 to 3 words) occurs in the sentence named by `sentenceId` via `findTermOffsets` (adjacent and in order for multi-word keys); the prompt shares at least 2 content words with that sentence; the prompt does not contain the Answer_Key; and `sourceSentence`, `citation` and `section` equal those of that catalog entry.

**Validates: Requirements 4.4**

### Property 10: A wrong correctIndex is rejected

For all catalog entries and all valid raw questions built from them (an Answer_Key taken from the sentence at index `i`, 3 distractors absent from the sentence, a prompt that satisfies the prompt rules), `acceptQuestion` accepts the raw question with `correctIndex = i` and rejects it with every `correctIndex = j` where `j ≠ i`, because `choices[j]` is then a choice that is not in the cited sentence.

**Validates: Requirements 4.4**

### Property 11: Whisper cross-disc word isolation

For all Discs, every word in a `generateWhisperQuiz` Question's prompt, choices, source sentence and section line that is not part of the fixed `"_____"` template token occurs somewhere in that Disc's own Chunk text (case-insensitive).

**Validates: Requirements 2.7**

### Property 12: Cross-disc isolation for disjoint-vocabulary Discs

For all pairs of Discs built with disjoint vocabularies, a `GeneratorResult` generated for the first Disc (whisper or ghost, including ghost questions accepted via `acceptQuestion`) contains no Key_Term, Distractor, Choice, Source_Sentence, section heading or Citation that occurs only in the second Disc's Chunks.

**Validates: Requirements 2.8**

### Property 13: Distinct source sentences per session

For all Discs with enough material, every Question in one `GeneratorResult` (whisper, ghost, or the merged fallback result) has a distinct `sourceSentence`.

**Validates: Requirements 2.4, 4.5**

### Property 14: Exact-size sessions when material allows

For all rich Discs (generated with at least 8 Sections, each holding an eligible 6 to 35 word sentence with its own once-occurring 8 to 12 letter term and a shared pool of at least 6 other such terms), `generateQuiz` returns exactly `QUIZ_SIZE` Questions in whisper mode.

**Validates: Requirements 2.3**

### Property 15: Seeded determinism

For all Discs and seeds, two calls to `generateWhisperQuiz(catalog, createRng(seed))` with the same catalog and seed produce identical Question arrays (deep equality, including order and Choice positions).

**Validates: Requirements 3.9**

### Property 16: Retry gives different questions on the demo disc

For all pairs of distinct seeds drawn from the fixed set `{1, 2, 3, 4, 5}`, `generateWhisperQuiz` on the `public/demo/biology.md` fixture (built through the real chunking pipeline) returns question lists that differ in at least one prompt, compared position by position. The property is limited to this fixture and seed set because "different seeds always differ" cannot hold for arbitrary tiny Discs; it exercises the seed-driven shuffling of Key_Terms and sentences. This is a design-level rule that cites the nearest requirement, 7.5.

**Validates: Requirements 7.5**

### Property 17: Bounds (0..5 questions, 4 choices)

For all Discs, including those with no Chunks or very little text, `generateQuiz` resolves to between 0 and `QUIZ_SIZE` Questions, and no returned Question has fewer than 4 choices.

**Validates: Requirements 5.6**

### Property 18: Validation never throws

For all strings, `extractAndValidate(text)` returns a result value (never throws), and when the input is a valid JSON array of well-formed question objects it returns `{ ok: true, value }` with `value` passing `QuizResponseSchema`.

**Validates: Requirements 4.9**

### Property 19: Quiz schema round trip

For all values satisfying `RawQuestionSchema`, serializing to JSON, parsing, and re-validating with `RawQuestionSchema` produces a value deeply equal to the original.

**Validates: Requirements 4.10**

### Property 20: Score message is a total function with correct bands

For all integers `s`, `n` with `0 <= s <= n` and `n >= 1`, `scoreMessage(s, n)` returns exactly one of the four defined messages, matching the documented ratio bands.

**Validates: Requirements 7.2, 7.3**

### Property 21: Score bounds

For all simulated answer sequences of length `n >= 1` over a Quiz_Session, the resulting score `s` equals the count of questions answered with the correct choice, and `0 <= s <= n`.

**Validates: Requirements 7.4**

### Property 22: Quiz result write-read round trip

For all sequences of `QuizResult`s (minus `id`, assigned by the store) saved for a `discId` via `saveQuizResult`, `listQuizResults(discId)` returns records deeply equal to the saved ones (ignoring order).

**Validates: Requirements 8.10**

### Property 23: Delete isolation

For all sets of `QuizResult`s spread across multiple Discs, after `deleteDisc` runs on one Disc, `quizResults` contains no record with that Disc's id and contains every record that belonged to the other Discs, unchanged.

**Validates: Requirements 9.1, 9.3, 9.4**

### Property 24: Reader ignores invalid records

For all arrays of raw stored values (a mix of valid `QuizResult`-shaped objects and arbitrary malformed objects), `listQuizResults`'s validation step keeps only the values that satisfy `QuizResultSchema` and drops the rest, never throwing.

**Validates: Requirements 8.11**

### Property 25: DB upgrade preserves existing data

For all databases opened at version 1 or 2 containing arbitrary `discs`/`chunks`/`indexes`/`chatHistory` records, upgrading to version 3 leaves every one of those records unchanged and adds an empty, usable `quizResults` store with a `discId` index.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

Fast-check arbitraries used across these properties: small generated Discs (Markdown text with headings, paragraphs, bold terms and pipe tables, with controlled vocabulary, chunked with the real `chunkPage` and then passed to `buildSentenceCatalog` and, for the gate, `build()`); rich Discs for Property 14; pairs of such Discs constructed from two disjoint word pools (Property 12); catalog entries plus term/distractor choices built from a generated sentence (Properties 2, 9, 10); integer pairs `(s, n)` with `0 <= s <= n`, `n >= 1` (Properties 20–21); arbitrary strings including JSON-like and non-JSON strings (Property 18); `RawQuestionSchema`-shaped records built field-by-field (Property 19); and arrays of `QuizResult`-shaped and deliberately-malformed records (Properties 22–24). Property 16 uses `fc.constantFrom` over the pairs of the fixed seed set. Every property test runs a minimum of 100 cases (`fc.assert(fc.property(...), { numRuns: 100 })` or higher), per `tech.md`.

## Error Handling

- **No Chunks or no BM25_Index for the Current_Disc** (`generateQuiz` sees `chunks.length === 0 || index === undefined`): `QuizScreen` shows the "This disc has no notes to quiz yet…" message with a Close control; no generator call is made (Req 5.1).
- **Fewer than `QUIZ_SIZE` but ≥ 1 Questions built**: not an error — the session runs with that count and the screen states the number (Req 5.2). The stricter sentence, Key_Term and distractor rules make this more likely on very small Discs; the whisper generator never relaxes a rule to reach 5.
- **0 valid Questions built**: the "spirits cannot find enough" message, Close control, no `QuizResult` saved (Req 5.3).
- **Ghost output invalid JSON, schema failure, or fewer than `QUIZ_SIZE` accepted** (`acceptQuestion` returns `undefined` for a question that fails any of its six rules): silently filled from the Whisper_Generator; the session's `mode` still reports `'ghost'` only if at least one ghost Question survived, otherwise `'whisper'`; no error shown to the student (Req 4.5).
- **Ghost `LlmBackend` throws, or exceeds `GHOST_TIMEOUT_SECONDS`**: `generateGhostQuiz` resolves to `[]` rather than rejecting; the whole session falls back to whisper with no blocking error (Req 4.6), mirroring how Séance already treats `isDeviceLostError`/GPU failures as a fallback, not a thrown error.
- **Student activates Stop during ghost generation**: aborts via the shared `AbortController`; `generateGhostQuiz` resolves to `[]` and the session proceeds in whisper mode (Req 4.7).
- **Chunk/index read failure when opening the quiz** (store rejects): the "couldn't load your notes" message with a close/reopen instruction (Req 5.5).
- **`saveQuizResult` failure**: caught in `QuizScreen`; the End_Screen still shows the score and best-score line, with an added "Your score could not be saved…" message (Req 8.8).
- **Deletion transaction failure in `deleteDisc`** (any store's delete rejects, including `quizResults`): the whole transaction aborts (existing `tx.abort()`/rethrow pattern), leaving the Disc and all its related data, including quiz results, exactly as before (Req 9.2).
- **Closing the Quiz_Screen before the End_Screen** (Escape, Close, or the window's own close button): returns to the Séance conversation; no `saveQuizResult` call happens (Req 1.6).

## Testing Strategy

**Dual approach**: unit tests cover specific examples, edge cases and error conditions; property tests (fast-check, `tests/*.prop.test.ts`, ≥ 100 runs each, one test per design property above, each tagged `// Feature: pop-quiz, Property N: <title>`) cover the universal invariants. Both are needed — unit tests catch concrete wiring bugs (e.g. the exact empty-disc message), property tests catch the grounding/isolation/bounds guarantees that must hold for every disc a student might create.

**Named fixture: the biology fixture.** `public/demo/biology.md` is loaded with `readFileSync` in the tests, run through the real `chunkPage` (and `build()` for the index gate) to get `Chunk[]`, and used by name wherever a test says "biology fixture". It is the concrete Disc for the whisper generator, the catalog, the ranking and the timing test. Its known content (seven Sections, a five-row Organelles table with bold row labels, the acronyms DNA and ATP, the repeated words *cell* and *energy*, a heading that repeats *photosynthesis*) is what the example assertions below rely on.

**Unit tests** (vitest, one file per module, e.g. `tests/quiz-terms.test.ts`, `tests/quiz-whisper.test.ts`, `tests/quiz-catalog.test.ts`, `tests/quiz-ghost.test.ts`, `tests/quiz-schema.test.ts`, `tests/quiz-store.test.ts`, `tests/quiz-score.test.ts`):

- `findTermOffsets`: whole words only ("cell" ≠ "cells"), case-insensitive, hyphen and space gaps accepted, comma gap rejected, multi-word term adjacent and in order, term of 4 words or an empty term returns `[]`, two occurrences return two spans.
- `isKeyTermCandidate`/`displayChoice`: "dna"/"atp" kept when they are in `acronyms`, "it", "the" and 3-letter non-acronyms rejected, "basic", "living", "typical", "thirty" and "microscope" rejected by `QUIZ_STOPWORDS`; `displayChoice("Nucleus")` is "nucleus", `displayChoice("dna", {dna})` is "DNA".
- `buildSentenceCatalog` on the biology fixture: the seven Section headings in order; the table entries `Mitochondria — Function: Release usable energy from food.` and `Ribosomes — Found in: All cells.` exist with `blankable` covering only the label and cell text; `emphasised` contains `nucleus`, `chloroplasts`, `photosynthesis`; `acronyms` is {dna, atp}; stable ids across repeated calls; and the **chunk-boundary independence** check: the catalog built from the real overlapping Chunks has the same sentences, headings and sections as the catalog built from one Chunk holding the whole page. Agreement with `whisperAnswer`'s own sentence splitting on a shared fixture for prose sentences of the Mitochondria section.
- `rankKeyTerms` on the biology fixture: `dna` and `atp` are present in the ranking; none of the top 10 is in `QUIZ_STOPWORDS` or in a list of trivial words defined in the test file itself (for example *cell*, *cells*, *basic*, *living*, *typical*, *thirty*). Any demo-specific exclusion lives only in this test setup, never in the production `QUIZ_STOPWORDS`; a hand-built catalog with known section counts produces terms in the expected tf-idf order and the ×3 emphasis weight reorders a boosted term above an unboosted one of equal tf-idf.
- `blankTerm`: a sentence with the term twice returns `undefined`; a table row whose term sits in the column header or in the `—` glue returns `undefined`; a term in the label cell or in the value cell is blanked; a stem variant left in the sentence returns `undefined`.
- `generateWhisperQuiz` on the biology fixture: produces 5 Questions for each seed of the fixed seed set; every sentence has 6 to 35 words and does not start with a back-reference; no Question's `section` heading contains its Answer_Key; no Choice is capitalised except an acronym; a sentence such as "…called ATP, which the cell spends on …" is never used when the blank would fall inside the ", which …" clause; no stem has fewer than 4 content words; a term occurring twice in its sentence (for example *cells* in "Cells come from other cells…") never becomes an Answer_Key from that sentence; table-row Questions read `<row label> — <column header>: …` with the blank inside a cell; and a stripped-down Disc whose Key_Terms cannot supply 3 distractors yields fewer questions rather than using other vocabulary.
- Retry: biology fixture, seeds 1 and 2 give different question lists; the same seed twice gives identical lists (concrete cases of Properties 15–16).
- `buildQuizPrompt`: given a small catalog, the user message contains every listed sentence's numeric id, text and Section heading, omits ineligible (short, long, back-reference opener, or containing a dependent relative clause with no antecedent in the sentence) sentences and anything not in the catalog, and the system message asks for 1 to 3 word answers copied from the numbered sentence, distractors that are not in the sentence, and JSON-by-id output.
- `extractAndValidate`: fenced-code-block JSON, JSON with leading prose, and outright garbage, each handled as documented (complements Property 18's exhaustive fuzzing with concrete realistic examples).
- `acceptQuestion`: one accept case (sentenceId exists, Answer_Key in the sentence, prompt shares 2 content words), a case for each rejection rule (unknown id, Answer_Key only elsewhere in the same Chunk, a distractor present in the sentence, `mitochondria`/`mitochondrion` together, duplicate choices after trim and case, a 4-word choice, prompt containing the Answer_Key, prompt sharing only 1 content word), a multi-word Answer_Key with words adjacent versus separated, the wrong-`correctIndex` case from Property 10 on a biology fixture sentence, a distractor that appears in a related sentence (rule 7, rejected) versus one that appears only in an unrelated sentence (accepted), and an Answer_Key inside a ", which …" clause or a stem with fewer than 4 content words (rule 1, rejected).
- `generateGhostQuiz`: a stub `LlmBackend` returning valid JSON is accepted; a stub that throws, one that never resolves before the timeout (fake timers), and an aborted `signal` all resolve to `[]`.
- `generateQuiz`: ghost mode with a stub backend returning 2 valid + a shortfall falls back to 3 whisper questions with no duplicate source sentences (concrete case of Properties 13/14).
- `scoreMessage`: the four documented boundary examples (`(5,5)`, `(4,5)`, `(3,5)` at 0.6, `(2,5)` at 0.4) — the property test covers the rest of the space.
- `store.ts`: `saveQuizResult`/`listQuizResults` against `fake-indexeddb` for a simple save-then-list case; `summarizeResults` on a small fixed list (best score, attempt count).
- `db` upgrade: open a version-2 database pre-populated with `discs`/`chunks`/`indexes`/`chatHistory` rows (via `fake-indexeddb`, mirroring the existing `delete-disc.test.ts` setup pattern), reopen at version 3, assert `quizResults` exists with a `discId` index and the pre-existing rows are byte-for-byte unchanged (concrete case of Property 25; a fresh-install open is a second case asserting all 5 stores exist).
- `deleteDisc`: extend the existing `delete-disc.test.ts` fixture with `quizResults` rows for the deleted and another disc; assert the deleted disc's rows are gone and the other disc's rows remain, and (separately) that a forced failure in one store's delete leaves everything in place.
- UI (`tests/quiz-ui.test.tsx`, jsdom + Testing Library, following `seance-ui.test.tsx`'s existing patterns): Pop_Quiz_Button disabled with `aria-describedby` while `generating`; number-key selection; one answer accepted per question; "From: {section}" shown when a section exists and absent when it does not; "Next" moves focus to the next prompt; End_Screen auto-focuses the score heading; `prefers-reduced-motion` mocked true suppresses mood-change animation classes (mirrors Séance's own reduced-motion test); radiogroup labelling and `aria-live` announcement text.
- **Heading and cross-question rules on the biology fixture** (`tests/quiz-whisper-fixture.test.ts`), seeds 1 to 10: at least 5 Questions per seed, no Choice that satisfies `termsMatch` with a word of its Question's `section` heading, no "cell"/"cells" Choice when the heading or stem says the answer is found in cells, and no stem that contains another Question's Answer_Key; plus unit cases for `clashesWithEarlier`.
- **Biology fixture reaches a full session** (`tests/quiz-whisper-fixture.test.ts`, example test, not a property): `public/demo/biology.md` is read from disk, run through the real `chunkPage` pipeline and `buildSentenceCatalog`, and `generateWhisperQuiz` must return at least 5 Questions for each seed 1, 2, 3, 4 and 5, and no Choice for those seeds may be one of absorbs, contain, tiny, green, usable, amino, controls or release (Concept_Terms only). `tests/quiz-whisper.test.ts` also checks the Concept_Term rules directly: emphasised and 2-Section prose terms are kept, one-Section words are dropped, a repeated "amino acids" drops "amino" but keeps "acids", a verb found in a table cell and one other Section's prose ("controls") is dropped, and every ranked term and Choice is in `catalog.concepts`. If this test fails, `DISTRACTOR_LENGTH_WINDOW` is relaxed from 0.5 to 0.6 FIRST, and only if it still fails is another rule reviewed. **Validates: Requirements 2.3, 3.2, 3.6**
- Timing test (`tests/quiz-whisper-timing.test.ts`): runs the biology fixture through the real pipeline, calls `buildSentenceCatalog` and `generateWhisperQuiz` on the main thread, and asserts wall-clock time is under 200 ms (Req 2.5) — run a few times and assert the median/max to avoid one-off CI flakiness.

**IndexedDB upgrade test**: `fake-indexeddb` (already a dev dependency), a dedicated `tests/quiz-db-upgrade.test.ts` opens a database at `DB_VERSION = 2` (reusing the existing v2 schema's object stores), writes representative rows, closes it, then opens it through the real `getDb` (now targeting `DB_VERSION = 3`) and asserts the new store exists and old rows are intact — the concrete counterpart to Property 25.

**End-to-end**: the required acceptance check (Req 12.5) is the Playwright flow — open the demo disc, start Pop Quiz in whisper mode, answer 5 questions via the keyboard, reach the End_Screen — run through the Playwright MCP against the dev server (or `https://ghost-tutor.vercel.app/`). The same flow is additionally captured as a stored Playwright test in `e2e/pop-quiz.spec.ts` alongside the existing `e2e/shell.spec.ts`, since it is feasible here (Req 12.6).

## Risks and Decisions

- **Why one `findTermOffsets`**: selecting a sentence with one matcher and blanking with another allowed a term to be "found" in a sentence and then left in the stem, or blanked in the wrong place. All containment checks and the blanking now call `findTermOffsets` (via `blankTerm`), and Property 2 tests that they agree.
- **Per-Section tf-idf instead of chunk IDF**: chunks are cut at 800 characters regardless of meaning, so chunk-level document frequency is mostly noise on a small Disc and made trivial words rank high while short terms such as DNA and ATP were dropped by the length rule. Sections follow the author's own headings, so a term that belongs to one topic ranks above a word spread over every Section. Headings, bold and table first columns are what the author marked as important, hence the ×3 weight. The catalog reads this structure from the stitched Chunk text with line-level regexes; no parser library or new dependency is added, and only `src/core/quiz` plus the two exported helpers in `src/core/retrieve` change.
- **Stitching Chunks**: a Chunk can start mid-sentence and the last 100 characters of one Chunk repeat at the start of the next. Reading sentences per Chunk would produce half-sentences and duplicates, and a heading may sit in an earlier Chunk than the sentences under it. Rebuilding the page text from `startOffset` removes both problems.
- **Acronyms as answers**: with the `DISTRACTOR_LENGTH_WINDOW` (0.5), an acronym such as DNA only gets distractors from other 2 to 4 letter Key_Terms (ATP here), so on the biology fixture DNA and ATP mostly serve as ranked terms and as distractors for each other, and questions about them are skipped unless the Disc has at least three short Key_Terms. This follows the skip rule rather than relaxing the length window.
- **Can the biology fixture still reach 5 questions?** The extra rules (heading-leak check, length window, related-sentence rule, no vocabulary fallback) remove many candidates on a 1.7 KB Disc. The fixture test asserts at least 5 questions for each seed 1 to 5 (see "Biology fixture reaches a full session" in the Testing Strategy). If it fails, the first change is `DISTRACTOR_LENGTH_WINDOW` from 0.5 to 0.6, a one-constant change, before any other rule (`KEY_TERM_POOL`, the shared-content-word count, the stem and dependent-clause rules) is relaxed, and without editing the fixture or adding fixture-specific words to `QUIZ_STOPWORDS`.
- **Markdown tables and short fragments**: table rows are converted by the catalog into `<row label> — <column header>: <cell text>` sentences, one per value cell, and only a term inside the label or value cell is blanked. Fragments under the 3-word floor of `splitSentences`, and sentences outside 6 to 35 words, never become stems.
- **Discs with little text**: handled structurally by the bounds property (17) and the skip rule (6) rather than a special-cased "small disc" code path — `generateWhisperQuiz` simply returns fewer Questions when fewer Key_Term/sentence/distractor combinations exist, and the UI's Req 5.1–5.3 messages are the only disc-size-aware branching.
- **1B-model JSON unreliability**: mitigated by (a) referring to sentences by numeric id instead of asking the model to reproduce text, which both shrinks output and removes a whole class of "almost-right quote" failures; (b) `extractAndValidate` never throwing, so a garbled response degrades to "0 ghost questions" rather than crashing the quiz; (c) `acceptQuestion`'s sentence-level grounding checks, which reject a syntactically valid question whose Answer_Key is not in the cited sentence, whose `correctIndex` points at the wrong choice, or whose distractor is also in the sentence; (d) always filling the shortfall from the Whisper_Generator, so the student never sees fewer than the material-bounded maximum just because the model misbehaved.
- **Prompt size**: `MAX_CATALOG_SENTENCES = 40` caps the sentences sent to the model; for larger discs, eligible sentences are evenly sampled across the catalog (rather than just the first 40) so the ghost quiz isn't biased toward the start of the notes. The exact sampling stride is an implementation detail, not asserted by a correctness property, since Req 4.1 only requires "no text of another disc" and a working id reference, both independent of which 40 sentences are chosen.
- **Why one more IndexedDB store instead of embedding results in `discs`**: keeping `quizResults` separate (like `chatHistory`) means `deleteDisc` and the upgrade path follow an already-reviewed pattern exactly, and reading "my last 3 attempts" never requires loading a `Disc` through to validate.

## Natural grouping for implementation (for the later task list)

The requirements cap the task list at 10 required tasks. The module split stays small: the existing `catalog.ts`, `whisper.ts`, `ghost.ts`, `prompt.ts`, `schema.ts`, `generator.ts`, `store.ts`, plus one new small file `terms.ts`. This design decomposes into these cohesive deliverables, each independently testable, which is the grouping the task-writing phase should use (still 10 or fewer required tasks):

1. Shared sentence model: export `splitSentences`/`stripMarkdown` from `src/core/retrieve`, add `src/core/quiz/terms.ts` (`findTermOffsets`, filters, `QUIZ_STOPWORDS`), `catalog.ts` (stitching, Sections, table rows, emphasised terms, acronyms) and `types.ts`.
2. Whisper_Generator (`whisper.ts`, including `createRng`, `rankKeyTerms`, `blankTerm`) + its unit/property tests, with the biology fixture.
3. Ghost prompt + schema (`prompt.ts`, `schema.ts`) + their unit/property tests.
4. Ghost_Generator + orchestrator (`ghost.ts` including `acceptQuestion`, `generator.ts` including `scoreMessage`) + their unit/property tests.
5. DB upgrade to v3 + `deleteDisc` change + `store.ts` + their tests.
6. Quiz_Screen shell: lazy mount, Pop_Quiz_Button in Séance, loading/empty/error states, state machine hook.
7. Quiz_Screen question/feedback UI: "From:" line, "Fill in the blank:" instruction, radio group, citation chip, keyboard, live region, focus management.
8. End_Screen: scoring display, best-score/attempt lookup, Retry, save-failure handling, focus.
9. Styling/accessibility pass: tokens, reduced motion, mobile sheet, 1366×768 fit, GhostMascot mood wiring.
10. Playwright flow (`e2e/pop-quiz.spec.ts`) + demo-disc timing test + DB upgrade integration test.
