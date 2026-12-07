import { useEffect, useRef, useState } from 'react';
import { retryDelayMs } from './freshness';

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T };

export function useObservation<T>(key: string, load: (signal: AbortSignal) => Promise<T>, active = true): { result: Loaded<T>; retry: () => void } {
  const [result, setResult] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const failures = useRef(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let live = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // Keep a failed result on screen while a background re-attempt runs; never flash "loading".
    setResult(current => (current.status === 'error' ? current : { status: 'loading' }));
    load(controller.signal)
      .then(data => {
        if (!live) return;
        failures.current = 0;
        setResult({ status: 'ready', data });
      })
      .catch(error => {
        if (!live) return;
        setResult({ status: 'error', error });
        const delay = retryDelayMs(failures.current);
        failures.current += 1;
        retryTimer = setTimeout(() => setAttempt(n => n + 1), delay);
      })
      .finally(() => clearTimeout(timeout));
    return () => { live = false; clearTimeout(timeout); if (retryTimer) clearTimeout(retryTimer); controller.abort(); };
  }, [key, attempt, active]);
  return { result, retry: () => { failures.current = 0; setAttempt(n => n + 1); } };
}
