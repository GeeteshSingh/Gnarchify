import { useEffect, useRef, useState } from 'react';

/**
 * Shared motion + loading primitives (GNAR-64). Durations mirror the generated duration
 * tokens in design-system/tokens.json; keep them in sync (motion.test.mjs asserts the
 * ranges the design brief requires). Components read the CSS custom properties for the
 * actual animation so `prefers-reduced-motion` collapses everything to instant.
 */
export const MOTION = {
  press: 120,
  /** Route content entrance: 4–6px rise over 180–220ms. Uses duration.standard. */
  entry: 180,
  selection: 180,
  move: 240,
  spinnerDelay: 150,
} as const;

/** True while the user asks the OS to reduce motion. Safe where matchMedia is absent. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

/**
 * Defers a loading affordance (spinner/skeleton) until `active` has been true for `delayMs`.
 * A fast operation resolves before the timer fires, so nothing flashes; a genuinely slow one
 * shows the affordance after the delay, never before. Returns false the instant `active`
 * clears, so content is never masked once the wait is over.
 */
export function useDeferredFlag(active: boolean, delayMs: number = MOTION.spinnerDelay): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) { setShown(false); return; }
    const timer = setTimeout(() => setShown(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);
  return shown;
}

export type SingleFlight = {
  readonly busy: boolean;
  run<T>(task: () => Promise<T>): Promise<{ started: false } | { started: true; value: T }>;
};

/**
 * One-at-a-time guard for async operations. A second call while the first is in flight is
 * a no-op (`started: false`), so five rapid clicks fire exactly one request. The caller keeps
 * the control disabled meanwhile, but the guard is the correctness backstop.
 */
export function createSingleFlight(): SingleFlight {
  let inFlight = false;
  return {
    get busy() { return inFlight; },
    async run<T>(task: () => Promise<T>) {
      if (inFlight) return { started: false } as const;
      inFlight = true;
      try {
        return { started: true, value: await task() } as const;
      } finally {
        inFlight = false;
      }
    },
  };
}

/** Replays a CSS animation class on a stable element whenever `key` changes, without
 * remounting its children, so route content animates in but keeps its state and focus. */
export function useReplayAnimation(key: unknown, className: string): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove(className);
    if (reduced) return;
    // Force a reflow so re-adding the class restarts the keyframe rather than being ignored.
    void el.offsetWidth;
    el.classList.add(className);
  }, [key, className, reduced]);
  return ref;
}
