import { useCallback, useEffect, useRef, useState } from 'react';
import type { Disc } from '../../../core/disc';
import { DEMO_LOAD_ERROR, fetchDemoFile, insertDemoDisc, runIngestInWorker } from './demo-disc';

export interface DemoDiscState {
  /** Whole-number progress while loading, or null when idle. */
  percent: number | null;
  error: string | null;
  /** Loads the bundled demo disc. Does nothing if a load is already running. */
  load: () => Promise<void>;
}

/**
 * Loads the demo disc and reports progress. Lives above the button so other screens, such as the
 * welcome screen's "Try the demo disc", can start the same load.
 */
export function useDemoDisc(onLoaded: (disc: Disc) => void): DemoDiscState {
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const onLoadedLatest = useRef(onLoaded);

  useEffect(() => {
    onLoadedLatest.current = onLoaded;
  }, [onLoaded]);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setPercent(0);
    try {
      const disc = await insertDemoDisc(await fetchDemoFile(), runIngestInWorker, (fraction) =>
        setPercent(Math.round(fraction * 100)),
      );
      onLoadedLatest.current(disc);
    } catch {
      setError(DEMO_LOAD_ERROR);
    } finally {
      busy.current = false;
      setPercent(null);
    }
  }, []);

  return { percent, error, load };
}
