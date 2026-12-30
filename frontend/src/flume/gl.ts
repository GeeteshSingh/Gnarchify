/** Renderer capability and WebGL program helpers shared by the mechanism stage and Pebble.
 * No framework, no 3D library: one fullscreen triangle and a fragment shader.
 */

export type Backend = 'webgl' | 'canvas2d';

export type BackendInfo = {
  backend: Backend;
  reason:
    | 'webgl'
    | 'forced-webgl'
    | 'software-rendering'
    | 'no-webgl'
    | 'shader-failed'
    | 'context-lost'
    | 'draw-failed'
    | 'slow-fallback';
};

export type GlFlags = { noGl: boolean; forceGl: boolean; maxPixels: number | null };
let lastFlags: GlFlags = { noGl: false, forceGl: false, maxPixels: null };

/** Test hooks, read once from the URL: `?nogl=1` forces the Canvas 2D fallback; `?flumeForceGl=1`
 * keeps the WebGL path even under software rendering (used by the evidence harness); `?flumeStatic=1`
 * draws one frame with no animation. */
export function readGlFlags(search: string): GlFlags {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { noGl: false, forceGl: false, maxPixels: null };
  }
  const pixels = Number(params.get('flumePixels'));
  lastFlags = {
    noGl: params.get('nogl') === '1',
    forceGl: params.get('flumeForceGl') === '1',
    maxPixels: Number.isFinite(pixels) && pixels >= 2000 && pixels <= 4_000_000 ? Math.round(pixels) : null,
  };
  return lastFlags;
}

let flagsRead = false;
export function glFlags(): GlFlags {
  if (!flagsRead && typeof location !== 'undefined') {
    flagsRead = true;
    readGlFlags(location.search);
  }
  return lastFlags;
}

export function createGlContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  try {
    const options: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' };
    return (canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options)) as WebGLRenderingContext | null;
  } catch {
    return null;
  }
}

/** True when the WebGL context is a CPU rasteriser (SwiftShader, llvmpipe, …). */
export function isSoftwareGl(gl: WebGLRenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(name);
  } catch {
    return false;
  }
}

export type GlProgram = {
  gl: WebGLRenderingContext;
  program: WebGLProgram;
  loc: (name: string) => WebGLUniformLocation | null;
  draw: () => void;
  dispose: () => void;
};

export function createProgram(canvas: HTMLCanvasElement, vsSource: string, fsSource: string): GlProgram | null {
  const gl = createGlContext(canvas);
  if (!gl) return null;
  const compile = (type: number, source: string): WebGLShader | null => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSource);
  const fs = compile(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.useProgram(program);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  const cache = new Map<string, WebGLUniformLocation | null>();
  const loc = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
    return cache.get(name) ?? null;
  };
  return {
    gl,
    program,
    loc,
    draw: () => {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => {
      try {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      } catch {
        /* context may already be gone */
      }
    },
  };
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
