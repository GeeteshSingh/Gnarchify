/** Flume mechanism stage scene: WebGL shader on hardware, Canvas 2D fallback everywhere else.
 * Frame state lives in the React component, never in a backend, so scenario, selection and
 * the clock survive a failure without a reset. */

import { createProgram, glFlags, isSoftwareGl } from './gl.ts';
import type { BackendInfo } from './gl.ts';
import { FULLSCREEN_VS, MECH_FRAG } from './mech-shader.ts';
import { drawMechanisms2D } from './mechanisms2d.ts';
import { SceneBase } from './scene-base.ts';

export type Camera = { tx: number; ty: number; dist: number; fov: number };

export type StageFrame = {
  cssWidth: number;
  cssHeight: number;
  dark: boolean;
  time: number;
  states: number[];
  camera: Camera;
  xs: number[];
  railY: number;
  focus: number | null;
  selected: number | null;
};

export class StageScene extends SceneBase<StageFrame> {
  constructor(host: HTMLElement, onChange: (info: BackendInfo) => void) {
    super(host, onChange);
    this.init();
  }

  protected mountWebGl(): boolean {
    const canvas = this.makeCanvas();
    this.canvas = canvas;
    const program = createProgram(canvas, FULLSCREEN_VS, MECH_FRAG);
    if (!program) {
      this.initReason = 'shader-failed';
      return false;
    }
    const flags = glFlags();
    if (isSoftwareGl(program.gl) && !flags.forceGl) {
      program.dispose();
      this.initReason = 'software-rendering';
      return false;
    }
    this.program = program;
    this.info = { backend: 'webgl', reason: flags.forceGl ? 'forced-webgl' : 'webgl' };
    this.registerLoss(canvas);
    this.onChange(this.info);
    return true;
  }

  draw(frame: StageFrame): void {
    this.frame = frame;
    if (this.disposed) return;
    if (this.info.backend === 'webgl' && this.program && this.canvas) {
      const prog = this.program;
      const gl = prog.gl;
      if (gl.isContextLost()) {
        this.use2d('context-lost');
        return;
      }
      try {
        const { width, height } = this.applyBackingStore(this.canvas, frame.cssWidth, frame.cssHeight);
        gl.viewport(0, 0, width, height);
        gl.useProgram(prog.program);
        const set = (name: string, v: number | number[]) => {
          const loc = prog.loc(name);
          if (loc == null) return;
          if (Array.isArray(v)) {
            if (v.length === 2) gl.uniform2f(loc, v[0], v[1]);
            else if (v.length === 3) gl.uniform3f(loc, v[0], v[1], v[2]);
          } else gl.uniform1f(loc, v);
        };
        set('uRes', [width, height]);
        set('uDark', frame.dark ? 1 : 0);
        set('uTime', frame.time);
        set('uTarget', [frame.camera.tx, frame.camera.ty, 0]);
        set('uDist', frame.camera.dist);
        set('uFov', frame.camera.fov);
        for (let i = 0; i < 5; i++) set(`uS${i}`, frame.states[i] ?? 3);
        this.commitWebGlFrame(frame, () => prog.draw());
      } catch {
        this.use2d('draw-failed');
      }
      return;
    }
    if (this.ctx2d && this.canvas) {
      const { width, height } = this.applyBackingStore(this.canvas, frame.cssWidth, frame.cssHeight);
      const t0 = performance.now();
      if (typeof window !== 'undefined') {
        const w = window as unknown as Record<string, unknown>;
        w.__flumeDraw2D = { width, height, xs: frame.xs, railY: frame.railY };
      }
      drawMechanisms2D(this.ctx2d, {
        width, height,
        dark: frame.dark,
        time: frame.time,
        states: frame.states,
        xs: frame.xs,
        railY: frame.railY,
        focus: frame.focus,
        selected: frame.selected,
      });
      if (typeof window !== 'undefined') {
        const w = window as unknown as Record<string, unknown>;
        w.__flumePaintMs = Math.round((performance.now() - t0) * 100) / 100;
      }
    }
  }
}

