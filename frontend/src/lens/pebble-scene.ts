/** Pebble scene: the Lens companion's shader on hardware, Canvas 2D fallback everywhere else. */

import { createProgram, glFlags, isSoftwareGl } from '../flume/gl.ts';
import type { BackendInfo } from '../flume/gl.ts';
import { FULLSCREEN_VS } from '../flume/mech-shader.ts';
import { SceneBase } from '../flume/scene-base.ts';
import { PEBBLE_FRAG } from './pebble-shader.ts';
import { drawPebble2D } from './pebble2d.ts';
import { pebbleLook } from './pebble-state.ts';
import type { PebbleState } from './pebble-state.ts';

export type PebbleFrame = {
  cssWidth: number;
  cssHeight: number;
  dark: boolean;
  time: number;
  state: PebbleState;
};

export class PebbleScene extends SceneBase<PebbleFrame> {
  constructor(host: HTMLElement, onChange: (info: BackendInfo) => void) {
    super(host, onChange);
    this.init();
  }

  protected mountWebGl(): boolean {
    const canvas = this.makeCanvas('fl-pebble__canvas');
    this.canvas = canvas;
    const program = createProgram(canvas, FULLSCREEN_VS, PEBBLE_FRAG);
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

  draw(frame: PebbleFrame): void {
    this.frame = frame;
    if (this.disposed) return;
    const look = pebbleLook(frame.state);
    if (this.info.backend === 'webgl' && this.program && this.canvas) {
      const prog = this.program;
      const gl = prog.gl;
      if (gl.isContextLost()) {
        this.use2d('context-lost');
        return;
      }
      try {
        const { width, height } = this.applyBackingStore(this.canvas, frame.cssWidth, frame.cssHeight, 420_000);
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
        set('uState', look.state);
        set('uEye', look.eye);
        set('uAspect', look.aspect);
        set('uLook', look.look);
        set('uLean', look.lean);
        set('uLift', look.lift);
        set('uTarget', [0.02, 0.56, 0]);
        set('uDist', 3.0);
        set('uFov', 2.0);
        this.commitWebGlFrame(frame, () => prog.draw());
      } catch {
        this.use2d('draw-failed');
      }
      return;
    }
    if (this.ctx2d && this.canvas) {
      const { width, height } = this.applyBackingStore(this.canvas, frame.cssWidth, frame.cssHeight, 420_000);
      drawPebble2D(this.ctx2d, { width, height, dark: frame.dark, look, time: frame.time });
    }
  }
}
