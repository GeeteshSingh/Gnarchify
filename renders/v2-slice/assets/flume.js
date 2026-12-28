/* FLUME — the pipeline as a live three-dimensional channel.
 * Light WebGL: ~10 kB, perspective projection in JS, additive points + flat quads.
 * Records are deterministic (seeded hashes, no Math.random). */
(function () {
  const GATE_S = [0.62, 1.66, 2.7, 3.74, 4.78];
  const SPAN = 5.4;
  const HALF_W = 0.5;
  const PACKETS = 320;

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
      line: hexToRgb(g('--line-strong', '#99a49f')),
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
      this.running = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.reduced = !this.running;
      this.t = 0;
      this.last = 0;
      this.timeScale = 1;
      this.camMode = opts.cam || 'wide';
      this.colors = readTheme();
      this._initPackets();
      this._buildQuads();
      this._initGL();
      this._measure();
      this._simulate(0, true);
    }

    _initPackets() {
      this.pk = [];
      for (let i = 0; i < PACKETS; i++) {
        this.pk.push({
          s: hash(i * 3 + 1) * SPAN,
          lat: (hash(i * 7 + 2) - 0.5) * 0.88,
          size: 2.6 + hash(i * 11 + 5) * 3.4,
          seed: i,
          divert: 0,
          state: 0,
        });
      }
    }

    _initGL() {
      let gl = null;
      try {
        gl = this.canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }) ||
          this.canvas.getContext('experimental-webgl');
      } catch (e) { gl = null; }
      if (!gl) { this.gl = null; return; }
      this.gl = gl;
      const pq = compile(gl, VS_QUAD, FS_QUAD);
      const pp = compile(gl, VS_PT, FS_PT);
      this.pq = pq; this.pp = pp;
      this.aq = { pos: gl.getAttribLocation(pq, 'aPos'), col: gl.getAttribLocation(pq, 'aCol') };
      this.ap = { pos: gl.getAttribLocation(pp, 'aPos'), size: gl.getAttribLocation(pp, 'aSize'), col: gl.getAttribLocation(pp, 'aCol') };
      this.uq = gl.getUniformLocation(pq, 'uRes');
      this.up = { res: gl.getUniformLocation(pp, 'uRes'), dpr: gl.getUniformLocation(pp, 'uDpr') };
      this.vq = gl.createBuffer(); this.vp = gl.createBuffer();
      this.qdata = new Float32Array(26000 * 6);
      this.pdata = new Float32Array(1200 * 8);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this._syncSize();
    }

    _syncSize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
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
      const dist = narrow ? 7.3 : (this.camMode === 'lab' ? 14.8 : 11.9);
      this.cam = {
        pos: [0, narrow ? 7.6 : 4.35, dist],
        target: [0, narrow ? -0.35 : 0.15, narrow ? 0.3 : 0.35],
        f: 1 / Math.tan(fov / 2),
        aspect,
        cx: w / 2,
        cy: h * (narrow ? 0.42 : (this.camMode === 'lab' ? 0.58 : 0.72)),
      };
      this.xspan = narrow ? 4.4 : (this.camMode === 'lab' ? 8.2 : 8.0);
      this.yScale = this.cam.cy * this.cam.f; // focal in pixels for scale = f*H/2
      const fwd = this._norm(this._sub(this.cam.target, this.cam.pos));
      const right = this._norm(this._cross(fwd, [0, 1, 0]));
      const up = this._cross(right, fwd);
      this.basis = { fwd, right, up };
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
      return { x: c.cx + x * k * (this.w / this.h) / (this.w / this.h), y: c.cy - y * k, z: zz, k: k / (this.cam.aspect) };
    }

    // path point along the channel for s in [0, SPAN]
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

    setState(states, throughput, opts = {}) {
      this.state = states.slice();
      this.throughput = throughput.slice();
      this.quarantineRate = opts.quarantineRate || 0;
      this.quarantinedTotal = opts.quarantinedTotal || 0;
    }

    setEmphasis(i) { this.emphasis = i; }
    setTimeScale(v) { this.timeScale = v; }

    start() {
      if (this.reduced || !this.gl) return;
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
        if (p.state === 2) { // quarantined, waiting to respawn
          p.divert += dt * 1.2;
          if (p.divert > 1.6) { p.state = 0; p.divert = 0; p.s = hash(p.seed + Math.floor(this.t * 2)) * 0.2; p.lat = (hash(p.seed * 13 + 3) - 0.5) * 0.88; }
          continue;
        }
        if (p.state === 1) { // diverting to the trap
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
        if (p.s > gs_clean() && prev <= gs_clean()) {
          if (this.quarantineRate > 0 && hash(p.seed * 19 + 7) < this.quarantineRate) {
            p.state = 1; p.divert = 0; p.s = gs_clean();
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

    _buildQuads() {
      this.qn = 0; this.qcount = 0;
    }
    _quad(x0, y0, x1, y1, x2, y2, x3, y3, c, a) {
      const d = this.qdata; let n = this.qn * 6;
      if (n + 36 > d.length) return;
      const push = (x, y) => { d[n++] = x; d[n++] = y; d[n++] = c[0]; d[n++] = c[1]; d[n++] = c[2]; d[n++] = a; };
      push(x0, y0); push(x1, y1); push(x2, y2);
      push(x0, y0); push(x2, y2); push(x3, y3);
      this.qn = this.qn + 6;
    }
    // quad from world points, projected
    _quadW(p0, p1, p2, p3, c, a) {
      const a0 = this.project(p0), a1 = this.project(p1), a2 = this.project(p2), a3 = this.project(p3);
      this._quad(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, a3.x, a3.y, c, a);
    }
    _lineW(p0, p1, width, c, a) {
      const a0 = this.project(p0), a1 = this.project(p1);
      this._line2(a0.x, a0.y, a1.x, a1.y, width, c, a);
    }
    _line2(x0, y0, x1, y1, width, c, a) {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l * width / 2, ny = dx / l * width / 2;
      this._quad(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, c, a);
    }
    _sprite(x, y, size, c, a) {
      if (this.pn * 8 + 8 > this.pdata.length) return;
      const d = this.pdata; let n = this.pn * 8;
      d[n++] = x; d[n++] = y; d[n++] = size; d[n++] = c[0]; d[n++] = c[1]; d[n++] = c[2]; d[n++] = a; d[n++] = 0;
      this.pn++;
    }

    _gateColor(state, col) {
      if (state === 'failed') return col.fail;
      if (state === 'degraded') return col.degraded;
      if (state === 'inactive') return col.line;
      if (state === 'unknown') return col.ink3;
      return col.dark ? col.aqua : col.ink2;
    }

    _draw() {
      const gl = this.gl;
      if (!gl || !this.w) return;
      const col = this.colors;
      this.qn = 0; this.pn = 0;
      const N = 64;

      // channel ribbon
      const fill = col.dark ? col.aqua : col.ink2;
      for (let i = 0; i < N; i++) {
        const s0 = i / N * SPAN, s1 = (i + 1) / N * SPAN;
        const a = this.pathAt(s0, -HALF_W), b = this.pathAt(s0, HALF_W);
        const c = this.pathAt(s1, -HALF_W), d = this.pathAt(s1, HALF_W);
        this._quadW(a, c, d, b, fill, col.dark ? 0.065 : 0.075);
      }
      for (let i = 0; i < N; i++) {
        const s0 = i / N * SPAN, s1 = (i + 1) / N * SPAN;
        this._lineW(this.pathAt(s0, -HALF_W), this.pathAt(s1, -HALF_W), 1.15, fill, col.dark ? 0.34 : 0.42);
        this._lineW(this.pathAt(s0, HALF_W), this.pathAt(s1, HALF_W), 1.15, fill, col.dark ? 0.34 : 0.42);
      }

      // quarantine outfall + tray
      const qBase = this.pathAt(GATE_S[2], 0);
      const qRight = this._gateRight(GATE_S[2]);
      const tray = [qBase[0] + qRight[0] * 2.5, -0.42, qBase[2] + qRight[2] * 2.5];
      this._drawQuarantineTray(qBase, qRight, tray, col);

      // gates
      for (let g = 0; g < GATE_S.length; g++) {
        const st = this.state[g];
        const c = this._gateColor(st, col);
        const emph = this.emphasis === -1 || this.emphasis === g;
        const a1 = emph ? 0.92 : 0.42;
        const width = this.emphasis === g ? 2.6 : 1.9;
        const arch = this._archPoints(GATE_S[g], 0.74, 44);
        for (let i = 0; i < arch.length - 1; i++) {
          this._lineW(arch[i], arch[i + 1], width, c, a1);
        }
        const inner = this._archPoints(GATE_S[g], 0.64, 36);
        for (let i = 0; i < inner.length - 1; i++) {
          this._lineW(inner[i], inner[i + 1], 1, c, emph ? 0.28 : 0.12);
        }
        // third dimension: ellipse foot on the channel plane for depth
        for (let i = 0; i < 28; i++) {
          const t0 = (i / 28) * Math.PI * 2, t1 = ((i + 1) / 28) * Math.PI * 2;
          const f0 = this._footPoint(GATE_S[g], t0, 0.86);
          const f1 = this._footPoint(GATE_S[g], t1, 0.86);
          this._lineW(f0, f1, 1, c, emph ? 0.2 : 0.08);
        }
        // failed gate: a solid door across the channel
        if (st === 'failed') {
          const lp = this.pathAt(GATE_S[g], -HALF_W + 0.04);
          const rp = this.pathAt(GATE_S[g], HALF_W - 0.04);
          const up0 = [lp[0], 0.74, lp[2]], up1 = [rp[0], 0.74, rp[2]];
          this._quadW(lp, up0, up1, rp, c, 0.2);
          for (let k = 1; k <= 4; k++) {
            const y = k * 0.145;
            this._lineW([lp[0], y, lp[2]], [rp[0], y, rp[2]], 1, c, 0.35);
          }
        }
        // state glow at apex
        const apex = this._archPoints(GATE_S[g], 0.74, 44)[22];
        const a2 = this.project(apex);
        if (st === 'failed' || st === 'degraded' || this.emphasis === g) {
          this._sprite(a2.x, a2.y, this.emphasis === g ? 74 : 52, c, this.emphasis === g ? 0.26 : 0.2);
        }
        this._sprite(a2.x, a2.y, 5.5, c, 0.95);

        if (this.labels[g]) {
          const el = this.labels[g];
          if (el && el.offsetParent !== null) {
            el.style.transform = `translate(${a2.x.toFixed(1)}px, ${(a2.y - 10).toFixed(1)}px) translate(-50%, -100%)`;
          }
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
        let c = col.aqua;
        let alpha = 0.85;
        if (p.state === 1 || p.state === 2) { c = col.quarantine; alpha = 0.75; }
        else if (p.factor < 0.9) {
          const jam = Math.min(1, (0.9 - p.factor) / 0.7);
          c = mixc(col.aqua, col.pressure, jam);
          alpha = 0.85;
        }
        const depth = 1.15 - Math.min(0.7, Math.max(0, (pr.z - 9) * 0.06));
        this._sprite(pr.x, pr.y, p.size * depth, c, alpha);
      }

      // flush quads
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

    _drawQuarantineTray(qBase, qRight, tray, col) {
      const c = col.quarantine;
      // chute
      const ctrl = [qBase[0] + qRight[0] * 1.55, 0.22, qBase[2] + qRight[2] * 1.55];
      let prev = this._bez(qBase, ctrl, tray, 0);
      for (let i = 1; i <= 16; i++) {
        const cur = this._bez(qBase, ctrl, tray, i / 16);
        this._lineW(prev, cur, 1, c, 0.32);
        prev = cur;
      }
      // tray ellipse
      const ang = Math.atan2(qRight[2], qRight[0]);
      const ex = [Math.cos(ang), 0, Math.sin(ang)];
      const ez = [-Math.sin(ang), 0, Math.cos(ang)];
      const pts = [];
      for (let i = 0; i <= 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        pts.push([tray[0] + (ex[0] * Math.cos(a) + ez[0] * Math.sin(a)) * 0.42, tray[1] - 0.02, tray[2] + (ex[2] * Math.cos(a) + ez[2] * Math.sin(a)) * 0.42]);
      }
      for (let i = 0; i < 28; i++) this._lineW(pts[i], pts[i + 1], 1, c, 0.45);
      // dots for quarantined rows
      const n = Math.min(12, this.quarantinedTotal);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + 0.6, rad = 0.1 + (i % 3) * 0.09;
        const pt = [tray[0] + ex[0] * Math.cos(a) * rad + ez[0] * Math.sin(a) * rad, tray[1], tray[2] + ex[2] * Math.cos(a) * rad + ez[2] * Math.sin(a) * rad];
        const pr = this.project(pt);
        this._sprite(pr.x, pr.y, 5, c, 0.9);
      }
    }

    _bez(a, b, c, t) {
      const u = 1 - t;
      return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]];
    }

    _gateRight(s) {
      const t = Math.min(1, Math.max(0, s / SPAN));
      const dx = this.xspan;
      const dz = 2.2 + 0.5 * Math.PI * Math.cos(t * Math.PI);
      const tl = Math.hypot(dx, dz) || 1;
      return [-dz / tl, 0, dx / tl];
    }

    _archPoints(s, radius, n) {
      const base = this.pathAt(s, 0);
      const r = this._gateRight(s);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI;
        pts.push([base[0] + r[0] * Math.cos(a) * radius, Math.sin(a) * radius, base[2] + r[2] * Math.cos(a) * radius]);
      }
      return pts;
    }

    _footPoint(s, a, radius) {
      const base = this.pathAt(s, 0);
      const r = this._gateRight(s);
      // ellipse on the ground plane: x = cos * radius along right, z = sin * radius * 0.55 along tangent
      const t = Math.min(1, Math.max(0, s / SPAN));
      const dx = this.xspan, dz = 2.2 + 0.5 * Math.PI * Math.cos(t * Math.PI);
      const tl = Math.hypot(dx, dz) || 1;
      const tan = [dx / tl, 0, dz / tl];
      const cr = Math.cos(a) * radius, sr = Math.sin(a) * radius * 0.5;
      return [base[0] + r[0] * cr + tan[0] * sr, 0.004, base[2] + r[2] * cr + tan[2] * sr];
    }

    resize() { this._measure(); if (!this.running) this.renderStatic(); }
    retheme() { this.colors = readTheme(); if (!this.running) this.renderStatic(); }
  }

  function gs_clean() { return GATE_S[2]; }

  // Convert a scenario step into gate states + throughput for the channel.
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
