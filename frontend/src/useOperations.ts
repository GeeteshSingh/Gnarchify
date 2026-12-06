import { useEffect, useState } from 'react';
import { loadOperations } from './operations';
import type { Operations } from './operations';
import type { Loaded } from './useObservation';

/**
 * Quiet sequential poll: one request pair in flight at a time, scheduled only after the
 * previous answer settles (never a pile-up). A hidden tab aborts nothing into the void —
 * the in-flight read is cancelled and the timer stops until the tab is visible again.
 */
export function useOperations(intervalMs = 3000): {
  result: Loaded<Operations>;
  updatedAt: number | null;
  paused: boolean;
  retry: () => void;
} {
  const [result, setResult] = useState<Loaded<Operations>>({ status: 'loading' });
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let hidden = typeof document !== 'undefined' && document.hidden;

    function schedule() {
      if (cancelled) return;
      if (hidden) { setPaused(true); return; }
      setPaused(false);
      timer = setTimeout(run, intervalMs);
    }

    async function run() {
      if (cancelled || hidden) return;
      controller = new AbortController();
      try {
        const data = await loadOperations(controller.signal);
        if (cancelled) return;
        setResult({ status: 'ready', data });
        setUpdatedAt(Date.now());
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setResult({ status: 'error', error });
      } finally {
        schedule();
      }
    }

    function onVisibility() {
      hidden = document.hidden;
      if (hidden) {
        if (timer) { clearTimeout(timer); timer = null; }
        controller?.abort();
        setPaused(true);
      } else {
        void run();
      }
    }

    document.addEventListener('visibilitychange', onVisibility);
    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [intervalMs, tick]);

  return { result, updatedAt, paused, retry: () => setTick(n => n + 1) };
}
