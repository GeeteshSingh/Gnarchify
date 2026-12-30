/** Flume mechanism stage — Canvas 2D fallback renderer.
 *
 * Draws the same five mechanisms, the shared machined rail, the emissive state strip and the
 * moving flow beads as the WebGL shader, using the same state model (uS0..uS4). The fallback is
 * functional, not decorative: it reads the scenario states, the selected stage, the theme and
 * the clock, so scenario switches, selection and motion behave exactly as on the WebGL path.
 */

export type Stage2DFrame = {
  width: number;
  height: number;
  dark: boolean;
  time: number;
  states: number[];
  /** Stage fractions along the rail for the current layout, left to right. */
  xs: number[];
  /** Vertical position of the rail as a fraction of the frame height (projected camera). */
  railY: number;
  /** When set (mobile pager) only this mechanism is drawn, centred and enlarged. */
  focus: number | null;
  selected: number | null;
};

type Palette = {
  bg0: string; bg1: string; floor: string;
  graphite: string; graphiteHi: string; graphiteLo: string;
  brass: string; brassHi: string; brassLo: string;
  ceramic: string; ceramicLo: string;
  aqua: string; aquaDeep: string; amber: string; red: string; grey: string;
  glass: string; glassHi: string; text: string;
};

export const PALETTE: Record<'dark' | 'light', Palette> = {
  dark: {
    bg0: '#0e181b', bg1: '#0a1113', floor: 'rgba(0, 0, 0, 0.3)',
    graphite: '#253337', graphiteHi: '#4b6367', graphiteLo: '#0d1517',
    brass: '#d6a35a', brassHi: '#f3d59c', brassLo: '#7d5a26',
    ceramic: '#e2e0d7', ceramicLo: '#96948c',
    aqua: '#6fe7d0', aquaDeep: '#0f7a74', amber: '#ffb05c', red: '#ff8b7d', grey: '#5d706f',
    glass: 'rgba(111, 231, 208, 0.22)', glassHi: 'rgba(210, 255, 247, 0.55)', text: '#e8f3f0',
  },
  light: {
    bg0: '#f1f2ee', bg1: '#e8eae4', floor: 'rgba(25, 35, 34, 0.1)',
    graphite: '#4c585a', graphiteHi: '#8d9a9b', graphiteLo: '#2b3436',
    brass: '#b98334', brassHi: '#e3ba76', brassLo: '#7a571c',
    ceramic: '#fbfaf5', ceramicLo: '#b3b1a6',
    aqua: '#10928a', aquaDeep: '#0a5f5a', amber: '#b96c12', red: '#b2332a', grey: '#8f9a98',
    glass: 'rgba(60, 170, 160, 0.18)', glassHi: 'rgba(255, 255, 255, 0.7)', text: '#0b1416',
  },
};

export function stateColour(state: number, pal: Palette): string {
  if (state < 0.5) return pal.aqua;
  if (state < 1.5) return pal.amber;
  if (state < 2.5) return pal.red;
  return pal.grey;
}

function stateAlpha(state: number): number {
  return state > 2.5 ? 0.62 : 1;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function radial(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, inner: string, outer: string) {
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  return g;
}

function glow(ctx: CanvasRenderingContext2D, colour: string, blur: number) {
  ctx.shadowColor = colour;
  ctx.shadowBlur = blur;
}

function noGlow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
}

type Ctx = { ctx: CanvasRenderingContext2D; u: number; pal: Palette; time: number; railY: number };

/** The Collect mechanism: three tapered glass intake horns on a graphite manifold. */
function drawCollect(c: Ctx, cx: number, state: number, selected: boolean) {
  const { ctx, u, pal, railY, time } = c;
  const col = stateColour(state, pal);
  const alpha = stateAlpha(state);
  const hubY = railY - 40 * u;
  ctx.save();
  ctx.globalAlpha = alpha;

  for (let k = -1; k <= 1; k++) {
    const angle = k * 0.62;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const throatX = cx + sin * 16 * u;
    const throatY = hubY - cos * 14 * u;
    const len = 96 * u;
    const mouthX = throatX + sin * len;
    const mouthY = throatY - cos * len;
    const r0 = 12 * u;
    const r1 = 30 * u;
    const nx = cos;
    const ny = sin;
    // horn body (glass shell)
    ctx.beginPath();
    ctx.moveTo(throatX - nx * r0, throatY - ny * r0);
    ctx.lineTo(mouthX - nx * r1, mouthY - ny * r1);
    ctx.lineTo(mouthX + nx * r1, mouthY + ny * r1);
    ctx.lineTo(throatX + nx * r0, throatY + ny * r0);
    ctx.closePath();
    const g = ctx.createLinearGradient(mouthX, mouthY, throatX, throatY);
    g.addColorStop(0, pal.glassHi);
    g.addColorStop(0.4, pal.glass);
    g.addColorStop(1, `${col}33`);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = pal.brass;
    ctx.lineWidth = 2.2 * u;
    ctx.stroke();
    // beads inside the horn
    for (let b = 0; b < 2; b++) {
      const t = 0.32 + b * 0.34 + 0.05 * Math.sin(time * 1.4 + k * 1.3 + b);
      const bx = throatX + (mouthX - throatX) * t;
      const by = throatY + (mouthY - throatY) * t;
      ctx.beginPath();
      ctx.arc(bx, by, (3.2 + b * 1.1) * u, 0, Math.PI * 2);
      ctx.fillStyle = col;
      glow(ctx, col, 8 * u);
      ctx.fill();
      noGlow(ctx);
    }
    // brass lip at the mouth
    ctx.save();
    ctx.translate(mouthX, mouthY);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(0, 0, r1 + 1.5 * u, r1 * 0.34, 0, 0, Math.PI * 2);
    ctx.fillStyle = `${col}22`;
    ctx.fill();
    ctx.strokeStyle = pal.brassHi;
    ctx.lineWidth = 3.4 * u;
    ctx.stroke();
    ctx.restore();
  }

  // manifold hub
  ctx.beginPath();
  ctx.arc(cx, hubY, 24 * u, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, cx, hubY, 24 * u, pal.graphiteHi, pal.graphiteLo);
  ctx.fill();
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 3.5 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, hubY, 7.5 * u, 0, Math.PI * 2);
  ctx.fillStyle = col;
  glow(ctx, col, 10 * u);
  ctx.fill();
  noGlow(ctx);
  if (selected) selectedHalo(c, cx, railY - 90 * u, 92 * u, col);
  ctx.restore();
}

/** The Store mechanism: a graphite drum with brass hour grooves and a glass buffer window. */
function drawStore(c: Ctx, cx: number, state: number, selected: boolean) {
  const { ctx, u, pal, railY } = c;
  const col = stateColour(state, pal);
  const alpha = stateAlpha(state);
  const top = railY - 128 * u;
  const bottom = railY - 6 * u;
  const w = 116 * u;
  const x = cx - w / 2;
  ctx.save();
  ctx.globalAlpha = alpha;

  // drum body
  rr(ctx, x, top, w, bottom - top, 16 * u);
  const body = ctx.createLinearGradient(x, 0, x + w, 0);
  body.addColorStop(0, pal.graphiteLo);
  body.addColorStop(0.35, pal.graphiteHi);
  body.addColorStop(0.7, pal.graphite);
  body.addColorStop(1, pal.graphiteLo);
  ctx.fillStyle = body;
  ctx.fill();

  // brass hour grooves
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 3 * u;
  for (let k = 0; k < 3; k++) {
    const y = bottom - 16 * u - k * 17 * u;
    ctx.beginPath();
    ctx.moveTo(x + 2 * u, y);
    ctx.lineTo(x + w - 2 * u, y);
    ctx.stroke();
  }

  // glass buffer window
  const wx = cx - 46 * u;
  const wy = top + 20 * u;
  const ww = 92 * u;
  const wh = 50 * u;
  rr(ctx, wx, wy, ww, wh, 10 * u);
  ctx.fillStyle = pal.glass;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const level = state < 0.5 ? 0.38 : state < 1.5 ? 0.78 : state < 2.5 ? 0.46 : 0.16;
  const fillH = wh * level;
  const fill = ctx.createLinearGradient(0, wy + wh - fillH, 0, wy + wh);
  fill.addColorStop(0, col);
  fill.addColorStop(1, `${col}88`);
  ctx.fillStyle = fill;
  ctx.fillRect(wx, wy + wh - fillH, ww, fillH);
  // stacked brass plates inside the glass
  ctx.fillStyle = pal.brassHi;
  for (let k = 0; k < 2; k++) ctx.fillRect(wx + 12 * u, wy + wh - fillH - (k + 1) * 10 * u, ww - 24 * u, 2.2 * u);
  ctx.restore();
  ctx.strokeStyle = pal.brassHi;
  ctx.lineWidth = 2 * u;
  rr(ctx, wx, wy, ww, wh, 10 * u);
  ctx.stroke();
  // glass sheen
  ctx.beginPath();
  ctx.moveTo(wx + 10 * u, wy + 4 * u);
  ctx.lineTo(wx + 24 * u, wy + 4 * u);
  ctx.lineTo(wx + 12 * u, wy + wh - 6 * u);
  ctx.lineTo(wx + 4 * u, wy + wh - 6 * u);
  ctx.closePath();
  ctx.fillStyle = pal.glassHi;
  ctx.fill();

  // ceramic cap + knob
  ctx.beginPath();
  ctx.ellipse(cx, top + 6 * u, 58 * u, 13 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, cx - 16 * u, top, 60 * u, pal.ceramic, pal.ceramicLo);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, top + 2 * u, 8 * u, 0, Math.PI * 2);
  ctx.fillStyle = pal.brass;
  ctx.fill();

  // signal lamp
  ctx.beginPath();
  ctx.arc(cx + 36 * u, top - 6 * u, 5.5 * u, 0, Math.PI * 2);
  ctx.fillStyle = col;
  glow(ctx, col, 12 * u);
  ctx.fill();
  noGlow(ctx);
  if (selected) selectedHalo(c, cx, railY - 68 * u, 82 * u, col);
  ctx.restore();
}

/** The Clean mechanism: a sieve ring with a brass grid, glass membrane and reject chute. */
function drawClean(c: Ctx, cx: number, state: number, selected: boolean) {
  const { ctx, u, pal, railY } = c;
  const col = stateColour(state, pal);
  const alpha = stateAlpha(state);
  const cy = railY - 82 * u;
  const R = 56 * u;
  ctx.save();
  ctx.globalAlpha = alpha;

  // outer graphite ring
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = pal.graphite;
  ctx.lineWidth = 13 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R - 8 * u, 0, Math.PI * 2);
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 2.4 * u;
  ctx.stroke();
  // glass membrane
  ctx.beginPath();
  ctx.arc(cx, cy, R - 10 * u, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, cx, cy, R, `${col}30`, pal.glass);
  ctx.fill();
  // brass grid
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R - 11 * u, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = pal.brassHi;
  ctx.lineWidth = 2.6 * u;
  const step = 22 * u;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * step, cy - R);
    ctx.lineTo(cx + i * step, cy + R);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - R, cy + i * step);
    ctx.lineTo(cx + R, cy + i * step);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, 5 * u, 0, Math.PI * 2);
  ctx.fillStyle = pal.brass;
  ctx.fill();

  // reject chute (angled down-right)
  ctx.save();
  ctx.translate(cx + 18 * u, railY - 34 * u);
  ctx.rotate(0.42);
  rr(ctx, 0, -9 * u, 48 * u, 18 * u, 6 * u);
  ctx.fillStyle = pal.graphite;
  ctx.fill();
  ctx.strokeStyle = pal.graphiteHi;
  ctx.lineWidth = 1.6 * u;
  ctx.stroke();
  rr(ctx, 44 * u, -12 * u, 6 * u, 24 * u, 3 * u);
  ctx.fillStyle = pal.brassHi;
  ctx.fill();
  ctx.restore();
  // reject beads below the chute
  const beads = state > 0.5 && state < 2.5 ? 5 : 3;
  for (let k = 0; k < beads; k++) {
    ctx.beginPath();
    ctx.arc(cx + 58 * u + k * 11 * u, railY - 22 * u + k * 6 * u, 4.4 * u, 0, Math.PI * 2);
    ctx.fillStyle = state < 1.5 ? pal.amber : pal.grey;
    ctx.fill();
  }
  if (selected) selectedHalo(c, cx, cy, R + 16 * u, col);
  ctx.restore();
}

/** The Analyse mechanism: a brass edge cage with a glazed core, filament and satellites. */
function drawAnalyse(c: Ctx, cx: number, state: number, selected: boolean) {
  const { ctx, u, pal, railY, time } = c;
  const col = stateColour(state, pal);
  const alpha = stateAlpha(state);
  const cy = railY - 84 * u;
  ctx.save();
  ctx.globalAlpha = alpha;

  // gyro + outer rings
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.42);
  ctx.beginPath();
  ctx.ellipse(0, 0, 68 * u, 19 * u, 0, 0, Math.PI * 2);
  ctx.strokeStyle = pal.graphite;
  ctx.lineWidth = 5 * u;
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.85);
  ctx.beginPath();
  ctx.ellipse(0, 0, 76 * u, 22 * u, 0, 0, Math.PI * 2);
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 2.4 * u;
  ctx.stroke();
  ctx.restore();

  // cage vertices (an octahedron seen in perspective)
  const V: [number, number][] = [
    [0, -54], [0, 54], [-56, 4], [56, 4], [-22, 24], [22, -24],
  ];
  const edges: [number, number][] = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [2, 5], [3, 4], [3, 5]];
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 3.6 * u;
  ctx.lineCap = 'round';
  for (const [a, b] of edges) {
    ctx.beginPath();
    ctx.moveTo(cx + V[a][0] * u, cy + V[a][1] * u);
    ctx.lineTo(cx + V[b][0] * u, cy + V[b][1] * u);
    ctx.stroke();
  }
  ctx.fillStyle = pal.ceramic;
  for (const [vx, vy] of V) {
    ctx.beginPath();
    ctx.arc(cx + vx * u, cy + vy * u, 6.2 * u, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineCap = 'butt';

  // glass core with filament and satellites
  ctx.beginPath();
  ctx.arc(cx, cy, 22 * u, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, cx, cy, 22 * u, pal.glassHi, `${col}55`);
  ctx.fill();
  ctx.strokeStyle = pal.brassHi;
  ctx.lineWidth = 1.8 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 6.5 * u, 0, Math.PI * 2);
  ctx.fillStyle = col;
  glow(ctx, col, 12 * u);
  ctx.fill();
  noGlow(ctx);
  for (let k = 0; k < 3; k++) {
    const a = k * 2.0944 + 0.4 + time * 0.5;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 13 * u, cy + Math.sin(a) * 13 * u, 2.6 * u, 0, Math.PI * 2);
    ctx.fillStyle = pal.ceramic;
    ctx.fill();
  }
  if (selected) selectedHalo(c, cx, cy, 82 * u, col);
  ctx.restore();
}

/** The Deliver mechanism: an emitter wheel — five tapered vanes with glass tips, brass rims. */
function drawDeliver(c: Ctx, cx: number, state: number, selected: boolean) {
  const { ctx, u, pal, railY } = c;
  const col = stateColour(state, pal);
  const alpha = stateAlpha(state);
  const cy = railY - 84 * u;
  ctx.save();
  ctx.globalAlpha = alpha;

  // brass rims
  ctx.beginPath();
  ctx.arc(cx, cy, 64 * u, 0, Math.PI * 2);
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 2.4 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 40 * u, 0, Math.PI * 2);
  ctx.strokeStyle = pal.brassLo;
  ctx.lineWidth = 1.6 * u;
  ctx.setLineDash([4 * u, 4 * u]);
  ctx.stroke();
  ctx.setLineDash([]);

  // five tapered vanes
  for (let k = 0; k < 5; k++) {
    const a = 0.45 + k * 0.545;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(14 * u, -4 * u);
    ctx.lineTo(56 * u, -6.5 * u);
    ctx.quadraticCurveTo(62 * u, 0, 56 * u, 6.5 * u);
    ctx.lineTo(14 * u, 4 * u);
    ctx.closePath();
    const g = ctx.createLinearGradient(14 * u, 0, 62 * u, 0);
    g.addColorStop(0, pal.ceramicLo);
    g.addColorStop(0.55, pal.ceramic);
    g.addColorStop(1, pal.ceramicLo);
    ctx.fillStyle = g;
    ctx.fill();
    // glass tip bead
    ctx.beginPath();
    ctx.arc(68 * u, 0, 5.4 * u, 0, Math.PI * 2);
    ctx.fillStyle = col;
    glow(ctx, col, 10 * u);
    ctx.fill();
    noGlow(ctx);
    ctx.restore();
  }

  // hub
  ctx.beginPath();
  ctx.arc(cx, cy, 17 * u, 0, Math.PI * 2);
  ctx.fillStyle = radial(ctx, cx, cy, 17 * u, pal.graphiteHi, pal.graphiteLo);
  ctx.fill();
  ctx.strokeStyle = pal.brass;
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 5 * u, 0, Math.PI * 2);
  ctx.fillStyle = pal.brassHi;
  ctx.fill();
  if (selected) selectedHalo(c, cx, cy, 78 * u, col);
  ctx.restore();
}

function selectedHalo(c: Ctx, cx: number, cy: number, radius: number, col: string) {
  const { ctx, u, pal } = c;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.6 * u;
  ctx.setLineDash([3 * u, 5 * u]);
  ctx.stroke();
  ctx.restore();
  void pal;
}

/** Failed / degraded beacon above a mechanism so state is legible without colour alone. */
function drawStateBadge(c: Ctx, cx: number, topY: number, state: number) {
  if (state < 0.5 || state > 2.5) return;
  const { ctx, u, pal } = c;
  const col = state < 1.5 ? pal.amber : pal.red;
  const y = topY - 16 * u;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, y, 10 * u, 0, Math.PI * 2);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.fillStyle = pal.bg1;
  ctx.font = `${state < 1.5 ? '600' : '700'} ${13 * u}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(state < 1.5 ? '~' : '!', cx, y + 0.5 * u);
  ctx.restore();
}

export function drawMechanisms2D(ctx: CanvasRenderingContext2D, frame: Stage2DFrame) {
  const { width: w, height: h, dark, time, states, focus, selected } = frame;
  const pal = PALETTE[dark ? 'dark' : 'light'];
  ctx.clearRect(0, 0, w, h);

  // studio backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, pal.bg0);
  bg.addColorStop(0.72, pal.bg1);
  bg.addColorStop(1, pal.bg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const railY = h * (focus !== null ? 0.70 : (frame.railY ?? 0.66));
  const u = focus !== null ? Math.min(w / 380, h / 330) : w / 1000;

  // floor shadow under the rail
  const shadow = ctx.createRadialGradient(w / 2, railY + 10 * u, 10 * u, w / 2, railY + 10 * u, w * 0.36);
  shadow.addColorStop(0, pal.floor);
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(0, railY + 10 * u);
  ctx.scale(1, 0.28);
  ctx.translate(0, -(railY + 10 * u));
  ctx.fillStyle = shadow;
  ctx.fillRect(w * 0.12, railY - 20 * u, w * 0.76, 260 * u);
  ctx.restore();

  const draw = [drawCollect, drawStore, drawClean, drawAnalyse, drawDeliver];
  const xs = frame.xs.map(x => x * w);

  if (focus !== null) {
    const cx = w / 2;
    // a short rail under the focused mechanism
    const railHalf = 150 * u;
    const railH = 18 * u;
    const g = ctx.createLinearGradient(0, railY - railH, 0, railY + railH);
    g.addColorStop(0, pal.graphiteHi);
    g.addColorStop(0.5, pal.graphite);
    g.addColorStop(1, pal.graphiteLo);
    rr(ctx, cx - railHalf, railY - railH / 2, railHalf * 2, railH, railH / 2);
    ctx.fillStyle = g;
    ctx.fill();
    const sc = stateColour(states[focus] ?? 0, pal);
    ctx.save();
    ctx.shadowColor = sc;
    ctx.shadowBlur = 14 * u;
    rr(ctx, cx - railHalf + 10 * u, railY - 2.5 * u, railHalf * 2 - 20 * u, 5 * u, 2.5 * u);
    ctx.fillStyle = sc;
    ctx.fill();
    ctx.restore();
    draw[focus]({ ctx, u, pal, time, railY }, cx, states[focus] ?? 0, selected === focus);
    drawStateBadge({ ctx, u, pal, time, railY }, cx, railY - 168 * u, states[focus] ?? 0);
    return;
  }

  // rail body
  const railH = 22 * u;
  const x0 = xs[0] - 0.15 * w;
  const x1 = xs[4] + 0.15 * w;
  const rg = ctx.createLinearGradient(0, railY - railH, 0, railY + railH);
  rg.addColorStop(0, pal.graphiteHi);
  rg.addColorStop(0.45, pal.graphite);
  rg.addColorStop(1, pal.graphiteLo);
  rr(ctx, x0, railY - railH / 2, x1 - x0, railH, railH / 2);
  ctx.fillStyle = rg;
  ctx.fill();
  // brass end caps
  ctx.fillStyle = pal.brass;
  rr(ctx, x0 - 4 * u, railY - railH / 2 - 2 * u, 10 * u, railH + 4 * u, 4 * u);
  ctx.fill();
  rr(ctx, x1 - 6 * u, railY - railH / 2 - 2 * u, 10 * u, railH + 4 * u, 4 * u);
  ctx.fill();

  // emissive strip, one segment per stage
  const bounds = [x0 + 8 * u];
  for (let i = 0; i < 4; i++) bounds.push((xs[i] + xs[i + 1]) / 2);
  bounds.push(x1 - 8 * u);
  for (let i = 0; i < 5; i++) {
    const col = stateColour(states[i] ?? 0, pal);
    ctx.save();
    if (states[i] === 0) {
      ctx.shadowColor = col;
      ctx.shadowBlur = 10 * u;
    }
    ctx.fillStyle = col;
    ctx.globalAlpha = stateAlpha(states[i] ?? 0);
    rr(ctx, bounds[i], railY - 2.6 * u, bounds[i + 1] - bounds[i] - 2 * u, 5.2 * u, 2.6 * u);
    ctx.fill();
    ctx.restore();
  }

  // flow beads: no bead passes a failed stage boundary
  let stopAt = x1;
  for (let i = 0; i < 5; i++) if (states[i] === 2) { stopAt = xs[i] - 6 * u; break; }
  const startX = x0 + 14 * u;
  const span = stopAt - startX;
  const beads = 14;
  for (let i = 0; i < beads; i++) {
    const cycle = ((i / beads) + time * 0.055) % 1;
    const bx = startX + cycle * span;
    // find the stage segment for colour
    let seg = 0;
    for (let k = 0; k < 5; k++) if (bx >= bounds[k]) seg = k;
    const col = stateColour(states[seg] ?? 0, pal);
    const fade = Math.min(1, Math.min(cycle, 1 - cycle) * 10);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 9 * u;
    ctx.beginPath();
    ctx.arc(bx, railY - 7 * u, 3.4 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(bx, railY - 7 * u, 1.3 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // mechanisms
  const tops = [railY - 150 * u, railY - 138 * u, railY - 144 * u, railY - 142 * u, railY - 152 * u];
  for (let i = 0; i < 5; i++) {
    draw[i]({ ctx, u, pal, time, railY }, xs[i], states[i] ?? 0, selected === i);
    drawStateBadge({ ctx, u, pal, time, railY }, xs[i], tops[i], states[i] ?? 0);
  }

  // faint vignette in dark mode
  if (dark) {
    const vg = ctx.createRadialGradient(w / 2, h * 0.5, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }
}
