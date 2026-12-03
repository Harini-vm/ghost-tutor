import { useCallback, useEffect, useRef, useState } from 'react';
import type { Chunk } from '../../../core/ingest';
import type { LlmBackend } from '../../../core/llm';
import { generateQuiz } from '../../../core/quiz';
import type { Question, QuizMode } from '../../../core/quiz';
import { listQuizResults, saveQuizResult, summarizeResults } from '../../../core/quiz/store';
import type { BestScore } from '../../../core/quiz/store';
import type { BM25Index } from '../../../core/retrieve';

export type QuizSessionState =
  | { phase: 'loading' }
  | { phase: 'empty' }
  | { phase: 'tooFewNotes' }
  | { phase: 'loadError' }
  | {
      phase: 'question';
      index: number;
      questions: Question[];
      mode: QuizMode;
      score: number;
      answered?: { choice: number; correct: boolean };
    }
  | { phase: 'end'; score: number; total: number; mode: QuizMode };

export interface UseQuizSessionInput {
  discId: string;
  chunks: Chunk[];
  index: BM25Index | undefined;
  /** Read at the start of every run (first load and Retry), so Retry uses the mode current at that moment. */
  fullGhostReady: boolean;
  backend?: LlmBackend;
  onClose: () => void;
}

export interface QuizSession {
  state: QuizSessionState;
  /** Mode of the generation in flight (or of the last run); 'ghost' shows Stop and progress. */
  generationMode: QuizMode;
  elapsedSeconds: number;
  charsReceived: number;
  /** True when saving the result on entering `end` failed. */
  saveFailed: boolean;
  /** Best score and attempts for the disc; undefined until loaded or when it could not be read. */
  summary: BestScore | undefined;
  /** Picks a choice for the current question; ignored if already answered. */
  select: (choice: number) => void;
  /** Advances to the next question, or to `end` (saving the result) after the last. */
  next: () => void;
  /** Aborts ghost generation; the session continues in whisper mode. */
  stop: () => void;
  /** Starts a new session with a new random seed and the current mode. */
  retry: () => void;
  /** Closes without saving anything. */
  close: () => void;
}

function newSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

function newResultId(discId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${discId}:${Date.now()}:${rand}`;
}

export function useQuizSession(input: UseQuizSessionInput): QuizSession {
  const [state, setStateRaw] = useState<QuizSessionState>(() =>
    input.chunks.length === 0 || input.index === undefined ? { phase: 'tooFewNotes' } : { phase: 'loading' },
  );
  const [generationMode, setGenerationMode] = useState<QuizMode>(() => (input.fullGhostReady && input.backend !== undefined ? 'ghost' : 'whisper'));
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [charsReceived, setCharsReceived] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const [summary, setSummary] = useState<BestScore | undefined>(undefined);

  const inputRef = useRef(input);
  const stateRef = useRef<QuizSessionState>(state);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    inputRef.current = input;
  });

  const setState = useCallback((next: QuizSessionState): void => {
    stateRef.current = next;
    setStateRaw(next);
  }, []);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /**
   * Starts one generation run. It never sets state synchronously: the first
   * render already starts in `loading` or `tooFewNotes`, and Retry resets state
   * in its event handler before calling this. State is only set from async
   * callbacks, so it is safe to call from the mount effect.
   */
  const startRun = useCallback(
    (): void => {
    const run = ++runRef.current;
    abortRef.current?.abort();
    clearTimer();

    const { chunks, index, fullGhostReady, backend } = inputRef.current;
    if (chunks.length === 0 || index === undefined) return;

    const mode: QuizMode = fullGhostReady && backend !== undefined ? 'ghost' : 'whisper';
    const controller = new AbortController();
    abortRef.current = controller;

    if (mode === 'ghost') {
      const startedAt = Date.now();
      timerRef.current = setInterval(() => {
        if (runRef.current === run) setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 1000);
    }

    void (async (): Promise<void> => {
      try {
        const result = await generateQuiz({
          chunks,
          index,
          mode,
          seed: newSeed(),
          backend,
          signal: controller.signal,
          onProgress: (p) => {
            if (runRef.current !== run) return;
            setElapsedSeconds(Math.floor(p.elapsedSeconds));
            setCharsReceived(p.charsReceived);
          },
        });
        if (runRef.current !== run) return;
        clearTimer();
        if (result.questions.length === 0) {
          setState({ phase: 'empty' });
        } else {
          setState({ phase: 'question', index: 0, questions: result.questions, mode: result.mode, score: 0 });
        }
      } catch {
        if (runRef.current !== run) return;
        clearTimer();
        setState({ phase: 'loadError' });
      }
    })();
    },
    [clearTimer, setState],
  );

  /** Retry: reset everything, then start a run with the mode current at this moment. */
  const retry = useCallback((): void => {
    const { chunks, index, fullGhostReady, backend } = inputRef.current;
    setSaveFailed(false);
    setSummary(undefined);
    setElapsedSeconds(0);
    setCharsReceived(0);
    if (chunks.length === 0 || index === undefined) {
      runRef.current += 1;
      abortRef.current?.abort();
      clearTimer();
      setState({ phase: 'tooFewNotes' });
      return;
    }
    setGenerationMode(fullGhostReady && backend !== undefined ? 'ghost' : 'whisper');
    setState({ phase: 'loading' });
    startRun();
  }, [clearTimer, setState, startRun]);

  useEffect(() => {
    startRun();
    return () => {
      runRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      clearTimer();
    };
  }, [startRun, clearTimer]);

  const finish = useCallback(
    (score: number, total: number, mode: QuizMode): void => {
      const run = runRef.current;
      setState({ phase: 'end', score, total, mode });
      const { discId } = inputRef.current;
      void (async (): Promise<void> => {
        let failed = false;
        try {
          await saveQuizResult({
            id: newResultId(discId),
            discId,
            score,
            total,
            mode,
            completedAt: Date.now(),
          });
        } catch {
          failed = true;
        }
        let loaded: BestScore | undefined;
        try {
          loaded = summarizeResults(await listQuizResults(discId));
        } catch {
          loaded = undefined;
        }
        if (runRef.current !== run) return;
        setSaveFailed(failed);
        setSummary(loaded);
      })();
    },
    [setState],
  );

  const select = useCallback(
    (choice: number): void => {
      const s = stateRef.current;
      if (s.phase !== 'question' || s.answered !== undefined) return;
      const q = s.questions[s.index];
      if (q === undefined || choice < 0 || choice >= q.choices.length) return;
      const correct = choice === q.correctIndex;
      setState({ ...s, score: s.score + (correct ? 1 : 0), answered: { choice, correct } });
    },
    [setState],
  );

  const next = useCallback((): void => {
    const s = stateRef.current;
    if (s.phase !== 'question' || s.answered === undefined) return;
    if (s.index + 1 < s.questions.length) {
      setState({ phase: 'question', index: s.index + 1, questions: s.questions, mode: s.mode, score: s.score });
    } else {
      finish(s.score, s.questions.length, s.mode);
    }
  }, [finish, setState]);

  const stop = useCallback((): void => {
    abortRef.current?.abort();
  }, []);

  const close = useCallback((): void => {
    runRef.current += 1;
    abortRef.current?.abort();
    clearTimer();
    inputRef.current.onClose();
  }, [clearTimer]);

  return {
    state,
    generationMode,
    elapsedSeconds,
    charsReceived,
    saveFailed,
    summary,
    select,
    next,
    stop,
    retry,
    close,
  };
}

