import type { Chunk } from "../ingest";
import { splitSentences, stripMarkdown, termsMatch, tokenize } from "../retrieve";
import type { Citation } from "../retrieve";
import { appearsIn, contentWords, isKeyTermCandidate, MIN_SHARED_CONTENT_WORDS } from "./terms";
import type { TermSpan } from "./terms";

export interface CatalogEntry {
  /** Sentence_Id, 0-based, stable within one catalog build. Equals the index in `entries`. */
  id: number;
  /** Source_Sentence: clean, at least 3 words. */
  sentence: string;
  citation: Citation;
  /** Index into SentenceCatalog.sections. */
  sectionId: number;
  /** Heading text of that Section (markdown removed); undefined when it has none. */
  heading?: string;
  kind: "prose" | "table";
  /**
   * Character ranges of `sentence` in which a term may be blanked. Prose: the whole sentence.
   * Table row sentence: the row-label cell and the value cell only.
   */
  blankable: TermSpan[];
  /** Distinct Content words, precomputed for the "shares 2 content words" rules. */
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
  /** Total occurrences of each token across all entries, in first-appearance order. */
  termFrequency: Map<string, number>;
  /** Tokens that appear in a heading, in bold, or in the first column of a table row. */
  emphasised: Set<string>;
  /** Lower-case forms of ALL-CAPS words of 2 to 5 letters. */
  acronyms: Set<string>;
  /**
   * Concept_Terms: tokens that are emphasised, acronyms, or in 2 or more Sections, minus tokens
   * that are always followed by the same next word (fragments of a compound such as "amino").
   */
  concepts: Set<string>;
}

interface DraftEntry {
  sentence: string;
  citation: Citation;
  kind: "prose" | "table";
  blankable: TermSpan[];
}

interface DraftSection {
  heading?: string;
  entries: DraftEntry[];
}

const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;
const RULE = /^\s*(?:[-*_]\s*){3,}$/;
const TABLE_SEPARATOR = /^[\s|:-]*-[\s|:-]*$/;
const BOLD = /\*\*(.+?)\*\*|__(.+?)__/g;
const ACRONYM = /(?<![\p{L}\p{N}])\p{Lu}{2,5}(?![\p{L}\p{N}])/gu;
/** Same floor as splitSentences. */
const MIN_ENTRY_WORDS = 3;

/** Rebuilds one page's text from its overlapping Chunks (sorted by startOffset). */
function stitchPage(chunks: readonly Chunk[]): string {
  const sorted = [...chunks].sort((a, b) => a.startOffset - b.startOffset);
  let text = "";
  let prevEnd = -1;
  for (const c of sorted) {
    const end = c.startOffset + c.text.length;
    if (prevEnd < 0) {
      text = c.text;
    } else if (end <= prevEnd) {
      continue;
    } else if (c.startOffset >= prevEnd) {
      text += (c.startOffset > prevEnd ? " " : "") + c.text;
    } else {
      text += c.text.slice(prevEnd - c.startOffset);
    }
    prevEnd = end;
  }
  return text;
}

function groupByPage(chunks: readonly Chunk[]): { fileName: string; pageNumber: number; chunks: Chunk[] }[] {
  const groups = new Map<string, { fileName: string; pageNumber: number; chunks: Chunk[] }>();
  for (const c of chunks) {
    const key = JSON.stringify([c.fileName, c.pageNumber]);
    let g = groups.get(key);
    if (g === undefined) {
      g = { fileName: c.fileName, pageNumber: c.pageNumber, chunks: [] };
      groups.set(key, g);
    }
    g.chunks.push(c);
  }
  return [...groups.values()];
}

function splitCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|")) t = t.slice(0, -1);
  return t.split("|").map((cell) => cell.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim());
}

function isPipeLine(line: string): boolean {
  return line.includes("|");
}

function hasEnoughWords(sentence: string): boolean {
  return tokenize(sentence).length >= MIN_ENTRY_WORDS;
}

function tableEntry(
  label: string,
  header: string,
  cell: string,
  citation: Citation,
): DraftEntry | undefined {
  const glue = header === "" ? " — " : ` — ${header}: `;
  const cellStart = label.length + glue.length;
  const body = `${label}${glue}${cell}`;
  const sentence = /[.!?]$/.test(body) ? body : `${body}.`;
  if (!hasEnoughWords(sentence)) return undefined;
  return {
    sentence,
    citation,
    kind: "table",
    blankable: [
      { start: 0, end: label.length },
      { start: cellStart, end: cellStart + cell.length },
    ],
  };
}

/**
 * Builds the SentenceCatalog for a Disc's Chunks: stitches overlapping Chunks per page, reads
 * Markdown structure line by line (headings, pipe tables, bold, acronyms), splits prose with
 * `splitSentences`, drops duplicate sentences and numbers the entries in reading order.
 */
export function buildSentenceCatalog(chunks: Chunk[]): SentenceCatalog {
  const emphasised = new Set<string>();
  const acronyms = new Set<string>();
  const drafts: DraftSection[] = [];
  const addTokens = (text: string, into: Set<string>): void => {
    for (const t of tokenize(text)) into.add(t);
  };

  for (const page of groupByPage(chunks)) {
    const citation: Citation = { fileName: page.fileName, pageNumber: page.pageNumber };
    const lines = stitchPage(page.chunks).split(/\r?\n/);
    let current: DraftSection = { entries: [] };
    drafts.push(current);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";

      if (line.trim() === "") {
        // Without headings, blank lines separate Sections so tf-idf has more than one "document".
        if (current.heading === undefined && current.entries.length > 0) {
          current = { entries: [] };
          drafts.push(current);
        }
        continue;
      }
      if (RULE.test(line) && !isPipeLine(line)) continue;

      if (line !== line.toUpperCase()) {
        for (const m of line.matchAll(ACRONYM)) acronyms.add(m[0].toLowerCase());
      }

      const heading = HEADING.exec(line);
      if (heading !== null) {
        const text = stripMarkdown(line);
        if (text === "") continue;
        addTokens(text, emphasised);
        current = { heading: text, entries: [] };
        drafts.push(current);
        continue;
      }

      const next = lines[i + 1];
      if (isPipeLine(line) && next !== undefined && isPipeLine(next) && TABLE_SEPARATOR.test(next)) {
        const headers = splitCells(line);
        i += 1; // skip the separator line
        while (i + 1 < lines.length && isPipeLine(lines[i + 1] ?? "")) {
          i += 1;
          const rowLine = lines[i] ?? "";
          if (TABLE_SEPARATOR.test(rowLine)) continue;
          const cells = splitCells(rowLine);
          const label = cells[0] ?? "";
          if (label === "") continue;
          addTokens(label, emphasised);
          for (let j = 1; j < cells.length; j++) {
            const cell = cells[j] ?? "";
            if (cell === "") continue;
            const entry = tableEntry(label, headers[j] ?? "", cell, citation);
            if (entry !== undefined) current.entries.push(entry);
          }
        }
        continue;
      }

      for (const m of line.matchAll(BOLD)) addTokens(m[1] ?? m[2] ?? "", emphasised);
      for (const sentence of splitSentences(line)) {
        current.entries.push({
          sentence,
          citation,
          kind: "prose",
          blankable: [{ start: 0, end: sentence.length }],
        });
      }
    }
  }

  // Number entries in reading order, drop duplicate sentences and empty Sections.
  const entries: CatalogEntry[] = [];
  const sections: SectionInfo[] = [];
  const termFrequency = new Map<string, number>();
  const seen = new Set<string>();
  for (const draft of drafts) {
    const kept = draft.entries.filter((e) => {
      if (seen.has(e.sentence)) return false;
      seen.add(e.sentence);
      return true;
    });
    if (kept.length === 0) continue;
    const sectionId = sections.length;
    const terms = new Set<string>();
    if (draft.heading !== undefined) addTokens(draft.heading, terms);
    for (const e of kept) {
      const toks = tokenize(e.sentence);
      for (const t of toks) {
        terms.add(t);
        termFrequency.set(t, (termFrequency.get(t) ?? 0) + 1);
      }
      const entry: CatalogEntry = {
        id: entries.length,
        sentence: e.sentence,
        citation: e.citation,
        sectionId,
        kind: e.kind,
        blankable: e.blankable,
        content: contentWords(e.sentence, acronyms),
      };
      if (draft.heading !== undefined) entry.heading = draft.heading;
      entries.push(entry);
    }
    const info: SectionInfo = { id: sectionId, terms };
    if (draft.heading !== undefined) info.heading = draft.heading;
    sections.push(info);
  }

  const concepts = conceptTerms(entries, termFrequency, emphasised, acronyms);
  return { entries, sections, termFrequency, emphasised, acronyms, concepts };
}

/** Token runs of an entry; table entries are split by cell so the " — Header: " glue is ignored. */
function entrySegments(e: CatalogEntry): string[][] {
  if (e.kind === "prose") return [tokenize(e.sentence)];
  return e.blankable.map((r) => tokenize(e.sentence.slice(r.start, r.end)));
}

/** Fewest Sections whose prose must contain a token for it to count as a Concept_Term on that basis. */
export const CONCEPT_MIN_SECTIONS = 2;
/** Fewest occurrences before "always followed by the same word" marks a compound fragment. */
export const FRAGMENT_MIN_OCCURRENCES = 2;

/**
 * Concept_Terms: tokens that are emphasised (heading, bold, table first column), acronyms, or in
 * the prose sentences of CONCEPT_MIN_SECTIONS or more Sections. Table value cells do not count
 * toward the Section total: they are terse verb phrases ("Release usable energy from food").
 * A token is excluded when it occurs FRAGMENT_MIN_OCCURRENCES or more times and every occurrence
 * is followed by the same next word, a content word: it is a fragment of a compound ("amino" in
 * "amino acids"). One occurrence is not evidence ("Magma rises" is not a compound).
 */
function conceptTerms(
  entries: readonly CatalogEntry[],
  termFrequency: ReadonlyMap<string, number>,
  emphasised: ReadonlySet<string>,
  acronyms: ReadonlySet<string>,
): Set<string> {
  // token -> the one word that always follows it; null once two different followers, or a
  // segment end, have been seen.
  const follower = new Map<string, string | null>();
  const occurrences = new Map<string, number>();
  // token -> ids of the Sections whose prose contains it
  const proseSections = new Map<string, Set<number>>();
  for (const e of entries) {
    for (const seg of entrySegments(e)) {
      seg.forEach((tok, i) => {
        const next = seg[i + 1] ?? null;
        occurrences.set(tok, (occurrences.get(tok) ?? 0) + 1);
        const seen = follower.get(tok);
        if (seen === undefined) follower.set(tok, next);
        else if (seen !== next) follower.set(tok, null);
        if (e.kind === "prose") {
          const ids = proseSections.get(tok) ?? new Set<number>();
          ids.add(e.sectionId);
          proseSections.set(tok, ids);
        }
      });
    }
  }
  const out = new Set<string>();
  for (const term of termFrequency.keys()) {
    const spread = proseSections.get(term)?.size ?? 0;
    const isConcept = emphasised.has(term) || acronyms.has(term) || spread >= CONCEPT_MIN_SECTIONS;
    if (!isConcept) continue;
    const next = follower.get(term) ?? null;
    const repeated = (occurrences.get(term) ?? 0) >= FRAGMENT_MIN_OCCURRENCES;
    if (repeated && next !== null && isKeyTermCandidate(next, acronyms)) continue;
    out.add(term);
  }
  return out;
}

function sharedContentWords(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0;
  for (const w of a) {
    if (b.has(w)) {
      shared += 1;
      continue;
    }
    for (const x of b) {
      if (termsMatch(w, x)) {
        shared += 1;
        break;
      }
    }
  }
  return shared;
}

/**
 * The one "related sentence" rule. True when `term` appears (appearsIn) in any catalog entry other
 * than `source` that shares at least MIN_SHARED_CONTENT_WORDS content words with `source`.
 *
 * `lookup` optionally maps `term.trim().toLowerCase()` to the ids of the entries in which the term
 * appears (per appearsIn). When it has an entry for the term, only those entries are examined;
 * otherwise every entry is. Each candidate is still checked with appearsIn, so a consistent lookup
 * gives the same answer as no lookup.
 */
export function appearsInRelatedSentence(
  catalog: SentenceCatalog,
  source: CatalogEntry,
  term: string,
  lookup?: ReadonlyMap<string, readonly number[]>,
): boolean {
  const ids = lookup?.get(term.trim().toLowerCase());
  const check = (e: CatalogEntry | undefined): boolean =>
    e !== undefined &&
    e.id !== source.id &&
    sharedContentWords(source.content, e.content) >= MIN_SHARED_CONTENT_WORDS &&
    appearsIn(e.sentence, term);
  if (ids !== undefined) return ids.some((id) => check(catalog.entries[id]));
  return catalog.entries.some((e) => check(e));
}
