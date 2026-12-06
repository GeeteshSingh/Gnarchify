import { useEffect, useState } from 'react';

export type Loaded<T> = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; data: T };

export function useObservation<T>(key: string, load: (signal: AbortSignal) => Promise<T>, active = true): { result: Loaded<T>; retry: () => void } {
  const [result, setResult] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let live = true;
    setResult({ status: 'loading' });
    load(controller.signal)
      .then(data => { if (live) setResult({ status: 'ready', data }); })
      .catch(error => { if (live) setResult({ status: 'error', error }); })
      .finally(() => clearTimeout(timeout));
    return () => { live = false; clearTimeout(timeout); controller.abort(); };
  }, [key, attempt, active]);
  return { result, retry: () => setAttempt(n => n + 1) };
}
