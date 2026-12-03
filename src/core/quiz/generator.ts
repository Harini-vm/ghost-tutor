import type { Chunk } from "../ingest";
import type { LlmBackend } from "../llm";
import type { BM25Index } from "../retrieve";
import { buildSentenceCatalog } from "./catalog";
import { generateGhostQuiz } from "./ghost";
import type { GhostProgress } from "./ghost";
import { clashesWithEarlier, createRng, generateWhisperQuiz } from "./whisper";
import { answerKey, QUIZ_SIZE } from "./types";
import type { GeneratorResult, Question, QuizMode } from "./types";

export interface GenerateQuizOptions {
  chunks: Chunk[];
  /** Only used to tell "this Disc is not indexed" apart from "this Disc has no usable sentences" (Req 5.1). */
  index: BM25Index | undefined;
  mode: QuizMode;
  seed: number;
  /** Only read when mode is 'ghost'. */
  backend?: LlmBackend;
  signal?: AbortSignal;
  onProgress?: (p: GhostProgress) => void;
}

/**
 * Builds the SentenceCatalog once, then generates up to QUIZ_SIZE Questions. In 'ghost' mode any shortfall is
 * filled with whisper Questions from sentences the accepted ghost Questions did not use. The result `mode` is
 * 'ghost' only if at least one ghost Question was accepted.
 */
export async function generateQuiz(options: GenerateQuizOptions): Promise<GeneratorResult> {
  const { chunks, index, mode, seed, backend, signal, onProgress } = options;
  if (chunks.length === 0 || index === undefined) return { questions: [], mode: "whisper" };

  const catalog = buildSentenceCatalog(chunks);
  const rng = createRng(seed);

  let ghost: Question[] = [];
  if (mode === "ghost" && backend !== undefined) {
    const raw = await generateGhostQuiz(
      backend,
      catalog,
      signal ?? new AbortController().signal,
      onProgress ?? ((): void => undefined),
    );
    const idBySentence = new Map<string, number>();
    for (const e of catalog.entries) idBySentence.set(e.sentence, e.id);
    const seen = new Set<number>();
    for (const q of raw) {
      const id = idBySentence.get(q.sourceSentence);
      if (id === undefined || seen.has(id)) continue;
      if (clashesWithEarlier(q.prompt, answerKey(q), ghost)) continue;
      seen.add(id);
      ghost.push(q);
      if (ghost.length === QUIZ_SIZE) break;
    }
    ghost = ghost.slice(0, QUIZ_SIZE);
    const used = seen;
    const shortfall = QUIZ_SIZE - ghost.length;
    const fill =
      shortfall > 0 ? generateWhisperQuiz(catalog, rng, { excludeSentenceIds: used, count: shortfall, priorQuestions: ghost }) : [];
    return { questions: [...ghost, ...fill], mode: ghost.length > 0 ? "ghost" : "whisper" };
  }

  return { questions: generateWhisperQuiz(catalog, rng, { count: QUIZ_SIZE }), mode: "whisper" };
}

export type ScoreMessage =
  | "the spirits are delighted"
  | "the spirits are pleased"
  | "the spirits are patient"
  | "the spirits are restless";

/** Score band by ratio s/n: 1 delighted; [0.8, 1) pleased; [0.5, 0.8) patient; below 0.5 restless. */
export function scoreMessage(s: number, n: number): ScoreMessage {
  const ratio = n > 0 ? s / n : 0;
  if (ratio >= 1) return "the spirits are delighted";
  if (ratio >= 0.8) return "the spirits are pleased";
  if (ratio >= 0.5) return "the spirits are patient";
  return "the spirits are restless";
}
