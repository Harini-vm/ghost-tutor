import { useState } from 'react';
import type { Disc } from '../../../core/disc';
import { DEMO_LOAD_ERROR, fetchDemoFile, insertDemoDisc, runIngestInWorker } from './demo-disc';
import styles from './insert-disc.module.css';

export const DEMO_BUTTON_LABEL = 'Load demo disc';

/** One-click demo: ingests the bundled biology notes so a first-time user can ask a question at once. */
export function DemoDiscButton({ onLoaded }: { onLoaded: (disc: Disc) => void }) {
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = percent !== null;

  async function onClick(): Promise<void> {
    setError(null);
    setPercent(0);
    try {
      const disc = await insertDemoDisc(await fetchDemoFile(), runIngestInWorker, (fraction) =>
        setPercent(Math.round(fraction * 100)),
      );
      onLoaded(disc);
    } catch {
      setError(DEMO_LOAD_ERROR);
    } finally {
      setPercent(null);
    }
  }

  return (
    <div className={styles.demo}>
      <button type="button" className={styles.button} disabled={loading} onClick={() => void onClick()}>
        {DEMO_BUTTON_LABEL}
      </button>
      {loading && (
        <p role="status" aria-live="polite">
          Reading demo disc… {percent}%
        </p>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
