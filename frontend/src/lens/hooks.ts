import { useEffect, useRef, useState } from 'react';

/** True when the Flume surface is showing the dark (Nightwater) appearance. Follows both the
 * explicit `data-theme` switch and the OS colour-scheme preference. */
export function useDarkTheme(): boolean {
  const read = () => {
    if (typeof document === 'undefined') return false;
    const explicit = document.documentElement.dataset.theme;
    if (explicit === 'dark') return true;
    if (explicit === 'light') return false;
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const [dark, setDark] = useState<boolean>(read);
  useEffect(() => {
    const sync = () => setDark(read());
    sync();
    const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
    mq?.addEventListener('change', sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      mq?.removeEventListener('change', sync);
      observer.disconnect();
    };
  }, []);
  return dark;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return reduced;
}

const STATIC_FLAG = () => {
  try {
    return new URLSearchParams(location.search).get('flumeStatic') === '1';
  } catch {
    return false;
  }
};

/** `?flumeStatic=1` holds the scenes on one frame (used by the evidence harness when the WebGL
 * path is forced under software rendering). Reduced motion holds them too. */
export function useStaticScene(reduced: boolean): boolean {
  const [flag, setFlag] = useState<boolean>(STATIC_FLAG);
  useEffect(() => { setFlag(STATIC_FLAG()); }, []);
  return reduced || flag;
}

export function useElementSize<T extends HTMLElement>(ref: React.RefObject<T | null>) {
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize(prev => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Viewport width bucket that drives the Flume layouts, mirroring the stylesheet breakpoints:
 * mobile below 640 px, tablet 640–1099 px, desktop from 1100 px. */
export type FlumeLayout = 'desktop' | 'tablet' | 'mobile';

export function layoutFromWidth(width: number): FlumeLayout {
  if (width < 640) return 'mobile';
  if (width < 1100) return 'tablet';
  return 'desktop';
}

export function useFlumeLayout(): FlumeLayout {
  const read = () => layoutFromWidth(typeof window === 'undefined' ? 1440 : window.innerWidth);
  const [layout, setLayout] = useState<FlumeLayout>(read);
  useEffect(() => {
    const sync = () => setLayout(read());
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);
  return layout;
}

export function useInView<T extends HTMLElement>(ref: React.RefObject<T | null>): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) setInView(entry.isIntersecting);
    }, { threshold: 0.02 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return inView;
}
