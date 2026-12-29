/** Pebble — Canvas 2D fallback renderer for the Lens companion.
 *
 * The same deterministic look table as the shader (uEye, uAspect, uLook, uLean, uLift, uState),
 * drawn as a satin ceramic pod with a bolted optical visor, two signal eyes, brass fins and a
 * lamp bead. Eight states stay distinguishable at 40 px through eye shape, visor height, body
 * lean and lamp tone — never colour alone.
 */

import type { PebbleLook, PebbleTone } from './pebble-state.ts';

const TONE: Record<PebbleTone, { dark: string; light: string }> = {
  aqua: { dark: '#6fe7d0', light: '#0f8078' },
  amber: { dark: '#ffb05c', light: '#b0620d' },
  red: { dark: '#ff8b7d', light: '#b2332a' },
};

function toneColour(tone: PebbleTone, dark: boolean): string {
  return TONE[tone][dark ? 'dark' : 'light'];
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export type Pebble2DFrame = {
  width: number;
  height: number;
  dark: boolean;
  look: PebbleLook;
  /** Shared clock for the slow visor micro-motion (0 when reduced motion). */
  time: number;
};

export function drawPebble2D(ctx: CanvasRenderingContext2D, frame: Pebble2DFrame) {
  const { width, height, dark, look } = frame;
  const size = Math.min(width, height);
  const s = size / 200;
  const small = size < 72;
  const ox = (width - size) / 2;
  const oy = (height - size) / 2;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(s, s);

  const accent = toneColour(look.tone, dark);
  const glow = look.glow;
  const leanRad = look.lean * 0.55;
  const lift = look.lift * 120;
  const bodyCx = 100;
  const bodyCy = 108 - lift;
  const visorUp = look.state === 1 || look.state === 7 ? -5 : look.state === 4 || look.state === 6 ? 7 : 0;
  const visorY = bodyCy - 20 + visorUp;
  const boost = small ? 2.0 : 1;

  // base plate so the pod never floats
  ctx.beginPath();
  ctx.ellipse(100, 166, 44, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = dark ? '#1c282a' : '#6c7777';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(100, 163, 34, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = dark ? '#33464a' : '#97a3a2';
  ctx.fill();

  ctx.save();
  ctx.translate(bodyCx, bodyCy);
  ctx.rotate(leanRad);
  ctx.translate(-bodyCx, -bodyCy);

  // brass side fins
  ctx.fillStyle = dark ? '#c9964e' : '#a8762a';
  rr(ctx, 22, bodyCy - 8, 20, 34, 7);
  ctx.fill();
  rr(ctx, 158, bodyCy - 8, 20, 34, 7);
  ctx.fill();
  ctx.fillStyle = dark ? '#ecc47f' : '#cfa55e';
  rr(ctx, 25, bodyCy - 5, 6, 26, 3);
  ctx.fill();
  rr(ctx, 161, bodyCy - 5, 6, 26, 3);
  ctx.fill();

  // ceramic shell
  const shell = ctx.createRadialGradient(bodyCx - 22, bodyCy - 26, 6, bodyCx, bodyCy, 70);
  shell.addColorStop(0, '#fbfaf5');
  shell.addColorStop(0.55, dark ? '#d9d6cc' : '#eeede6');
  shell.addColorStop(1, dark ? '#9d9b92' : '#bdbbb1');
  ctx.beginPath();
  ctx.ellipse(bodyCx, bodyCy, 62, 48, 0, 0, Math.PI * 2);
  ctx.fillStyle = shell;
  ctx.fill();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(11,20,22,0.10)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // signal lamp stem + bead
  ctx.fillStyle = dark ? '#c9964e' : '#a8762a';
  rr(ctx, 132, bodyCy - 56, 7, 16, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(135.5, bodyCy - 58, small ? 7.5 : 6.5, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 10 * glow;
  ctx.fill();
  ctx.restore();

  // visor: brass frame, graphite bezel, coated glass, two signal eyes
  ctx.fillStyle = dark ? '#c9964e' : '#a8762a';
  rr(ctx, bodyCx - 46, visorY - 19, 92, 38, 11);
  ctx.fill();
  ctx.fillStyle = dark ? '#1a2426' : '#2e3a3c';
  rr(ctx, bodyCx - 38, visorY - 12, 76, 24, 7);
  ctx.fill();
  const glass = ctx.createLinearGradient(0, visorY - 11, 0, visorY + 11);
  glass.addColorStop(0, dark ? 'rgba(66, 118, 116, 0.95)' : 'rgba(99, 150, 146, 0.95)');
  glass.addColorStop(1, dark ? 'rgba(15, 44, 46, 0.95)' : 'rgba(39, 92, 90, 0.95)');
  rr(ctx, bodyCx - 34, visorY - 10, 68, 20, 5);
  ctx.fillStyle = glass;
  ctx.fill();

  // eyes: shape (eye x aspect), gaze (look) and per-state geometry
  const eyeR = look.eye * 100 * boost;
  const eyeRy = Math.max(small ? 1.9 : 1.4, look.eye * look.aspect * 100 * boost);
  const gaze = look.look * (small ? 13 : 20 + (look.state === 3 ? -10 : 0));
  const eyeY = visorY + (look.state === 4 ? 1.5 : look.state === 6 ? 2.5 : 0);
  const slit = look.aspect <= 0.45;
  const halfLid = look.aspect > 0.45 && look.aspect < 0.7;
  for (let k = 0; k < 2; k++) {
    const side = k === 0 ? -1 : 1;
    const scale = look.state === 1 ? (k === 0 ? 0.86 : 1.12) : 1;
    const ex = bodyCx + side * (small ? 15 : 20) + gaze;
    const rx = eyeR * scale;
    const ry = Math.min(eyeRy, rx);
    ctx.save();
    ctx.beginPath();
    if (halfLid) {
      // half-lidded: an eye whose top is covered by a lid
      ctx.ellipse(ex, eyeY, rx, ry, 0, 0, Math.PI, false);
      ctx.lineTo(ex - rx, eyeY + ry * 0.55);
      ctx.closePath();
    } else if (slit) {
      ctx.ellipse(ex, eyeY, rx, Math.max(1.3, ry), 0, 0, Math.PI * 2);
    } else {
      ctx.ellipse(ex, eyeY, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = accent;
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 8 * glow;
    ctx.fill();
    ctx.restore();
    // catchlight on the larger states
    if (!small && !slit && !halfLid) {
      ctx.beginPath();
      ctx.arc(ex - rx * 0.3, eyeY - ry * 0.32, Math.max(1, rx * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
    }
    ctx.restore();
  }
  // visor glass highlight
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.moveTo(bodyCx - 30, visorY - 8);
  ctx.lineTo(bodyCx - 10, visorY - 8);
  ctx.lineTo(bodyCx - 22, visorY + 8);
  ctx.lineTo(bodyCx - 32, visorY + 8);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  ctx.restore();

  // visor bezel bolts do not read at 40 px
  if (!small) {
    ctx.fillStyle = dark ? '#ecc47f' : '#cfa55e';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(bodyCx + side * 44, visorY, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
