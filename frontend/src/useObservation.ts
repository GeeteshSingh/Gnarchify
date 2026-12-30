import { useEffect, useRef, useState } from 'react';
import { retryDelayMs } from './freshness';

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T };

export function useObservation<T>(key: string, load: (signal: AbortSignal) => Promise<T>, active = true, refreshMs = 0): { result: Loaded<T>; retry: () => void; busy: boolean } {
  const [result, setResult] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const failures = useRef(0);
  // True while a load is in flight. `retry` ignores clicks during that window, so five fast
  // clicks on a Retry button start exactly one new attempt instead of stacking aborted ones.
  const inFlight = useRef(false);
  // Set synchronously by the retry handler so a burst of clicks collapses to one attempt even
  // before React has run the effect (useEffect runs after paint).
  const retryQueued = useRef(false);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let live = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    // Keep a failed result on screen while a background re-attempt runs; never flash "loading".
    // A periodic refresh keeps the previous reading on screen instead of blanking it every tick.
    setResult(current => (current.status === 'error' || current.status === 'ready' ? current : { status: 'loading' }));
    inFlight.current = true; setBusy(true);
    load(controller.signal)
      .then(data => {
        if (!live) return;
        failures.current = 0;
        setResult({ status: 'ready', data });
        if (refreshMs > 0) refreshTimer = setTimeout(() => setAttempt(n => n + 1), refreshMs);
      })
      .catch(error => {
        if (!live) return;
        setResult({ status: 'error', error });
        const delay = retryDelayMs(failures.current);
        failures.current += 1;
        retryTimer = setTimeout(() => setAttempt(n => n + 1), delay);
      })
      .finally(() => { inFlight.current = false; retryQueued.current = false; setBusy(false); clearTimeout(timeout); });
    return () => { live = false; inFlight.current = false; retryQueued.current = false; setBusy(false); clearTimeout(timeout); if (retryTimer) clearTimeout(retryTimer); if (refreshTimer) clearTimeout(refreshTimer); controller.abort(); };
  }, [key, attempt, active, refreshMs]);
  return { result, busy, retry: () => { if (inFlight.current || retryQueued.current) return; retryQueued.current = true; failures.current = 0; setAttempt(n => n + 1); } };
}
