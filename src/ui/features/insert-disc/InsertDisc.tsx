import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { addFilesMeta, commitIngestion, createDisc } from '../../../core/disc';
import type { Disc } from '../../../core/disc';
import type { WorkerRequest, WorkerResponse } from '../../../workers';
import { IngestDisc } from '../../three/IngestDisc';
import { validateFileTypes, validateTotalSize } from './validation';
import styles from './insert-disc.module.css';

type Phase = 'form' | 'files' | 'reading' | 'ready';

const PERSISTENCE_ERROR = "Your disc couldn't be saved. Nothing was changed, so please try again.";

/** Progress as a whole-number percentage. */
export const toPercent = (fraction: number): number => Math.round(fraction * 100);

export function InsertDisc({ onDiscsChanged }: { onDiscsChanged?: () => void } = {}) {
  const [phase, setPhase] = useState<Phase>('form');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [formErrors, setFormErrors] = useState<{ name?: string; subject?: string; general?: string }>({});
  const [disc, setDisc] = useState<Disc | null>(null);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [runErrors, setRunErrors] = useState<string[]>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [fraction, setFraction] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  // True once the disc has settled in the drive (after its slide animation, or at once when it cannot animate).
  const [settled, setSettled] = useState(false);
  const onSettled = useCallback(() => setSettled(true), []);
  const workerRef = useRef<Worker | null>(null);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  function stopWorker(): void {
    workerRef.current?.terminate();
    workerRef.current = null;
  }

  async function onCreate(event: FormEvent): Promise<void> {
    event.preventDefault();
    const errors: typeof formErrors = {};
    if (name.trim() === '') errors.name = 'Please enter a disc name.';
    if (subject.trim() === '') errors.subject = 'Please enter a subject.';
    setFormErrors(errors);
    if (errors.name || errors.subject) return;
    try {
      setDisc(await createDisc(name, subject));
      onDiscsChanged?.();
      setPhase('files');
    } catch {
      setFormErrors({ general: "The disc couldn't be created. Please try again." });
    }
  }

  function onPick(event: ChangeEvent<HTMLInputElement>): void {
    const input = event.target;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    if (!disc || picked.length === 0) return;

    const { accepted, errors } = validateFileTypes(picked);
    const size = validateTotalSize(disc.totalSize, accepted);
    if (!size.ok && size.error) errors.push(size.error);
    setFileErrors(errors);
    if (accepted.length === 0 || !size.ok) return;
    startIngestion(disc, accepted);
  }

  function startIngestion(target: Disc, files: File[]): void {
    stopWorker();
    setRunErrors([]);
    setFatalError(null);
    setNotice(null);
    setFraction(0);
    setSettled(false);
    setPhase('reading');

    const failed = new Set<string>();
    const worker = new Worker(new URL('../../../workers/index.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'progress':
          setFraction(msg.fraction);
          break;
        case 'file-error':
          failed.add(msg.fileName);
          setRunErrors((prev) => [...prev, msg.message]);
          break;
        case 'fatal-error':
          stopWorker();
          setFatalError(msg.message);
          setPhase('files');
          break;
        case 'cancelled':
          // Partial results are dropped; nothing is committed.
          stopWorker();
          setNotice('Reading was cancelled. Nothing was saved.');
          setPhase('files');
          break;
        case 'done':
          stopWorker();
          void persist(target, files.filter((f) => !failed.has(f.name)), msg);
          break;
      }
    };
    worker.onerror = () => {
      stopWorker();
      setFatalError('Something went wrong while reading your files. Please try again.');
      setPhase('files');
    };
    const request: WorkerRequest = { type: 'ingest', discId: target.id, files };
    worker.postMessage(request);
  }

  async function persist(
    target: Disc,
    okFiles: File[],
    result: Extract<WorkerResponse, { type: 'done' }>,
  ): Promise<void> {
    try {
      await addFilesMeta(
        target.id,
        okFiles.map((f) => ({ name: f.name, size: f.size })),
      );
      await commitIngestion(target.id, result.chunks, result.index);
      const added = okFiles.reduce((sum, f) => sum + f.size, 0);
      setDisc({
        ...target,
        files: [...target.files, ...okFiles.map((f) => ({ name: f.name, size: f.size }))],
        totalSize: target.totalSize + added,
      });
      setFraction(1);
      setPhase('ready');
      onDiscsChanged?.();
    } catch {
      setFatalError(PERSISTENCE_ERROR);
      setPhase('files');
    }
  }

  function onCancel(): void {
    const request: WorkerRequest = { type: 'cancel' };
    workerRef.current?.postMessage(request);
  }

  function addMore(): void {
    setFileErrors([]);
    setRunErrors([]);
    setFatalError(null);
    setNotice(null);
    setPhase('files');
  }

  const percent = toPercent(fraction);
  const errorList = [...fileErrors, ...runErrors, ...(fatalError ? [fatalError] : [])];

  return (
    <div className={styles.root}>
      {phase === 'form' && (
        <form onSubmit={(e) => void onCreate(e)} noValidate className={styles.form}>
          <label className={styles.field}>
            Disc name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={formErrors.name ? true : undefined}
              aria-describedby={formErrors.name ? 'disc-name-error' : undefined}
            />
          </label>
          {formErrors.name && (
            <p id="disc-name-error" role="alert" className={styles.error}>
              {formErrors.name}
            </p>
          )}
          <label className={styles.field}>
            Subject
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              aria-invalid={formErrors.subject ? true : undefined}
              aria-describedby={formErrors.subject ? 'disc-subject-error' : undefined}
            />
          </label>
          {formErrors.subject && (
            <p id="disc-subject-error" role="alert" className={styles.error}>
              {formErrors.subject}
            </p>
          )}
          {formErrors.general && (
            <p role="alert" className={styles.error}>
              {formErrors.general}
            </p>
          )}
          <button type="submit" className={styles.button}>
            Create disc
          </button>
        </form>
      )}

      {phase === 'files' && disc && (
        <div className={styles.form}>
          <p>
            Disc <strong>{disc.name}</strong> ({disc.subject}) is ready for files.
          </p>
          <label className={styles.field}>
            Add files (.pdf, .md, .txt)
            <input type="file" multiple accept=".pdf,.md,.txt" onChange={onPick} />
          </label>
          {notice && <p role="status">{notice}</p>}
        </div>
      )}

      {(phase === 'reading' || phase === 'ready') && (
        <div className={styles.form}>
          <IngestDisc progress={fraction} ready={phase === 'ready'} onSettled={onSettled} />
          {phase === 'reading' ? (
            <>
              <p role="status" aria-live="polite">
                Reading disc… {percent}%
              </p>
              <progress value={percent} max={100} aria-label="Reading progress" />
              <button type="button" className={styles.button} onClick={onCancel}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <p role="status" className={styles.success}>
                {settled ? 'Disc ready' : `Reading disc… ${percent}%`}
              </p>
              <button type="button" className={styles.button} onClick={addMore}>
                Add more files
              </button>
            </>
          )}
        </div>
      )}
      {errorList.length > 0 && (
        <ul role="alert" className={styles.errors}>
          {errorList.map((message, i) => (
            <li key={i} className={styles.error}>
              {message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
