import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

// WebLLM's built-in handler runs the engine in this worker; the UI side talks
// to it through CreateWebWorkerMLCEngine (see src/core/llm).
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
