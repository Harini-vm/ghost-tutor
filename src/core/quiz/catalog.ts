import type { Chunk } from "../ingest";
import { splitSentences, stripMarkdown, termsMatch, tokenize } from "../retrieve";
import type { Citation } from "../retrieve";
import { appearsIn, contentWords, MIN_SHARED_CONTENT_WORDS } from "./terms";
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

  return { entries, sections, termFrequency, emphasised, acronyms };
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
