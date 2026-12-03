import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Chunk } from '../../../core/ingest';
import type { LlmBackend } from '../../../core/llm';
import { findTermOffsets, GHOST_TIMEOUT_SECONDS, QUIZ_SIZE, scoreMessage } from '../../../core/quiz';
import type { Question } from '../../../core/quiz';
import type { BM25Index } from '../../../core/retrieve';
import { usePrefersReducedMotion } from '../../desktop/use-prefers-reduced-motion';
import { GhostMascot } from '../../three/GhostMascot';
import { SILENT_SECONDS, SWIRL_SECONDS } from '../../three/scene-motion';
import type { GhostMood } from '../../three/scene-motion';
import styles from './quiz.module.css';
import { useQuizSession } from './use-quiz-session';

export interface QuizScreenProps {
  discId: string;
  chunks: Chunk[];
  index: BM25Index | undefined;
  fullGhostReady: boolean;
  backend?: LlmBackend;
  onClose: () => void;
}

const MSG_TOO_FEW_NOTES = 'This disc has no notes to quiz yet. Add a file to the disc and try again.';
const MSG_EMPTY = 'The spirits cannot find enough in these notes to ask a question. Add more notes to the disc and try again.';
const MSG_LOAD_ERROR = "The quiz couldn't load your notes. Close this window and reopen the disc to try again.";
const MSG_SAVE_FAILED = 'Your score could not be saved. Free some storage space and take the quiz again.';

/** Renders `sentence` with the answer term wrapped in <strong>, located by the same function that blanked it. */
function emphasise(sentence: string, term: string): ReactNode {
  const spans = findTermOffsets(sentence, term);
  if (spans.length === 0) return sentence;
  const parts: ReactNode[] = [];
  let at = 0;
  spans.forEach((span, i) => {
    if (span.start > at) parts.push(sentence.slice(at, span.start));
    parts.push(<strong key={i}>{sentence.slice(span.start, span.end)}</strong>);
    at = span.end;
  });
  if (at < sentence.length) parts.push(sentence.slice(at));
  return parts.map((p, i) => <Fragment key={i}>{p}</Fragment>);
}

export default function QuizScreen(props: QuizScreenProps): ReactElement {
  const session = useQuizSession(props);
  const { state, close } = session;
  const uid = useId();
  const stemRef = useRef<HTMLHeadingElement>(null);
  const endRef = useRef<HTMLHeadingElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const loadingRef = useRef<HTMLHeadingElement>(null);
  const questionIndex = state.phase === 'question' ? state.index : -1;
  const answeredNow = state.phase === 'question' && state.answered !== undefined;
  const choiceCount = state.phase === 'question' ? (state.questions[state.index]?.choices.length ?? 0) : 0;
  const { select } = session;
  const reduced = usePrefersReducedMotion();
  const feedback: 'right' | 'wrong' | undefined =
    state.phase === 'question' && state.answered !== undefined ? (state.answered.correct ? 'right' : 'wrong') : undefined;
  const pulseKey = feedback === undefined ? '' : `${questionIndex}:${feedback}`;
  const [spentKey, setSpentKey] = useState('');

  // A wrong answer briefly silences the ghost; a right one makes it swirl. Timings come from scene-motion.
  useEffect(() => {
    if (pulseKey === '' || reduced) return;
    const ms = (feedback === 'right' ? SWIRL_SECONDS : SILENT_SECONDS) * 1000;
    const timer = setTimeout(() => setSpentKey(pulseKey), ms);
    return () => clearTimeout(timer);
  }, [pulseKey, feedback, reduced]);

  const pulse: GhostMood | undefined =
    pulseKey === '' || pulseKey === spentKey ? undefined : feedback === 'right' ? 'answering' : 'silent';

  // Without motion the mascot stays on its still idle frame.
  const mood: GhostMood = reduced ? 'idle' : (pulse ?? (state.phase === 'loading' && session.generationMode === 'ghost' ? 'answering' : 'idle'));  const mascot = (
    <div className={styles.mascot}>
      <GhostMascot mood={mood} />
    </div>
  );

  // Focus the prompt whenever a question screen mounts, including question 1.
  useEffect(() => {
    if (questionIndex >= 0) stemRef.current?.focus();
  }, [questionIndex]);

  // After an answer, move focus to Next / See score so it is reachable on short screens and Enter advances.
  useEffect(() => {
    const el = nextRef.current;
    if (!answeredNow || el === null) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest' });
  }, [answeredNow, questionIndex]);

  // Give the loading screen a focus target so keyboard users are not left on <body>.
  const loadingShown = state.phase === 'loading';
  useEffect(() => {
    if (loadingShown) loadingRef.current?.focus();
  }, [loadingShown]);

  const endShown = state.phase === 'end';
  useEffect(() => {
    if (endShown) endRef.current?.focus();
  }, [endShown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (questionIndex >= 0 && !answeredNow && e.key >= '1' && e.key <= '9') {
        const n = Number(e.key) - 1;
        if (n < choiceCount) {
          e.preventDefault();
          select(n);
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close, select, questionIndex, answeredNow, choiceCount]);

  const closeButton = (
    <button type="button" className={styles.button} onClick={close}>
      Close
    </button>
  );

  const status = (mode: string): ReactElement => (
    <p className={styles.status}>{mode === 'ghost' ? 'Full ghost' : 'Whisper mode'}</p>
  );

  if (state.phase === 'loading') {
    return (
      <section className={styles.root} aria-label="Pop Quiz">
        <div className={styles.content}>
          {mascot}
          <div role="status">
            <h2 ref={loadingRef} tabIndex={-1} className={styles.heading}>
              The ghost is writing your quiz…
            </h2>
          </div>
          {session.generationMode === 'ghost' && (
            <div className={styles.row}>
              <button type="button" className={styles.button} onClick={session.stop}>
                Stop
              </button>
              <span className={styles.progress}>
                {Math.min(session.elapsedSeconds, GHOST_TIMEOUT_SECONDS)} / {GHOST_TIMEOUT_SECONDS} s ·{' '}
                {session.charsReceived} chars
              </span>
            </div>
          )}
          {closeButton}
        </div>
      </section>
    );
  }

  if (state.phase === 'tooFewNotes' || state.phase === 'empty' || state.phase === 'loadError') {
    const text =
      state.phase === 'tooFewNotes' ? MSG_TOO_FEW_NOTES : state.phase === 'empty' ? MSG_EMPTY : MSG_LOAD_ERROR;
    return (
      <section className={styles.root} aria-label="Pop Quiz">
        <div className={styles.content}>
          <p role="alert" className={styles.message}>
            {text}
          </p>
          {closeButton}
        </div>
      </section>
    );
  }

  if (state.phase === 'end') {
    const { summary } = session;
    const earlier = summary === undefined ? 0 : Math.max(0, summary.attempts - (session.saveFailed ? 0 : 1));
    return (
      <section className={styles.root} aria-label="Pop Quiz results">
        <div className={styles.content}>
          <h2 ref={endRef} tabIndex={-1} className={styles.heading}>
            {state.score}/{state.total} — {scoreMessage(state.score, state.total)}
          </h2>
          {status(state.mode)}
          {summary?.best !== undefined && (
            <p className={styles.message}>
              Best score: {summary.best.score}/{summary.best.total}. Earlier attempts: {earlier}.
            </p>
          )}
          {session.saveFailed && (
            <p role="alert" className={styles.error}>
              {MSG_SAVE_FAILED}
            </p>
          )}
          <div className={styles.row}>
            <button type="button" className={styles.button} onClick={session.retry}>
              Retry
            </button>
            {closeButton}
          </div>
        </div>
      </section>
    );
  }

  const question: Question | undefined = state.questions[state.index];
  if (question === undefined) {
    return (
      <section className={styles.root} aria-label="Pop Quiz">
        <div className={styles.content}>
          <p role="alert" className={styles.message}>
            {MSG_LOAD_ERROR}
          </p>
          {closeButton}
        </div>
      </section>
    );
  }

  const total = state.questions.length;
  const { answered } = state;
  const isLast = state.index + 1 === total;
  const key = question.choices[question.correctIndex] ?? '';
  const instructionId = `${uid}-instruction`;
  const stemId = `${uid}-stem`;

  return (
    <section className={styles.root} aria-label="Pop Quiz">
      <header className={styles.header}>
        <div className={styles.meta}>
          {mascot}
          <span className={styles.progress}>
            Question {state.index + 1} of {total}
          </span>
          {status(state.mode)}
          <span className={styles.chip}>
            {question.citation.fileName} · p. {question.citation.pageNumber}
          </span>
        </div>
        {total < QUIZ_SIZE && state.index === 0 && (
          <p className={styles.note}>This disc has material for {total} questions.</p>
        )}
        {question.section !== undefined && <p className={styles.note}>From: {question.section}</p>}
        <p id={instructionId} className={styles.instruction}>
          Fill in the blank:
        </p>
        <h2 id={stemId} ref={stemRef} tabIndex={-1} className={styles.stem}>
          {question.prompt}
        </h2>
      </header>
      <div className={styles.content}>
        <div role="radiogroup" aria-labelledby={`${instructionId} ${stemId}`} className={styles.choices}>
          {question.choices.map((choice, i) => {
            const picked = answered?.choice === i;
            const isKey = i === question.correctIndex;
            const cls = [
              styles.choice,
              answered !== undefined && isKey ? styles.choiceCorrect : '',
              picked && !answered.correct ? styles.choiceWrong : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={picked}
                aria-disabled={answered !== undefined}
                className={cls}
                onClick={() => session.select(i)}
              >
                <span className={styles.number}>{i + 1}.</span> {choice}
                {answered !== undefined && isKey && <span className={styles.tag}> (correct answer)</span>}
                {picked && !answered.correct && <span className={styles.tag}> (your answer)</span>}
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className={styles.feedback}>
          {answered !== undefined && (
            <>
              <p className={answered.correct ? styles.correct : styles.error}>
                {answered.correct ? 'Correct' : 'Wrong'}
                {!answered.correct && <> — the answer is “{key}”.</>}
              </p>
              <p className={styles.source}>{emphasise(question.sourceSentence, key)}</p>
            </>
          )}
        </div>
        {answered !== undefined && (
          <div className={styles.row}>
            <button ref={nextRef} type="button" className={styles.button} onClick={session.next}>
              {isLast ? 'See score' : 'Next'}
            </button>
            {closeButton}
          </div>
        )}
        {answered === undefined && <div className={styles.row}>{closeButton}</div>}
      </div>
    </section>
  );
}
