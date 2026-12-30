/* FLUME — the pipeline as a live three-dimensional channel.
 * Light WebGL renderer (perspective projection in JS, flat quads + soft points), with an
 * automatic Canvas 2D renderer that draws the identical geometry when WebGL is unavailable,
 * a context is lost, or the page is loaded with ?nogl=1. No library.
 * Records are deterministic (seeded hashes, no Math.random). */
(function () {
  const GATE_S = [0.62, 1.66, 2.7, 3.74, 4.78];
  const SPAN = 5.4;
  const HALF_W = 0.5;
  const PACKETS = 300;

  const hash = (n) => {
    let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
    x ^= x >>> 13;
    x = Math.imul(x, 0xc2b2ae35);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  };

  function hexToRgb(hex) {
    const h = (hex || '').trim().replace('#', '');
    const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(v, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const g = (name, fb) => (cs.getPropertyValue(name) || fb).trim();
    const dark = document.documentElement.dataset.theme === 'dark';
    return {
      dark,
      bg: hexToRgb(g('--bg', '#e9ece6')),
      ink: hexToRgb(g('--ink', '#0b1416')),
      ink2: hexToRgb(g('--ink-2', '#35423f')),
      ink3: hexToRgb(g('--ink-3', '#566360')),
      line: hexToRgb(g('--line-strong', '#8f9a95')),
      aqua: hexToRgb(g('--aqua', '#0f7c76')),
      pressure: hexToRgb(g('--pressure', '#9a5507')),
      quarantine: hexToRgb(g('--quarantine', '#7d4318')),
      fail: hexToRgb(g('--fail', '#a8231b')),
      degraded: hexToRgb(g('--degraded', '#8a5a06')),
      healthy: hexToRgb(g('--healthy', '#0d6b55')),
    };
  }

  const VS_QUAD = 'attribute vec2 aPos;attribute vec4 aCol;uniform vec2 uRes;varying vec4 vCol;' +
    'void main(){vCol=aCol;gl_Position=vec4(aPos.x/uRes.x*2.0-1.0,1.0-aPos.y/uRes.y*2.0,0.0,1.0);}';
  const FS_QUAD = 'precision mediump float;varying vec4 vCol;void main(){gl_FragColor=vCol;}';
  const VS_PT = 'attribute vec2 aPos;attribute float aSize;attribute vec4 aCol;uniform vec2 uRes;uniform float uDpr;varying vec4 vCol;' +
    'void main(){vCol=aCol;gl_Position=vec4(aPos.x/uRes.x*2.0-1.0,1.0-aPos.y/uRes.y*2.0,0.0,1.0);gl_PointSize=aSize*uDpr;}';
  const FS_PT = 'precision mediump float;varying vec4 vCol;' +
    'void main(){vec2 d=gl_PointCoord-0.5;float r=length(d)*2.0;float a=smoothstep(1.0,0.45,r);float core=smoothstep(0.75,0.0,r);' +
    'gl_FragColor=vec4(vCol.rgb*(0.72+0.55*core),vCol.a*a);}';

  function compile(gl, vs, fs) {
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  const px = (c, a) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;

  class Flume {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.opts = opts;
      this.labels = opts.labels || [];
      this.state = ['working', 'working', 'working', 'working', 'working'];
      this.throughput = [1, 1, 1, 1, 1];
      this.quarantineRate = 0;
      this.quarantinedTotal = 0;
      this.emphasis = -1;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.running = false;
      this.t = 0;
      this.last = 0;
      this.timeScale = 1;
      this.camMode = opts.cam || 'wide';
      this.colors = readTheme();
      this.force2d = /[?&]nogl=1/.test(location.search);
      this.backend = 'none';
      this.coverage = 0;
      this._offscreen = null;
      this._initPackets();
      this.qdata = new Float32Array(26000 * 6);
      this.pdata = new Float32Array(1400 * 8);
      this.qn = 0;
      this.pn = 0;
      this._initBackend();
      this._measure();
      this._simulate(0, true);
    }

    // ---------- backends ----------
    _initBackend() {
      if (this.force2d) { this._init2d(); return; }
      try {
        const gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false }) ||
          this.canvas.getContext('experimental-webgl');
        if (!gl) { this._init2d(); return; }
        this.gl = gl;
        this._initGL();
        this.backend = 'gl';
        this.canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          this._fallback('contextlost');
        }, false);
        this.canvas.addEventListener('webglcontextrestored', () => {
          try { this._initGL(); this.backend = 'gl'; this._draw(); } catch (err) { this._fallback('restore-failed'); }
        }, false);
      } catch (err) {
        this._fallback('init-failed');
      }
    }

    _initGL() {
      const gl = this.gl;
      const pq = compile(gl, VS_QUAD, FS_QUAD);
      const pp = compile(gl, VS_PT, FS_PT);
      this.pq = pq; this.pp = pp;
      this.aq = { pos: gl.getAttribLocation(pq, 'aPos'), col: gl.getAttribLocation(pq, 'aCol') };
      this.ap = { pos: gl.getAttribLocation(pp, 'aPos'), size: gl.getAttribLocation(pp, 'aSize'), col: gl.getAttribLocation(pp, 'aCol') };
      this.uq = gl.getUniformLocation(pq, 'uRes');
      this.up = { res: gl.getUniformLocation(pp, 'uRes'), dpr: gl.getUniformLocation(pp, 'uDpr') };
      this.vq = gl.createBuffer(); this.vp = gl.createBuffer();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this._syncSize();
    }

    _init2d() {
      // A canvas that already owned a WebGL context cannot give a 2d context: swap in a fresh one.
      let c = this.canvas;
      if (c.getContext && !this._isFresh) {
        let fresh = null;
        try { fresh = c.getContext('2d'); } catch (e) { fresh = null; }
        if (!fresh) {
          const next = c.cloneNode(false);
          next.removeAttribute('width'); next.removeAttribute('height');
          if (c.parentNode) c.parentNode.replaceChild(next, c);
          this.canvas = next;
          c = next;
        }
      }
      this.gl = null;
      this.ctx = c.getContext('2d');
      this.backend = this.ctx ? '2d' : 'none';
      this._syncSize();
    }

    _fallback(reason) {
      if (this.backend === '2d') return;
      this.fallbackReason = reason;
      this._isFresh = true;
      // make a clean canvas so a 2d context is possible after a lost GL context
      let c = this.canvas;
      let ctx = null;
      try { ctx = c.getContext('2d'); } catch (e) { ctx = null; }
      if (!ctx) {
        const next = c.cloneNode(false);
        next.removeAttribute('width'); next.removeAttribute('height');
        if (c.parentNode) c.parentNode.replaceChild(next, c);
        this.canvas = next;
        c = next;
        try { ctx = c.getContext('2d'); } catch (e) { ctx = null; }
      }
      this.gl = null; this.ctx = ctx;
      this.backend = ctx ? '2d' : 'none';
      this.w = 0; this.h = 0; this.dpr = 0;
      this._syncSize();
      if (!this.running && this.backend === '2d') this.renderStatic();
      document.dispatchEvent(new CustomEvent('flume-fallback', { detail: reason }));
    }

    _syncSize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width || 640)), h = Math.max(1, Math.round(r.height || 360));
      if (this.w !== w || this.h !== h || this.dpr !== dpr) {
        this.w = w; this.h = h; this.dpr = dpr;
        this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      }
    }

    _measure() {
      this._syncSize();
      const w = this.w || 1000, h = this.h || 600;
      const aspect = w / h;
      const narrow = aspect < 0.95;
      const fov = (this.camMode === 'lab' ? 30 : 32) * Math.PI / 180;
      const dist = narrow ? 7.4 : (this.camMode === 'lab' ? 10.8 : 11.4);
      this.cam = {
        pos: [0, narrow ? 7.4 : 4.3, dist],
        target: [0, narrow ? -0.35 : 0.1, narrow ? 0.3 : 0.3],
        f: 1 / Math.tan(fov / 2),
        aspect,
        cx: w / 2,
        cy: h * (narrow ? 0.47 : (this.camMode === 'lab' ? 0.70 : 0.68)),
      };
      this.xspan = narrow ? 4.4 : (this.camMode === 'lab' ? 6.1 : 8.0);
      this.yScale = this.cam.cy * this.cam.f;
      const fwd = this._norm(this._sub(this.cam.target, this.cam.pos));
      const right = this._norm(this._cross(fwd, [0, 1, 0]));
      const up = this._cross(right, fwd);
      this.basis = { fwd, right, up };
      this._layout2d();
    }

    _layout2d() {
      const w = this.w, h = this.h;
      this._offscreen = null;
      if (this.backend !== '2d') return;
      if (!this._off) this._off = document.createElement('canvas');
      this._off.width = Math.max(1, Math.round(w)); this._off.height = Math.max(1, Math.round(h));
    }

    _sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
    _cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
    _norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

    project(p) {
      const c = this.cam, b = this.basis;
      const rel = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
      const x = rel[0] * b.right[0] + rel[1] * b.right[1] + rel[2] * b.right[2];
      const y = rel[0] * b.up[0] + rel[1] * b.up[1] + rel[2] * b.up[2];
      const z = rel[0] * b.fwd[0] + rel[1] * b.fwd[1] + rel[2] * b.fwd[2];
      const zz = Math.max(z, 0.05);
      const k = this.yScale / zz;
      return { x: c.cx + x * k, y: c.cy - y * k, z: zz, k };
    }

    pathAt(s, lateral = 0) {
      const t = Math.min(1, Math.max(0, s / SPAN));
      const x = (t - 0.5) * this.xspan;
      const z = 2.2 * (t - 0.5) + 0.5 * Math.sin(t * Math.PI);
      const y = 0;
      const dx = this.xspan;
      const dz = 2.2 + 0.5 * Math.PI * Math.cos(t * Math.PI);
      const tl = Math.hypot(dx, dz) || 1;
      const rx = -dz / tl, rz = dx / tl;
      return [x + rx * lateral, y, z + rz * lateral];
    }

    _tangent(s) {
      const t = Math.min(1, Math.max(0, s / SPAN));
      const dx = this.xspan, dz = 2.2 + 0.5 * Math.PI * Math.cos(t * Math.PI);
      const tl = Math.hypot(dx, dz) || 1;
      return [dx / tl, 0, dz / tl];
    }
    _right(s) {
      const t = this._tangent(s);
      return [-t[2], 0, t[0]];
    }
    _add(p, q, k = 1) { return [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k]; }

    setState(states, throughput, opts = {}) {
      this.state = states.slice();
      this.throughput = throughput.slice();
      this.quarantineRate = opts.quarantineRate || 0;
      this.quarantinedTotal = opts.quarantinedTotal || 0;
    }
    setEmphasis(i) { this.emphasis = i; }
    setTimeScale(v) { this.timeScale = v; }

    start() {
      if (this.reduced || this.backend === 'none') return;
      if (this.running) return;
      this.running = true;
      this.last = 0;
      requestAnimationFrame((t) => this._loop(t));
    }
    stop() { this.running = false; }

    _loop(ts) {
      if (!this.running) return;
      if (!this.last) this.last = ts;
      const dt = Math.min(0.05, (ts - this.last) / 1000);
      this.last = ts;
      this._simulate(dt);
      this._draw();
      requestAnimationFrame((t) => this._loop(t));
    }

    renderStatic() { this._simulate(0, true); this._draw(); }

    _simulate(dt, initial = false) {
      const base = 0.46 * this.timeScale;
      for (const p of this.pk) {
        if (p.state === 2) {
          p.divert += dt * 1.2;
          if (p.divert > 1.6) { p.state = 0; p.divert = 0; p.s = hash(p.seed + Math.floor(this.t * 2)) * 0.2; p.lat = (hash(p.seed * 13 + 3) - 0.5) * 0.88; }
          continue;
        }
        if (p.state === 1) {
          p.divert += dt * 1.5;
          if (p.divert >= 1) { p.state = 2; p.divert = 0; }
          continue;
        }
        let factor = 1;
        for (let g = 0; g < GATE_S.length; g++) {
          const gs = GATE_S[g];
          if (p.s < gs) {
            const d = gs - p.s;
            const tp = this.throughput[g];
            const local = tp + (1 - tp) * Math.min(1, Math.max(0, d / 0.72));
            if (local < factor) factor = local;
          }
        }
        p.factor = factor;
        const step = base * factor * dt;
        const prev = p.s;
        p.s += step;
        if (p.s > GATE_S[2] && prev <= GATE_S[2]) {
          if (this.quarantineRate > 0 && hash(p.seed * 19 + 7) < this.quarantineRate) {
            p.state = 1; p.divert = 0; p.s = GATE_S[2];
            continue;
          }
        }
        if (p.s >= SPAN) {
          p.s -= SPAN;
          p.lat = (hash(p.seed * 17 + Math.floor(this.t * 3)) - 0.5) * 0.88;
          p.state = 0;
        }
      }
      if (!initial) this.t += dt;
    }

    _initPackets() {
      this.pk = [];
      for (let i = 0; i < PACKETS; i++) {
        this.pk.push({
          s: hash(i *3 + 1) * SPAN, lat: (hash(i * 7 + 2) - 0.5) * 0.86,
          size: 2.6 + hash(i * 11 + 5) * 3.2, seed: i, divert: 0, state: 0, factor: 1,
        });
      }
    }

    // ---------- primitive buffers (shared by both backends) ----------
    _quad(x0, y0, x1, y1, x2, y2, x3, y3, c, a) {
      const d = this.qdata; let n = this.qn * 6;
      if (n + 36 > d.length) return;
      const push = (x, y) => { d[n++] = x; d[n++] = y; d[n++] = c[0]; d[n++] = c[1]; d[n++] = c[2]; d[n++] = a; };
      push(x0, y0); push(x1, y1); push(x2, y2);
      push(x0, y0); push(x2, y2); push(x3, y3);
      this.qn = this.qn + 6;
    }
    _line2(x0, y0, x1, y1, width, c, a) {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l * width / 2, ny = dx / l * width / 2;
      this._quad(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, c, a);
    }
    _lineW(p0, p1, width, c, a) {
      const a0 = this.project(p0), a1 = this.project(p1);
      this._line2(a0.x, a0.y, a1.x, a1.y, width, c, a);
    }
    _polyW(pts, width, c, a, closed = false) {
      for (let i = 0; i < pts.length - 1 + (closed ? 1 : 0); i++) {
        this._lineW(pts[i], pts[(i + 1) % pts.length], width, c, a);
      }
    }
    _quadW(p0, p1, p2, p3, c, a) {
      const a0 = this.project(p0), a1 = this.project(p1), a2 = this.project(p2), a3 = this.project(p3);
      this._quad(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y, c, a);
    }
    _sprite(x, y, size, c, a) {
      if (this.pn * 8 + 8 > this.pdata.length) return;
      const d = this.pdata; let n = this.pn * 8;
      d[n++] = x; d[n++] = y; d[n++] = size; d[n++] = c[0]; d[n++] = c[1]; d[n++] = c[2]; d[n++] = a; d[n++] = 0;
      this.pn++;
    }
    _spriteW(p, size, c, a, minZ = 0.6) {
      const pr = this.project(p);
      if (pr.z < minZ) return;
      const depth = 1.15 - Math.min(0.7, Math.max(0, (pr.z - 8) * 0.055));
      this._sprite(pr.x, pr.y, size * depth, c, a);
    }

    _gateColor(state, col) {
      if (state === 'failed') return col.fail;
      if (state === 'degraded') return col.degraded;
      if (state === 'inactive') return col.line;
      if (state === 'unknown') return col.ink3;
      return col.dark ? col.aqua : col.ink2;
    }

    // ---------- geometry of the five distinct stations ----------
    _stationGeometry(g, col) {
      const s = GATE_S[g];
      const P = this.pathAt(s, 0);
      const R = this._right(s);
      const T = this._tangent(s);
      const U = [0, 1, 0];
      const st = this.state[g];
      const c = this._gateColor(st, col);
      const emph = this.emphasis === -1 || this.emphasis === g;
      const w = this.emphasis === g ? 2.6 : 1.6;
      const a = emph ? 0.92 : 0.4;
      const a2 = emph ? 0.6 : 0.22;

      if (g === 0) {
        // COLLECT — three converging intake streams feeding the channel
        for (let k = -1; k <= 1; k++) {
          const start = this._add(this._add(P, T, -1.5), U, 1.45 + Math.abs(k) * 0.18);
          const mid = this._add(this._add(this._add(P, T, -0.55), R, k * 0.55), U, 0.95);
          const end = this._add(P, R, k * 0.28);
          let prev = start;
          for (let i = 1; i <= 9; i++) {
            const t = i / 9, u = 1 - t;
            const cur = [
              u * u * start[0] + 2 * u * t * mid[0] + t * t * end[0],
              u * u * start[1] + 2 * u * t * mid[1] + t * t * end[1],
              u * u * start[2] + 2 * u * t * mid[2] + t * t * end[2],
            ];
            this._lineW(prev, cur, w * 0.85, c, a2 + 0.2);
            if (i === 5 || i === 8) this._spriteW(cur, 5, c, a);
            prev = cur;
          }
        }
        // intake chevrons on the channel
        for (let k = 0; k < 2; k++) {
          const b = this._add(P, T, -0.3 - k * 0.24);
          this._lineW(this._add(this._add(b, R, 0.34), U, 0.5), this._add(this._add(b, T, 0.3), U, 0.12), w, c, a);
          this._lineW(this._add(this._add(b, R, -0.34), U, 0.5), this._add(this._add(b, T, 0.3), U, 0.12), w, c, a);
        }
        return this._add(P, U, 1.55);
      }
      if (g === 1) {
        // STORE — a buffered tank: three hoops and two posts
        const radii = [1.02, 0.78, 0.54], rr = [0.47, 0.45, 0.4];
        for (let k = 0; k < 3; k++) {
          const pts = [];
          for (let i = 0; i < 26; i++) {
            const ang = (i / 26) * Math.PI * 2;
            const q = this._add(this._add(this._add(P, R, Math.cos(ang) * rr[k]), T, Math.sin(ang) * rr[k] * 0.95), U, radii[k]);
            pts.push(q);
          }
          this._polyW(pts, w, c, a, true);
        }
        this._lineW(this._add(this._add(P, R, 0.47), U, 0.02), this._add(this._add(P, R, 0.4), U, 1.02), w, c, a);
        this._lineW(this._add(this._add(P, R, -0.47), U, 0.02), this._add(this._add(P, R, -0.4), U, 1.02), w, c, a);
        // fill level: dots between hoops reflect the gate's throughput
        const level = st === 'failed' ? 3 : st === 'degraded' ? 2 : 1;
        for (let k = 0; k < level; k++) {
          const yy = 0.3 + k * 0.22;
          this._spriteW(this._add(this._add(P, R, (k - 1) * 0.16), U, yy), 6, c, 0.85);
        }
        return this._add(P, U, 1.32);
      }
      if (g === 2) {
        // CLEAN — a sieve grid over the channel, with the quarantine outfall
        for (let k = -2; k <= 2; k++) {
          const base = this._add(this._add(P, T, k * 0.1), R, k * 0.17);
          this._lineW(this._add(base, U, 0.1), this._add(this._add(base, T, -0.2), U, 1.0), w * 0.8, c, a2 + 0.15);
        }
        this._lineW(this._add(this._add(P, T, -0.12), R, -0.44), this._add(this._add(this._add(P, T, -0.12), R, 0.44), U, 1.0), w, c, a);
        return this._add(P, U, 1.34);
      }
      if (g === 3) {
        // ANALYSE — an aggregation crystal: ring + apex + nadir, output pulses grow
        const ring = [];
        for (let k = 0; k < 4; k++) {
          const ang = k * Math.PI / 2;
          ring.push(this._add(this._add(this._add(P, R, Math.cos(ang) * 0.46), T, Math.sin(ang) * 0.46), U, 0.66));
        }
        const top = this._add(P, U, 1.22), bot = this._add(P, U, 0.14);
        this._polyW(ring, w, c, a, true);
        for (let k = 0; k < 4; k++) { this._lineW(ring[k], top, w * 0.85, c, a2 + 0.12); this._lineW(ring[k], bot, w * 0.7, c, a2); }
        this._spriteW(top, 5.5, c, 0.95);
        this._spriteW(bot, 4.5, c, 0.8);
        return this._add(P, U, 1.48);
      }
      // DELIVER — a fan of outgoing rays to served endpoints
      const anchor = this._add(P, U, 0.5);
      for (let j = -2; j <= 2; j++) {
        const end = this._add(this._add(this._add(anchor, T, 0.95 + Math.abs(j) * 0.1), R, j * 0.36), U, j * 0.3);
        this._lineW(anchor, end, w * 0.85, c, a2 + 0.18);
        this._spriteW(end, 6, c, a);
        this._spriteW(this._add(this._add(anchor, T, 0.52), R, j * 0.2), 3.2, c, 0.7);
      }
      this._spriteW(anchor, 6, c, 0.9);
      return this._add(P, U, 1.42);
    }

    _build() {
      const col = this.colors;
      this.qn = 0; this.pn = 0;
      const N = 64;
      const fill = col.dark ? col.aqua : col.ink2;

      // channel ribbon: an inner fill and a darker grounded edge
      for (let i = 0; i < N; i++) {
        const s0 = i / N * SPAN, s1 = (i + 1) / N * SPAN;
        const a = this.pathAt(s0, -HALF_W), b = this.pathAt(s0, HALF_W);
        const c = this.pathAt(s1, -HALF_W), d = this.pathAt(s1, HALF_W);
        this._quadW(a, c, d, b, fill, col.dark ? 0.075 : 0.11);
        const a2 = this.pathAt(s0, -HALF_W * 0.62), b2 = this.pathAt(s0, HALF_W * 0.62);
        const c2 = this.pathAt(s1, -HALF_W * 0.62), d2 = this.pathAt(s1, HALF_W * 0.62);
        this._quadW(a2, c2, d2, b2, col.dark ? col.aqua : col.ink2, col.dark ? 0.03 : 0.035);
      }
      for (let i = 0; i < N; i++) {
        const s0 = i / N * SPAN, s1 = (i + 1) / N * SPAN;
        this._lineW(this.pathAt(s0, -HALF_W), this.pathAt(s1, -HALF_W), 1.3, fill, col.dark ? 0.42 : 0.55);
        this._lineW(this.pathAt(s0, HALF_W), this.pathAt(s1, HALF_W), 1.3, fill, col.dark ? 0.42 : 0.55);
      }

      // quarantine outfall + tray
      const qBase = this.pathAt(GATE_S[2], 0);
      const qRight = this._right(GATE_S[2]);
      const tray = [qBase[0] + qRight[0] * 2.5, -0.4, qBase[2] + qRight[2] * 2.5];
      this._drawTray(qBase, qRight, tray, col);

      // stations
      for (let g = 0; g < GATE_S.length; g++) {
        const anchor = this._stationGeometry(g, col);
        const st = this.state[g];
        const c = this._gateColor(st, col);
        const ap = this.project(anchor);
        if (st === 'failed' || st === 'degraded' || this.emphasis === g) {
          this._sprite(ap.x, ap.y, this.emphasis === g ? 62 : 46, c, this.emphasis === g ? 0.24 : 0.18);
        }
        // a failed station closes the channel with a door
        if (st === 'failed') {
          const lp = this.pathAt(GATE_S[g], -HALF_W + 0.04);
          const rp = this.pathAt(GATE_S[g], HALF_W - 0.04);
          const up0 = [lp[0], 0.78, lp[2]], up1 = [rp[0], 0.78, rp[2]];
          this._quadW(lp, up0, up1, rp, c, 0.22);
          for (let k = 1; k <= 4; k++) {
            const y = k * 0.155;
            this._lineW([lp[0], y, lp[2]], [rp[0], y, rp[2]], 1, c, 0.4);
          }
        }
        const el = this.labels[g];
        if (el && el.offsetParent !== null) {
          el.style.transform = `translate(${ap.x.toFixed(1)}px, ${(ap.y - 12).toFixed(1)}px) translate(-50%, -100%)`;
        }
      }

      // packets
      for (const p of this.pk) {
        let pos;
        if (p.state === 1) {
          const k = Math.min(1, p.divert);
          const start = this.pathAt(GATE_S[2], p.lat);
          const ctrl = [qBase[0] + qRight[0] * 1.55, 0.22, qBase[2] + qRight[2] * 1.55];
          pos = this._bez(start, ctrl, tray, k);
        } else {
          pos = this.pathAt(p.s, p.lat);
        }
        const pr = this.project(pos);
        if (pr.z < 0.6) continue;
        let c = col.aqua, alpha = 0.88;
        if (p.state === 1 || p.state === 2) { c = col.quarantine; alpha = 0.8; }
        else if (p.factor < 0.9) {
          const jam = Math.min(1, (0.9 - p.factor) / 0.7);
          c = mixc(col.aqua, col.pressure, jam);
        }
        const depth = 1.15 - Math.min(0.7, Math.max(0, (pr.z - 8.2) * 0.055));
        this._sprite(pr.x, pr.y, p.size * depth, c, alpha);
      }

      // aggregated pulses leaving Analyse for Deliver
      for (let j = 0; j < 5; j++) {
        const u = (this.t * 0.16 + j * 0.2) % 1;
        const s = GATE_S[3] + u * (GATE_S[4] - GATE_S[3]);
        const pos = this.pathAt(s, ((j % 2) - 0.5) * 0.24);
        const pr = this.project(pos);
        if (pr.z < 0.6) continue;
        const c = this._gateColor(this.state[3], col);
        this._sprite(pr.x, pr.y, 9.5 * (1 - u * 0.4), c, 0.9);
        this._sprite(pr.x, pr.y, 15 * (1 - u * 0.4), c, 0.22);
      }

      // travelling pulses on the Collect intake streams
      for (let k = -1; k <= 1; k++) {
        const u = (this.t * 0.35 + (k + 1) * 0.33) % 1;
        const pos = this.pathAt(0.02 + u * 0.1, k * 0.2);
        const pr = this.project(pos);
        if (pr.z < 0.6) continue;
        this._sprite(pr.x, pr.y, 5, this._gateColor(this.state[0], col), 0.85);
      }
    }

    _bez(a, b, c, t) {
      const u = 1 - t;
      return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]];
    }

    _drawTray(qBase, qRight, tray, col) {
      const c = col.quarantine;
      const ctrl = [qBase[0] + qRight[0] * 1.55, 0.22, qBase[2] + qRight[2] * 1.55];
      let prev = qBase;
      for (let i = 1; i <= 16; i++) {
        const cur = this._bez(qBase, ctrl, tray, i / 16);
        this._lineW(prev, cur, 1, c, 0.36);
        prev = cur;
      }
      const ang = Math.atan2(qRight[2], qRight[0]);
      const ex = [Math.cos(ang), 0, Math.sin(ang)];
      const ez = [-Math.sin(ang), 0, Math.cos(ang)];
      const pts = [];
      for (let i = 0; i <= 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        pts.push([tray[0] + (ex[0] * Math.cos(a) + ez[0] * Math.sin(a)) * 0.42, tray[1] - 0.02, tray[2] + (ex[2] * Math.cos(a) + ez[2] * Math.sin(a)) * 0.42]);
      }
      this._polyW(pts, 1, c, 0.5);
      const n = Math.min(12, this.quarantinedTotal);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + 0.6, rad = 0.1 + (i % 3) * 0.09;
        const pt = [tray[0] + ex[0] * Math.cos(a) * rad + ez[0] * Math.sin(a) * rad, tray[1], tray[2] + ex[2] * Math.cos(a) * rad + ez[2] * Math.sin(a) * rad];
        this._spriteW(pt, 5.5, c, 0.92);
      }
      // quarantine counter chip pinned above the tray
      const tp = this.project(tray);
      if (n > 0 && this.opts.trayLabel) {
        const el = this.opts.trayLabel;
        if (el.offsetParent !== null) el.style.transform = `translate(${tp.x.toFixed(1)}px, ${(tp.y - 12).toFixed(1)}px) translate(-50%, -100%)`;
      }
    }

    _draw() {
      if (this.backend === 'none') return;
      this._build();
      if (this.backend === 'gl') this._flushGL(); else this._flush2D();
    }

    _flushGL() {
      const gl = this.gl;
      if (!gl || gl.isContextLost && gl.isContextLost()) { this._fallback('lost-at-draw'); return; }
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.pq);
      gl.uniform2f(this.uq, this.w, this.h);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vq);
      gl.bufferData(gl.ARRAY_BUFFER, this.qdata.subarray(0, this.qn * 6), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.aq.pos); gl.vertexAttribPointer(this.aq.pos, 2, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(this.aq.col); gl.vertexAttribPointer(this.aq.col, 4, gl.FLOAT, false, 24, 8);
      gl.drawArrays(gl.TRIANGLES, 0, this.qn);
      gl.useProgram(this.pp);
      gl.uniform2f(this.up.res, this.w, this.h);
      gl.uniform1f(this.up.dpr, this.dpr);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vp);
      gl.bufferData(gl.ARRAY_BUFFER, this.pdata.subarray(0, this.pn * 8), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.ap.pos); gl.vertexAttribPointer(this.ap.pos, 2, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(this.ap.size); gl.vertexAttribPointer(this.ap.size, 1, gl.FLOAT, false, 32, 8);
      gl.enableVertexAttribArray(this.ap.col); gl.vertexAttribPointer(this.ap.col, 4, gl.FLOAT, false, 32, 12);
      gl.drawArrays(gl.POINTS, 0, this.pn);
    }

    _flush2D() {
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      const q = this.qdata;
      for (let i = 0; i < this.qn * 6; i += 36) {
        const a = q[i + 5];
        if (a <= 0) continue;
        ctx.fillStyle = px([q[i + 2], q[i + 3], q[i + 4]], a);
        ctx.beginPath();
        ctx.moveTo(q[i], q[i + 1]);
        ctx.lineTo(q[i + 6], q[i + 7]);
        ctx.lineTo(q[i + 12], q[i + 13]);
        ctx.lineTo(q[i + 18], q[i + 19]);
        ctx.lineTo(q[i + 24], q[i + 25]);
        ctx.lineTo(q[i + 30], q[i + 31]);
        ctx.closePath();
        ctx.fill();
      }
      const p = this.pdata;
      for (let i = 0; i < this.pn * 8; i += 8) {
        const a = p[i + 6];
        if (a <= 0) continue;
        const r = Math.max(0.6, p[i + 2] / 2);
        ctx.fillStyle = px([p[i + 3], p[i + 4], p[i + 5]], a);
        ctx.beginPath(); ctx.arc(p[i], p[i + 1], r, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Fraction of canvas pixels painted (used by the capture harness to prove geometry exists).
    sampleCoverage() {
      if (this.backend === 'none') return 0;
      if (this.backend === 'gl') {
        try {
          this._draw();
          const gl = this.gl;
          const w = this.canvas.width, h = this.canvas.height;
          const step = 4;
          const buf = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          let painted = 0, total = 0;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              total++;
              if (buf[(y * w + x) * 4 + 3] > 24) painted++;
            }
          }
          this.coverage = total ? painted / total : 0;
          return this.coverage;
        } catch (e) { this._fallback('coverage-failed'); return 0; }
      }
      try {
        this._draw();
        const w = this.canvas.width, h = this.canvas.height;
        const data = this.ctx.getImageData(0, 0, w, h).data;
        let painted = 0, total = 0;
        for (let y = 0; y < h; y += 4) {
          for (let x = 0; x < w; x += 4) {
            total++;
            if (data[(y * w + x) * 4 + 3] > 24) painted++;
          }
        }
        this.coverage = total ? painted / total : 0;
        return this.coverage;
      } catch (e) { return 0; }
    }

    // Cheap pixel signature to prove the scene is changing during playback (not a frozen canvas).
    sampleSignature() {
      if (this.backend === 'none') return 0;
      try {
        this._draw();
        let acc = 0, n = 0;
        if (this.backend === 'gl') {
          const gl = this.gl;
          const w = this.canvas.width, h = this.canvas.height;
          const buf = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x += 6) { acc = (acc + buf[(y * w + x) * 4 + 3] * ((x + y) % 7 + 1)) % 1000000007; n++; }
        } else {
          const w = this.canvas.width, h = this.canvas.height;
          const data = this.ctx.getImageData(0, 0, w, h).data;
          for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x += 6) { acc = (acc + data[(y * w + x) * 4 + 3] * ((x + y) % 7 + 1)) % 1000000007; n++; }
        }
        return n ? acc : 0;
      } catch (e) { return 0; }
    }

    resize() { this._measure(); if (!this.running) this.renderStatic(); }
    retheme() { this.colors = readTheme(); if (!this.running) this.renderStatic(); }
  }

  function configFromStep(step) {
    const tp = { working: 1, degraded: 0.4, failed: 0, inactive: 0.55, unknown: 0.55 };
    const states = [], through = [];
    for (const id of ['collect', 'store', 'clean', 'analyse', 'deliver']) {
      const st = (step.stages || []).find((x) => x.id === id);
      const state = st ? st.state : 'unknown';
      states.push(state);
      through.push(tp[state] != null ? tp[state] : 0.55);
    }
    const q = step.reconciliation ? step.reconciliation.quarantined : 0;
    return { states, throughput: through, quarantineRate: q > 0 ? Math.min(0.5, q / 20) : 0, quarantinedTotal: q };
  }

  window.Flume = { Flume, configFromStep, GATE_S, SPAN };
})();
