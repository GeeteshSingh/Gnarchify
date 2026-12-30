import { useCallback, useEffect, useRef, useState } from 'react';
import { StageScene } from './stage-scene.ts';
import { cameraFor, labelPositions, railAnchor } from './projection.ts';
import { useDarkTheme, useElementSize, useInView, useReducedMotion, useStaticScene } from '../lens/hooks.ts';
import type { FlumeLayout } from '../lens/hooks.ts';
import type { BackendInfo } from './gl.ts';

export type StageLabel = { name: string; state?: string };

export type MechanismStageProps = {
  /** Five mechanism states: 0 working · 1 degraded · 2 failed · 3 inactive. */
  states: number[];
  selected: number | null;
  onSelect?: (index: number) => void;
  layout: FlumeLayout;
  /** Mobile pager: draw a single mechanism (index) instead of the whole line. */
  focus?: number | null;
  labels?: StageLabel[];
  interactive?: boolean;
  /** Announce changes to assistive tech (the landing owns the Lumen live region). */
  className?: string;
};

const FALLBACK_XS = [0.236, 0.374, 0.512, 0.65, 0.788];

/** The five-mechanism stage: a WebGL shader on capable hardware, a Canvas 2D fallback
 * everywhere else. Rendering state lives here, so a backend switch keeps the last frame,
 * selection and clock intact and the scene never freezes. */
export function MechanismStage({ states, selected, onSelect, layout, focus = null, labels, interactive = true, className }: MechanismStageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<StageScene | null>(null);
  const dark = useDarkTheme();
  const reduced = useReducedMotion();
  const still = useStaticScene(reduced);
  const size = useElementSize(wrapRef);
  const inView = useInView(wrapRef);
  const [backend, setBackend] = useState<BackendInfo>({ backend: 'canvas2d', reason: 'no-webgl' });
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const timeRef = useRef(0.6);

  const live = useRef({ states, selected, dark, layout, focus, size });
  live.current = { states, selected, dark, layout, focus, size };

  const draw = useCallback(() => {
    const scene = sceneRef.current;
    const { width, height } = live.current.size;
    if (!scene || !width || !height) return;
    const aspect = width / height;
    const layoutNow = live.current.layout;
    const camera = cameraFor(layoutNow, live.current.focus);
    const xs = live.current.focus !== null ? FALLBACK_XS : labelPositions(layoutNow, aspect).map(p => p.x);
    const railY = railAnchor(layoutNow, aspect)?.y ?? 0.66;
    scene.draw({
      cssWidth: width,
      cssHeight: height,
      dark: live.current.dark,
      time: timeRef.current,
      states: live.current.states,
      camera,
      xs,
      railY,
      focus: live.current.focus,
      selected: live.current.selected,
    });
    if (!readyRef.current) {
      readyRef.current = true;
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__flumeStage = { size, layout, focus, selected };
  }, [size, layout, focus, selected]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const scene = new StageScene(mount, info => setBackend(info));
    sceneRef.current = scene;
    draw();
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw, states.join(','), selected, dark, layout, focus, size.width, size.height, ready]);

  useEffect(() => {
    if (still || !inView) return;
    let raf = 0;
    let last = 0;
    let started = 0;
    let timer = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!started) started = now;
      if (now - last < 80) return;
      last = now;
      timeRef.current += 0.0008 * Math.min(400, now - (last - 80)); // ~12 fps, same perceived flow speed
      draw();
    };
    // The flow starts after the first paint and load so the hero text is never blocked.
    const begin = () => { if (!raf) raf = requestAnimationFrame(loop); };
    if (document.readyState === 'complete') timer = window.setTimeout(begin, 350);
    else window.addEventListener('load', () => { timer = window.setTimeout(begin, 350); }, { once: true });
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [still, inView, draw]);

  const positions = layout !== 'mobile' && size.width > 0 && size.height > 0 ? labelPositions(layout, size.width / size.height) : [];

  return (
    <div
      ref={wrapRef}
      className={`fl-stage${className ? ` ${className}` : ''}`}
      data-stage-layout={layout}
      data-backend={backend.backend}
      data-backend-reason={backend.reason}
      data-ready={ready ? 'true' : 'false'}
      data-focus={focus === null ? '' : String(focus)}
    >
      <div ref={mountRef} className="fl-stage__mount" aria-hidden="true" />
      {!ready && (
        <div className="fl-stage__loading" role="status">
          <span className="fl-skeleton" aria-hidden="true" />
          <span className="fl-sr-only">Preparing the mechanism line…</span>
        </div>
      )}
      {interactive && onSelect && labels && layout !== 'mobile' && positions.length === 5 && (
        <div className="fl-stage__hits">
          {labels.map((label, i) => (
            <button
              key={`hit-${label.name}`}
              type="button"
              className="fl-hit"
              data-stage-index={i}
              data-selected={selected === i ? 'true' : 'false'}
              aria-label={`Inspect ${label.name}`}
              aria-pressed={selected === i}
              style={{ left: `${(positions[i].x * 100).toFixed(2)}%` }}
              onClick={() => onSelect(i)}
            />
          ))}
        </div>
      )}
      {labels && layout !== 'mobile' && positions.length === 5 && (
        <div className="fl-stage__labels">
          {labels.map((label, i) => {
            const p = positions[i];
            const isSelected = selected === i;
            const common = {
              className: 'fl-label',
              'data-selected': isSelected ? 'true' : 'false',
              'data-stage-index': i,
              'data-stage-state': label.state ?? 'unknown',
              style: { left: `${(p.x * 100).toFixed(2)}%`, top: `${(p.y * 100).toFixed(2)}%` },
            };
            const inner = (
              <>
                <span className="fl-label__name">{label.name}</span>
                <span className="fl-label__num">0{i + 1}</span>
              </>
            );
            return interactive ? (
              <button
                key={label.name}
                type="button"
                {...common}
                aria-pressed={isSelected}
                onClick={() => onSelect?.(i)}
              >
                {inner}
              </button>
            ) : (
              <span key={label.name} {...common}>{inner}</span>
            );
          })}
        </div>
      )}
    </div>
  );
}
