#!/usr/bin/env node
/**
 * Brand-asset generator (GNAR-68). Renders the Open Graph card and the manifest icons from the
 * repo's own logo mark and design-system palette, using the headless Chrome already required by
 * the release gate. No image service, no new dependency.
 *
 *   CHROME=/usr/bin/google-chrome node scripts/generate-brand-assets.mjs
 *
 * Writes frontend/public/og-image.png (1200x630), icon-192.png and icon-512.png.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CHROME = process.env.CHROME || 'google-chrome';
const here = resolve(new URL('.', import.meta.url).pathname);
const pub = resolve(here, '../public');
const dir = mkdtempSync(join(tmpdir(), 'livelens-brand-'));

// Palette from design-system/tokens.json (light appearance): canvas #f5f5f7, panel #ffffff,
// ink primary #1d1d1f, ink secondary #4c4c53, focus ring / logo blue #0066cc.
const mark = (size, stroke) => `<svg viewBox="0 0 30 30" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="30" height="30" rx="8" fill="#0066cc"/><path d="M4 15h5l3-8 4 16 4-8h6" fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

const card = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { margin: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; }
  body { background: #f5f5f7; color: #1d1d1f; font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; justify-content: space-between; padding: 72px 80px; }
  .brand { display: flex; align-items: center; gap: 24px; }
  .word { font-size: 56px; font-weight: 700; letter-spacing: -0.02em; }
  h1 { font-size: 58px; line-height: 1.12; font-weight: 650; letter-spacing: -0.02em; max-width: 900px; }
  p { font-size: 30px; line-height: 1.4; color: #4c4c53; max-width: 900px; }
  .stages { display: flex; align-items: center; gap: 18px; font-size: 27px; font-weight: 600; color: #0066cc; }
  .stages span.sep { color: #9a9aa0; }
  .rule { height: 1px; background: #d5d7dc; margin: 30px 0; }
</style></head><body>
  <div class="brand">${mark(84, '#ffffff')}<span class="word">LiveLens</span></div>
  <div>
    <h1>Pipeline observability you can inspect</h1>
    <div class="rule"></div>
    <p>A five-stage playground, an architecture checker, and a verified recorded USGS run.</p>
  </div>
  <div class="stages"><span>record</span><span class="sep">&rarr;</span><span>bronze</span><span class="sep">&rarr;</span><span>silver</span><span class="sep">&rarr;</span><span>gold</span></div>
</body></html>`;

const icon = size => `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0}html,body{width:${size}px;height:${size}px;background:transparent}</style></head><body>${mark(size, '#ffffff')}</body></html>`;

function shoot(name, html, w, h) {
  const src = join(dir, `${name}.html`);
  writeFileSync(src, html);
  const png = join(dir, `${name}.png`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${w},${h}`, `--screenshot=${png}`, `file://${src}`], { stdio: 'ignore' });
  copyFileSync(png, join(pub, `${name}.png`));
  console.log(`wrote public/${name}.png ${w}x${h}`);
}

shoot('og-image', card, 1200, 630);
shoot('icon-192', icon(192), 192, 192);
shoot('icon-512', icon(512), 512, 512);
