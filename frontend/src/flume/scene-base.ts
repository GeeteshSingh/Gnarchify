/** Canvas scenes with a renderer abstraction and functional fallback.
 *
 * Both scenes own their `<canvas>` element so a backend switch swaps in a fresh element (a
 * canvas that has handed out a WebGL context can never hand out a 2D context). Frame state
 * lives in the React component, never in a backend, so scenario, selection and the clock
 * survive a failure without a reset:
 *   WebGL (hardware)  →  Canvas 2D (software GL, no GL, shader failure, context loss, slow frame)
 * The fallback is redrawn from the last frame immediately and keeps animating and responding.
 */

import { glFlags } from './gl.ts';
import type { BackendInfo, GlProgram } from './gl.ts';


const MAX_DPR = 2;
const MAX_PIXELS = 820_000;
const SLOW_FIRST_FRAME_MS = 900;

function backingSize(cssWidth: number, cssHeight: number, cap = MAX_PIXELS) {
  const override = glFlags().maxPixels;
  if (override) cap = Math.min(cap, override);
  const dpr = Math.min(MAX_DPR, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const w = Math.max(1, Math.round(cssWidth * dpr));
  const h = Math.max(1, Math.round(cssHeight * dpr));
  const budgetScale = Math.min(1, Math.sqrt(cap / Math.max(1, w * h)));
  return { width: Math.max(1, Math.round(w * budgetScale)), height: Math.max(1, Math.round(h * budgetScale)) };
}

export abstract class SceneBase<F> {
  protected host: HTMLElement;
  protected onChange: (info: BackendInfo) => void;
  protected canvas: HTMLCanvasElement | null = null;
  protected program: GlProgram | null = null;
  protected ctx2d: CanvasRenderingContext2D | null = null;
  protected info: BackendInfo = { backend: 'canvas2d', reason: 'no-webgl' };
  protected frame: F | null = null;
  protected disposed = false;
  protected firstFrameMs: number | null = null;
  protected onLost: ((event: Event) => void) | null = null;

  constructor(host: HTMLElement, onChange: (info: BackendInfo) => void) {
    this.host = host;
    this.onChange = onChange;
  }

  get backendInfo(): BackendInfo {
    return this.info;
  }

  abstract draw(frame: F): void;
  protected abstract mountWebGl(): boolean;

  /** Mounts the WebGL canvas if the environment supports it, else the 2D canvas. */
  protected initReason: BackendInfo['reason'] = 'shader-failed';

  protected init(): void {
    const flags = glFlags();
    if (!flags.noGl) {
      try {
        if (this.mountWebGl()) return;
      } catch {
        this.cleanupCanvas();
      }
    }
    this.use2d(flags.noGl ? 'no-webgl' : this.initReason);
  }

  protected makeCanvas(className = 'fl-canvas'): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.className = className;
    canvas.setAttribute('aria-hidden', 'true');
    this.host.appendChild(canvas);
    return canvas;
  }

  protected cleanupCanvas(): void {
    if (this.canvas) {
      if (this.onLost) this.canvas.removeEventListener('webglcontextlost', this.onLost as EventListener);
      this.onLost = null;
      this.canvas.remove();
      this.canvas = null;
    }
    if (this.program) {
      this.program.dispose();
      this.program = null;
    }
    this.ctx2d = null;
  }

  protected use2d(reason: BackendInfo['reason']): void {
    if (this.disposed) return;
    this.cleanupCanvas();
    const canvas = this.makeCanvas();
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      this.info = { backend: 'canvas2d', reason: 'no-webgl' };
      this.onChange(this.info);
      return;
    }
    this.ctx2d = ctx;
    this.info = { backend: 'canvas2d', reason };
    const f = this.frame;
    if (f) this.draw(f);
    this.onChange(this.info);
  }

  protected applyBackingStore(canvas: HTMLCanvasElement, cssWidth: number, cssHeight: number, cap = MAX_PIXELS) {
    const { width, height } = backingSize(cssWidth, cssHeight, cap);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    return { width, height };
  }

  protected registerLoss(canvas: HTMLCanvasElement): void {
    this.onLost = (event: Event) => {
      event.preventDefault();
      this.use2d('context-lost');
    };
    canvas.addEventListener('webglcontextlost', this.onLost as EventListener, false);
  }

  /** Draws the first WebGL frame, records its cost and falls back when the device cannot
   * afford the shader (a forced WebGL run keeps the backend but still records the number). */
  protected commitWebGlFrame(frame: F, drawFn: () => void): void {
    const first = this.firstFrameMs === null;
    if (!first) {
      drawFn();
      return;
    }
    const gl = this.program?.gl;
    const t0 = performance.now();
    drawFn();
    try {
      gl?.finish();
    } catch {
      /* finish is a hint */
    }
    this.firstFrameMs = performance.now() - t0;
    if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__flumeFirstGlMs = Math.round(this.firstFrameMs);
    if (this.firstFrameMs > SLOW_FIRST_FRAME_MS && !glFlags().forceGl) {
      this.use2d('slow-fallback');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupCanvas();
    this.frame = null;
  }
}

