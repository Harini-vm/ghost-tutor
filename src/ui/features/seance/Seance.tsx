import { Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { loadHistory as defaultLoadHistory, saveTurn as defaultSaveTurn } from '../../../core/chat';
import type { ChatTurn } from '../../../core/chat';
import { getDb } from '../../../core/db';
import type { Chunk } from '../../../core/ingest';
import {
  GPU_OUT_OF_MEMORY,
  SILENT_REPLY,
  appendToken,
  sanitizeAnswer,
  buildPrompt,
  clearLightMode,
  createWebLlmBackend,
  isDeviceLostError,
  isLightModeEnabled,
  isModelCached as defaultIsModelCached,
} from '../../../core/llm';
import type { LlmBackend } from '../../../core/llm';
import { GhostMascot } from '../../three/GhostMascot';
import { QuizScreenLazy } from '../quiz';
import { SILENT_SECONDS, SWIRL_SECONDS } from '../../three/scene-motion';
import type { GhostMood } from '../../three/scene-motion';
import {
  dedupeCitations,
  isBlankQuestion,
  queryTerms,
  retrieve,
  shouldAnswer,
  whisperAnswer,
  WHISPER_PREFIX,
} from '../../../core/retrieve';
import type { BM25Index, Citation, RetrievedChunk } from '../../../core/retrieve';
import styles from './seance.module.css';

/** The persistence and data access a Séance needs; injectable for tests. */
export interface SeanceStores {
  loadDisc(discId: string): Promise<{ index: BM25Index | undefined; chunks: Chunk[] }>;
  loadHistory(discId: string): Promise<ChatTurn[]>;
  saveTurn(turn: ChatTurn): Promise<void>;
}

export const defaultSeanceStores: SeanceStores = {
  async loadDisc(discId) {
    const db = await getDb();
    const [index, chunks] = await Promise.all([
      db.get('indexes', discId),
      db.getAllFromIndex('chunks', 'discId', discId),
    ]);
    return { index, chunks };
  },
  loadHistory: defaultLoadHistory,
  saveTurn: defaultSaveTurn,
};

export interface SeanceProps {
  discId: string;
  /** Defaults to the WebLLM backend, created on first use. */
  backend?: LlmBackend;
  stores?: SeanceStores;
  /** Reports whether the model is already downloaded; injectable for tests. */
  isModelCached?: () => Promise<boolean>;
}

/** Approximate one-time model download size, shown on the summon button. */
export const MODEL_DOWNLOAD_SIZE_LABEL = '~0.9 GB';
export const SUMMON_LABEL = `Summon the ghost (${MODEL_DOWNLOAD_SIZE_LABEL}, one-time download)`;
export const MODEL_LOAD_ERROR =
  "The ghost couldn't be summoned. Please check your connection and try again.";

type ModelState = 'checking' | 'uncached' | 'downloading' | 'ready';

function hasWebGpu(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as Navigator & { gpu?: unknown }).gpu);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const BLANK_QUESTION_ERROR = 'Please type a question first.';
export const LOAD_ERROR = "This disc's notes couldn't be loaded. Please close the window and try again.";
export const SAVE_ERROR = "This answer couldn't be saved, but you can still read it here.";
export const GENERATION_ERROR = 'The ghost lost its train of thought. Please try again.';
export const GPU_MEMORY_ERROR = 'The ghost ran out of graphics memory. Close other tabs and try again.';
export const LIGHT_MODE_NOTE = 'Light ghost (low-memory mode)';
export const WHISPER_NOTE = 'Whisper mode (no GPU)';
export const TRY_FULL_GHOST_LABEL = 'Try the full ghost';
export const SUMMON_NOTE = 'Whisper mode — summon the ghost for full AI answers';
/** localStorage key set after a GPU failure so later sessions skip the LLM. */
export const WHISPER_MODE_KEY = 'ghost-whisper-mode';

function isWhisperModeEnabled(): boolean {
  try {
    return localStorage.getItem(WHISPER_MODE_KEY) !== null;
  } catch {
    return false;
  }
}

function forgetWhisperMode(): void {
  try {
    localStorage.removeItem(WHISPER_MODE_KEY);
  } catch {
    // Storage unavailable: nothing was remembered.
  }
}

function rememberWhisperMode(): void {
  try {
    localStorage.setItem(WHISPER_MODE_KEY, '1');
  } catch {
    // Storage unavailable: whisper mode lasts for this session only.
  }
}
export const THINKING_TEXT = 'The ghost is thinking…';

export const POP_QUIZ_LABEL = 'Pop Quiz';
export const POP_QUIZ_DISABLED_REASON = 'Pop Quiz is unavailable while the ghost is answering your question.';
export const QUIZ_LOADING_TEXT = 'The ghost is writing your quiz…';

/** A turn as shown on screen; `sources` is only known for turns asked this session. */
interface ViewTurn extends ChatTurn {
  sources?: RetrievedChunk[];
}

function makeId(): string {
  return crypto.randomUUID();
}

export function Seance({
  discId,
  backend,
  stores = defaultSeanceStores,
  isModelCached = defaultIsModelCached,
}: SeanceProps) {
  const gpuAvailable = hasWebGpu();
  const [modelState, setModelState] = useState<ModelState>('checking');
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [turns, setTurns] = useState<ViewTurn[]>([]);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [pending, setPending] = useState<{ question: string; answer: string } | null>(null);
  const [lightMode, setLightMode] = useState(isLightModeEnabled);
  // Bumped by 'Try the full ghost' to re-run the model-cache check.
  const [cacheCheck, setCacheCheck] = useState(0);
  // Set after a GPU failure (and remembered); without WebGPU whisper mode is always on.
  const [whisperFallback, setWhisperFallback] = useState(isWhisperModeEnabled);
  // The full ghost answers only when the model is loaded or cached; otherwise whisper mode answers.
  const fullGhostReady = gpuAvailable && !whisperFallback && modelState === 'ready';
  const whisperMode = !fullGhostReady;
  const [allChunks, setAllChunks] = useState<Chunk[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  // Set on click so the quiz gets the index and backend as they are then; null while the conversation shows.
  const [quiz, setQuiz] = useState<{ index: BM25Index | undefined; backend: LlmBackend | undefined } | null>(null);
  const quizOpen = quiz !== null;

  const indexRef = useRef<BM25Index | undefined>(undefined);
  const chunksRef = useRef<Map<string, Chunk>>(new Map());
  const backendRef = useRef<LlmBackend | undefined>(backend);
  const readyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const [ghostMood, setGhostMood] = useState<GhostMood>('idle');
  const ghostTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  // True while the reader is at (or near) the bottom, so streaming text keeps the newest line in view.
  const stickToBottom = useRef(true);

  function onListScroll(): void {
    const list = listRef.current;
    if (list) stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 80;
  }

  // A new turn always scrolls to the newest one; streaming text follows only while the reader is at the bottom.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    stickToBottom.current = true;
    list.scrollTop = list.scrollHeight;
  }, [turns.length, quizOpen]);
  useEffect(() => {
    const list = listRef.current;
    if (list && stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [pending]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      abortRef.current?.abort();
      if (ghostTimer.current) clearTimeout(ghostTimer.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [data, history] = await Promise.all([stores.loadDisc(discId), stores.loadHistory(discId)]);
        if (cancelled) return;
        indexRef.current = data.index;
        chunksRef.current = new Map(data.chunks.map((c) => [c.id, c]));
        setAllChunks(data.chunks);
        setTurns(history);
      } catch {
        if (!cancelled) setError(LOAD_ERROR);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [discId, stores]);

  // Only check the cache when WebGPU exists and we are not in whisper mode (the check loads WebLLM);
  // never start a download here.
  useEffect(() => {
    if (!gpuAvailable || whisperFallback) return;
    let cancelled = false;
    void (async () => {
      let cached: boolean;
      try {
        cached = await isModelCached();
      } catch {
        cached = false;
      }
      if (!cancelled) setModelState(cached ? 'ready' : 'uncached');
    })();
    return () => {
      cancelled = true;
    };
  }, [gpuAvailable, whisperFallback, isModelCached, cacheCheck]);

  /** Leaves whisper mode: forgets the saved GPU failure and offers the model again. */
  function onTryFullGhost(): void {
    forgetWhisperMode();
    clearLightMode();
    setWhisperFallback(false);
    setLightMode(false);
    setError(null);
    readyRef.current = false;
    // A backend this component created remembers light mode, so make a fresh one on next use.
    if (!backend) backendRef.current = undefined;
    setModelState('checking');
    setCacheCheck((n) => n + 1);
  }

  async function onSummon(): Promise<void> {
    if (modelState !== 'uncached') return;
    setError(null);
    setDownloadPercent(0);
    setModelState('downloading');
    try {
      backendRef.current ??= createWebLlmBackend();
      await backendRef.current.init((report) => {
        if (!aliveRef.current) return;
        const fraction = Math.min(1, Math.max(0, report.progressFraction ?? 0));
        setDownloadPercent(Math.round(fraction * 100));
      });
      readyRef.current = true;
      if (aliveRef.current) setModelState('ready');
    } catch {
      if (aliveRef.current) {
        setError(MODEL_LOAD_ERROR);
        setModelState('uncached');
      }
    }
  }

  /** Sets the ghost's mood. With ms, it goes back to idle afterwards. */
  function cueGhost(mood: GhostMood, ms?: number): void {
    if (ghostTimer.current) clearTimeout(ghostTimer.current);
    ghostTimer.current = null;
    setGhostMood(mood);
    if (ms === undefined) return;
    ghostTimer.current = setTimeout(() => {
      if (aliveRef.current) setGhostMood('idle');
    }, ms);
  }

  async function persist(turn: ViewTurn): Promise<void> {
    setTurns((prev) => [...prev, turn]);
    const { id, discId: turnDiscId, question: q, answer, citations, createdAt } = turn;
    try {
      await stores.saveTurn({ id, discId: turnDiscId, question: q, answer, citations, createdAt });
    } catch {
      if (aliveRef.current) setError(SAVE_ERROR);
    }
  }

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (generating) return;
    if (isBlankQuestion(question)) {
      setInputError(BLANK_QUESTION_ERROR);
      return;
    }
    setInputError(null);
    setError(null);
    setOpened(null);

    const asked = question.trim();
    const index = indexRef.current;
    const retrieved = index ? retrieve(index, asked, chunksRef.current) : [];
    const terms = queryTerms(asked);
    const topScore = retrieved[0]?.score ?? 0;
    const createdAt = Date.now();
    setQuestion('');

    if (!shouldAnswer(terms, retrieved, topScore)) {
      cueGhost('silent', SILENT_SECONDS * 1000);
      await persist({ id: makeId(), discId, question: asked, answer: SILENT_REPLY, citations: [], createdAt });
      return;
    }

    const citations = dedupeCitations(
      retrieved.map((r) => ({ fileName: r.fileName, pageNumber: r.pageNumber })),
    );
    const whisper = async (): Promise<void> => {
      const text = whisperAnswer(terms, retrieved);
      cueGhost(text === '' ? 'silent' : 'answering', (text === '' ? SILENT_SECONDS : SWIRL_SECONDS) * 1000);
      await persist({
        id: makeId(),
        discId,
        question: asked,
        answer: text === '' ? SILENT_REPLY : `${WHISPER_PREFIX} ${text}`,
        citations: text === '' ? [] : citations,
        createdAt,
        sources: retrieved,
      });
    };
    if (whisperMode) {
      await whisper();
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    let answer = '';
    let failed = false;
    let gpuLost = false;
    let failureMessage = GENERATION_ERROR;
    setGenerating(true);
    cueGhost('answering');
    setThinking(true);
    setPending({ question: asked, answer: '' });

    try {
      backendRef.current ??= createWebLlmBackend();
      const llm = backendRef.current;
      if (!readyRef.current) {
        try {
          await llm.init(() => undefined);
        } catch (e) {
          failureMessage = MODEL_LOAD_ERROR;
          throw e;
        }
        readyRef.current = true;
      }
      await llm.generate(buildPrompt(asked, retrieved), {
        signal: controller.signal,
        onToken: (token) => {
          // Strip any Markdown marks the model still writes, after each token (a mark can span two tokens).
          answer = sanitizeAnswer(appendToken(answer, token));
          if (aliveRef.current) {
            setThinking(false);
            setPending({ question: asked, answer });
          }
        },
      });
    } catch (e) {
      console.error('[ghost] generation failed', e);
      gpuLost = isDeviceLostError(e) || (e instanceof Error && e.message === GPU_OUT_OF_MEMORY);
      if (gpuLost) failureMessage = GPU_MEMORY_ERROR;
      // With no partial text we fall back to whisper mode instead of showing an error.
      failed = !(gpuLost && answer === '');
    }

    abortRef.current = null;
    if (aliveRef.current) {
      setLightMode(backendRef.current?.isLightMode?.() ?? isLightModeEnabled());
      setGenerating(false);
      setGhostMood('idle');
      setThinking(false);
      setPending(null);
      if (failed) setError(failureMessage);
    }
    if (gpuLost) rememberWhisperMode();
    if (gpuLost && aliveRef.current) setWhisperFallback(true);
    if (gpuLost && answer === '') {
      await whisper();
      return;
    }
    // Complete, stopped, or failed after partial output: keep and save what we have.
    if (answer !== '') {
      await persist({ id: makeId(), discId, question: asked, answer, citations, createdAt, sources: retrieved });
    } else if (failed && aliveRef.current) {
      setQuestion(asked);
    }
  }

  function onStop(): void {
    abortRef.current?.abort();
  }

  function chunkTextsFor(turn: ViewTurn, citation: Citation): string[] {
    const pool = turn.sources ?? allChunks;
    return pool
      .filter((c) => c.fileName === citation.fileName && c.pageNumber === citation.pageNumber)
      .map((c) => c.text);
  }

  if (quiz) {
    return (
      <div className={styles.root}>
        <Suspense
          fallback={
            <p role="status" className={styles.note}>
              {QUIZ_LOADING_TEXT}
            </p>
          }
        >
          <QuizScreenLazy
            discId={discId}
            chunks={allChunks}
            index={quiz.index}
            fullGhostReady={fullGhostReady}
            backend={quiz.backend}
            onClose={() => setQuiz(null)}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <div className={styles.stage}>
        <div className={styles.list}>
      {loading && <p role="status">Opening the séance…</p>}

      <ol className={styles.turns} aria-label="Conversation" ref={listRef} onScroll={onListScroll} tabIndex={0}>
        {turns.map((turn) => (
          <li key={turn.id} className={styles.turn}>
            <p className={styles.question}>{turn.question}</p>
            <p className={styles.answer}>{turn.answer}</p>
            {turn.citations.length > 0 && (
              <ul className={styles.citations} aria-label="Sources">
                {turn.citations.map((c) => {
                  const key = `${turn.id}|${c.fileName}|${c.pageNumber}`;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        className={styles.chip}
                        aria-expanded={opened === key}
                        onClick={() => setOpened(opened === key ? null : key)}
                      >
                        {c.fileName}, p. {c.pageNumber}
                      </button>
                      {opened === key && (
                        <blockquote className={styles.chunk}>
                          {chunkTextsFor(turn, c).map((text, i) => (
                            <p key={i}>{text}</p>
                          ))}
                        </blockquote>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        ))}
        {pending && (
          <li className={styles.turn}>
            <p className={styles.question}>{pending.question}</p>
            {thinking ? (
              <p role="status" className={styles.thinking}>
                {THINKING_TEXT}
              </p>
            ) : (
              <p className={styles.answer}>
                {prefersReducedMotion() ? (
                  pending.answer
                ) : (
                  <>
                    {pending.answer.slice(0, pending.answer.search(/\S*$/))}
                    <span key={pending.answer.length} className={styles.spirit}>
                      {pending.answer.slice(pending.answer.search(/\S*$/))}
                    </span>
                  </>
                )}
              </p>
            )}
          </li>
        )}
      </ol>
        </div>
        <div className={styles.mascot}>
          <GhostMascot mood={ghostMood} />
        </div>
      </div>
      <div className={styles.dock}>

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {(!gpuAvailable || whisperFallback) && <p className={styles.note}>{WHISPER_NOTE}</p>}
      {gpuAvailable && whisperFallback && (
        <button type="button" className={styles.button} onClick={onTryFullGhost}>
          {TRY_FULL_GHOST_LABEL}
        </button>
      )}
      {fullGhostReady && lightMode && <p className={styles.note}>{LIGHT_MODE_NOTE}</p>}
      {gpuAvailable && !whisperFallback && (modelState === 'uncached' || modelState === 'downloading') && (
        <div className={styles.upgrade}>
          <p className={styles.note}>{SUMMON_NOTE}</p>
          {modelState === 'uncached' ? (
            <button type="button" className={styles.button} onClick={() => void onSummon()}>
              {SUMMON_LABEL}
            </button>
          ) : (
            <p role="status">Installing from disc 1 of 3: {downloadPercent}%</p>
          )}
        </div>
      )}
      <form onSubmit={(e) => void onSubmit(e)} noValidate className={styles.form}>
        <label className={styles.field}>
          Ask the ghost
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={generating || loading}
            aria-invalid={inputError ? true : undefined}
            aria-describedby={inputError ? 'seance-question-error' : undefined}
          />
        </label>
        {inputError && (
          <p id="seance-question-error" role="alert" className={styles.error}>
            {inputError}
          </p>
        )}
        <div className={styles.actions}>
          <button
            type="submit"
            className={styles.button}
            disabled={generating || loading}
          >
            Ask
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={generating}
            aria-describedby={generating ? 'pop-quiz-disabled-reason' : undefined}
            onClick={() => setQuiz({ index: indexRef.current, backend: backendRef.current ?? backend })}
          >
            {POP_QUIZ_LABEL}
          </button>
          {generating && (
            <span id="pop-quiz-disabled-reason" className={styles.visuallyHidden}>
              {POP_QUIZ_DISABLED_REASON}
            </span>
          )}
          {generating && (
            <button type="button" className={styles.button} onClick={onStop}>
              Stop
            </button>
          )}
        </div>
      </form>
      </div>
    </div>
  );
}
