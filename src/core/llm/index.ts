import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { loadChunk } from "../chunks";
import { cleanMarkdownText } from "../retrieve";

/** Fixed reply when the notes do not cover the question. */
export const SILENT_REPLY = "The spirits are silent — your notes don't cover this.";

export const MODEL_ID_F16 = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
export const MODEL_ID_F32 = "Llama-3.2-1B-Instruct-q4f32_1-MLC";

/** Generation settings. */
const TEMPERATURE = 0.2;
const MAX_TOKENS = 350;

/** Smaller models used when the GPU runs out of memory with the default one. */
export const LIGHT_MODEL_ID_F16 = "SmolLM2-360M-Instruct-q4f16_1-MLC";
export const LIGHT_MODEL_ID_F32 = "SmolLM2-360M-Instruct-q4f32_1-MLC";
/** localStorage key remembering that this device needs the light model. */
export const LIGHT_MODE_KEY = "ghost-light-mode";
/** localStorage key prefix: set per model id once that model has finished loading on this device. */
export const MODEL_LOADED_KEY_PREFIX = "ghost-model-loaded:";
/** Error message thrown when even the light model fails on this GPU. */
export const GPU_OUT_OF_MEMORY = "GPU_OUT_OF_MEMORY";

/** Picks the model id based on the GPU shader-f16 feature (4.2a). */
export function selectModelId(hasShaderF16: boolean): string {
  return hasShaderF16 ? MODEL_ID_F16 : MODEL_ID_F32;
}

/** Picks the light model id based on the GPU shader-f16 feature. */
export function selectLightModelId(hasShaderF16: boolean): string {
  return hasShaderF16 ? LIGHT_MODEL_ID_F16 : LIGHT_MODEL_ID_F32;
}

/** True when this device previously needed the light model. Never throws. */
export function isLightModeEnabled(): boolean {
  try {
    return localStorage.getItem(LIGHT_MODE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Forgets that this device needed the light model, so the full model is tried again. */
export function clearLightMode(): void {
  try {
    localStorage.removeItem(LIGHT_MODE_KEY);
  } catch {
    // Storage unavailable: nothing was remembered.
  }
}

function isModelMarkedLoaded(modelId: string): boolean {
  try {
    return localStorage.getItem(MODEL_LOADED_KEY_PREFIX + modelId) !== null;
  } catch {
    return false;
  }
}

function markModelLoaded(modelId: string): void {
  try {
    localStorage.setItem(MODEL_LOADED_KEY_PREFIX + modelId, "1");
  } catch {
    // Storage unavailable: the model is re-checked through WebLLM next time.
  }
}

function rememberLightMode(): void {
  try {
    localStorage.setItem(LIGHT_MODE_KEY, "1");
  } catch {
    // Storage unavailable (private mode): light mode lasts for this session only.
  }
}

/** True for the errors WebLLM raises when the GPU device is lost or the engine was disposed. */
export function isDeviceLostError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return ["ModelNotLoaded", "disposed", "Device was lost"].some((s) => message.includes(s));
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
  "Answer in 1-3 short plain sentences. No Markdown, no tables, no bullet points. " +
  `If the Chunks do not contain the answer, reply with exactly: "${SILENT_REPLY}"`;

function labelChunk(chunk: PromptChunk, position: number): string {
  const parts: string[] = [];
  if (chunk.fileName !== undefined) parts.push(`file: ${chunk.fileName}`);
  if (chunk.pageNumber !== undefined) parts.push(`page: ${chunk.pageNumber}`);
  const label = parts.length > 0 ? `Chunk ${position} (${parts.join(", ")})` : `Chunk ${position}`;
  // The notes may be Markdown; the model copies what it sees, so give it plain text (same cleanup as whisper mode).
  return `[${label}]\n${cleanMarkdownText(chunk.text)}`;
}

/** Builds the system (grounding) and user (chunks + question) messages (2.1, 2.2, 2.5). */
export function buildPrompt(question: string, chunks: PromptChunk[]): Prompt {
  const body = chunks.map((c, i) => labelChunk(c, i + 1)).join("\n\n");
  return {
    system: GROUNDING_INSTRUCTION,
    user: `Chunks:\n\n${body}\n\nQuestion: ${question}`,
  };
}

/**
 * Removes the Markdown marks the model sometimes writes anyway: `**`, `__` and table pipes. Run it on the whole
 * answer after each token, because a mark can be split across tokens ("*" then "*Mito"). Pipes become spaces,
 * runs of spaces collapse, leading whitespace goes, and newlines are kept. It repeats until nothing changes,
 * because removing one mark can join two others ("_**_" becomes "__"), so it is idempotent.
 */
export function sanitizeAnswer(answer: string): string {
  let text = answer;
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(/\*\*|__/g, "");
  }
  return text
    .replace(/\|/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trimStart();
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
  /** True while the low-memory model is in use. Optional so other backends may omit it. */
  isLightMode?(): boolean;
}

/** The only parts of WebLLM this app uses. */
type WebLlmApi = Pick<typeof import("@mlc-ai/web-llm"), "CreateWebWorkerMLCEngine" | "hasModelInCache">;

/**
 * Loads the WebLLM runtime chunk. After a new deploy an old tab may ask for a chunk that no longer exists; the
 * page then reloads once to pick up the new version (see core/chunks). Only the two functions we use are picked
 * out, so the bundler can drop the rest of this very large runtime.
 */
function loadWebLlm(): Promise<WebLlmApi> {
  return loadChunk(
    () =>
      import("@mlc-ai/web-llm").then(({ CreateWebWorkerMLCEngine, hasModelInCache }) => ({
        CreateWebWorkerMLCEngine,
        hasModelInCache,
      })),
    (api) => typeof api?.CreateWebWorkerMLCEngine === "function" && typeof api?.hasModelInCache === "function",
  );
}
/** Reads shader-f16 support from the GPU adapter, before engine creation. */
async function detectShaderF16(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu;
  const adapter = await gpu?.requestAdapter();
  return adapter?.features.has("shader-f16") ?? false;
}

/**
 * True when the model that would be used is already in WebLLM's cache (no download needed).
 * WebLLM is only loaded when this device has finished loading that model before, so a first-time
 * visitor never pays for the runtime until they choose to summon the ghost.
 */
export async function isModelCached(): Promise<boolean> {
  const f16 = await detectShaderF16();
  const modelId = isLightModeEnabled() ? selectLightModelId(f16) : selectModelId(f16);
  if (!isModelMarkedLoaded(modelId)) return false;
  // Safe to load the runtime now: the model was downloaded on an earlier visit.
  const { hasModelInCache } = await loadWebLlm();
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
  let worker: Worker | null = null;
  let light = isLightModeEnabled();
  let everInitialised = false;

  /** Loads the default or light model into a fresh worker. */
  async function load(onProgress: (report: InitProgress) => void): Promise<void> {
    const f16 = await detectShaderF16();
    const modelId = light ? selectLightModelId(f16) : selectModelId(f16);
    const { CreateWebWorkerMLCEngine } = await loadWebLlm();
    const w = createWorker();
    worker = w;
    try {
      engine = await CreateWebWorkerMLCEngine(w, modelId, {
        initProgressCallback: (report) =>
          onProgress({ text: report.text, progressFraction: report.progress }),
      });
    } catch (e) {
      reset();
      throw e;
    }
    markModelLoaded(modelId);
    everInitialised = true;
  }

  /** Drops the engine and kills its worker so the GPU memory is released. */
  function reset(): void {
    try {
      void Promise.resolve(engine?.unload()).catch(() => undefined);
    } catch {
      // The engine may already be disposed; nothing left to release.
    }
    worker?.terminate();
    worker = null;
    engine = null;
  }

  /** Streams one request on the current engine. Returns how many tokens were emitted. */
  async function stream(
    prompt: Prompt,
    onToken: (token: string) => void,
    signal: AbortSignal | undefined,
  ): Promise<number> {
    if (!engine) throw new Error("LlmBackend not initialised");
    const active = engine;
    const onAbort = () => {
      void active.interruptGenerate();
    };
    signal?.addEventListener("abort", onAbort);
    let emitted = 0;
    try {
      const chunks = await active.chat.completions.create({
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
        stream: true,
        temperature: TEMPERATURE,
        max_tokens: MAX_TOKENS,
      });
      for await (const chunk of chunks) {
        const token = chunk.choices[0]?.delta.content;
        if (token) {
          emitted += 1;
          onToken(token);
        }
      }
    } catch (e) {
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { tokensEmitted: emitted });
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
    return emitted;
  }

  return {
    isLightMode: () => light,
    async init(onProgress) {
      if (engine) return;
      await load(onProgress);
    },
    async generate(prompt, { onToken, signal }) {
      if (signal?.aborted) return;
      // After a failed recovery the engine is null; load it again on the next question.
      if (!engine && everInitialised) await load(() => undefined);
      try {
        await stream(prompt, onToken, signal);
      } catch (e) {
        console.error("[ghost] webllm generate failed", e);
        if (signal?.aborted || !isDeviceLostError(e)) throw e;
        const emitted = (e as { tokensEmitted?: number }).tokensEmitted ?? 0;
        // Retry once with the light model, unless the user already saw partial text.
        reset();
        const wasLight = light;
        light = true;
        if (emitted > 0) {
          rememberLightMode();
          throw e;
        }
        try {
          await load(() => undefined);
          await stream(prompt, onToken, signal);
        } catch (retryError) {
          console.error("[ghost] webllm light-model retry failed", retryError);
          reset();
          light = wasLight;
          throw new Error(GPU_OUT_OF_MEMORY, { cause: retryError });
        }
        rememberLightMode();
      }
    },
  };
}