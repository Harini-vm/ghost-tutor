import { CreateWebWorkerMLCEngine, hasModelInCache } from "@mlc-ai/web-llm";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";

/** Fixed reply when the notes do not cover the question. */
export const SILENT_REPLY = "The spirits are silent — your notes don't cover this.";

export const MODEL_ID_F16 = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
export const MODEL_ID_F32 = "Llama-3.2-1B-Instruct-q4f32_1-MLC";

/** Generation settings. */
const TEMPERATURE = 0.2;
const MAX_TOKENS = 350;

/** Picks the model id based on the GPU shader-f16 feature (4.2a). */
export function selectModelId(hasShaderF16: boolean): string {
  return hasShaderF16 ? MODEL_ID_F16 : MODEL_ID_F32;
}

/** Chat messages sent to the model. */
export interface Prompt {
  /** Grounding instruction. */
  system: string;
  /** Labelled chunks followed by the question. */
  user: string;
}

export interface PromptChunk {
  text: string;
  fileName?: string;
  pageNumber?: number;
}

const GROUNDING_INSTRUCTION =
  "You are a study tutor. Answer the question using only the provided Chunks of the student's notes. " +
  "Do not use outside knowledge. " +
  `If the Chunks do not contain the answer, reply with exactly: "${SILENT_REPLY}"`;

function labelChunk(chunk: PromptChunk, position: number): string {
  const parts: string[] = [];
  if (chunk.fileName !== undefined) parts.push(`file: ${chunk.fileName}`);
  if (chunk.pageNumber !== undefined) parts.push(`page: ${chunk.pageNumber}`);
  const label = parts.length > 0 ? `Chunk ${position} (${parts.join(", ")})` : `Chunk ${position}`;
  return `[${label}]\n${chunk.text}`;
}

/** Builds the system (grounding) and user (chunks + question) messages (2.1, 2.2, 2.5). */
export function buildPrompt(question: string, chunks: PromptChunk[]): Prompt {
  const body = chunks.map((c, i) => labelChunk(c, i + 1)).join("\n\n");
  return {
    system: GROUNDING_INSTRUCTION,
    user: `Chunks:\n\n${body}\n\nQuestion: ${question}`,
  };
}

/** Appends one streamed token to the displayed answer (6.1). */
export function appendToken(answer: string, token: string): string {
  return answer + token;
}

export interface InitProgress {
  text: string;
  progressFraction?: number;
}

export interface GenerateOptions {
  onToken: (token: string) => void;
  signal?: AbortSignal; // Stop button (6.6)
}

export interface LlmBackend {
  /** Resolves once the engine is created/cached; reports progress via onProgress. */
  init(onProgress: (report: InitProgress) => void): Promise<void>;
  /** Streams tokens for one prompt; resolves when generation ends or is aborted. */
  generate(prompt: Prompt, options: GenerateOptions): Promise<void>;
}

/** Reads shader-f16 support from the GPU adapter, before engine creation. */
async function detectShaderF16(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  const adapter = await gpu?.requestAdapter();
  return adapter?.features.has("shader-f16") ?? false;
}

/** True when the model that would be used is already in WebLLM's cache (no download needed). */
export async function isModelCached(): Promise<boolean> {
  const modelId = selectModelId(await detectShaderF16());
  return hasModelInCache(modelId);
}

/**
 * WebLLM-backed implementation. The worker (src/workers/llm-worker.ts) is
 * injected; by default it is created with `new Worker(new URL(...))`.
 */
export function createWebLlmBackend(
  createWorker: () => Worker = () =>
    new Worker(new URL("../../workers/llm-worker.ts", import.meta.url), { type: "module" }),
): LlmBackend {
  let engine: WebWorkerMLCEngine | null = null;

  return {
    async init(onProgress) {
      if (engine) return;
      const modelId = selectModelId(await detectShaderF16());
      engine = await CreateWebWorkerMLCEngine(createWorker(), modelId, {
        initProgressCallback: (report) =>
          onProgress({ text: report.text, progressFraction: report.progress }),
      });
    },

    async generate(prompt, { onToken, signal }) {
      if (!engine) throw new Error("LlmBackend not initialised");
      const active = engine;
      const onAbort = () => {
        void active.interruptGenerate();
      };
      if (signal?.aborted) return;
      signal?.addEventListener("abort", onAbort);
      try {
        const stream = await active.chat.completions.create({
          messages: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          stream: true,
          temperature: TEMPERATURE,
          max_tokens: MAX_TOKENS,
        });
        for await (const chunk of stream) {
          const token = chunk.choices[0]?.delta.content;
          if (token) onToken(token);
        }
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
