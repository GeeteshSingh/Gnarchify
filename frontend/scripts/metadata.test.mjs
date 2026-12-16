import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Search metadata and brand-asset regressions (GNAR-68). Reads the checked-in source files, so
 * a missing description, a broken canonical/OG image, or a dropped favicon fails here first. */
const root = resolve(new URL('.', import.meta.url).pathname, '..');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const meta = name => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1];

test('the document declares lang and a product title', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>LiveLens — pipeline observability walkthrough<\/title>/);
});

test('one factual meta description describes the product', () => {
  const description = meta('description');
  assert.ok(description, 'meta description present');
  assert.ok(description.length >= 80 && description.length <= 200, `description length ${description.length}`);
  for (const term of ['five-stage playground', 'architecture checker', 'bronze', 'silver', 'gold', 'USGS']) assert.ok(description.includes(term), `description mentions ${term}`);
});

test('Open Graph and Twitter card metadata are complete', () => {
  assert.equal(meta('og:title'), 'LiveLens — pipeline observability you can inspect');
  assert.match(meta('og:description') || '', /five-stage playground/);
  assert.equal(meta('og:type'), 'website');
  assert.equal(meta('og:url'), 'https://livelens.pages.dev');
  assert.equal(meta('og:image'), 'https://livelens.pages.dev/og-image.png');
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.ok(meta('twitter:title') && meta('twitter:image'));
});

test('canonical link points at production', () => {
  assert.match(html, /<link rel="canonical" href="https:\/\/livelens\.pages\.dev" \/>/);
});

const pngSize = file => {
  const b = readFileSync(resolve(root, file));
  assert.equal(b.toString('latin1', 1, 4), 'PNG', `${file} is a PNG`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

test('branding assets referenced by the page exist with the right dimensions', () => {
  for (const asset of ['public/favicon.svg', 'public/favicon.ico', 'public/og-image.png', 'public/icon-192.png', 'public/icon-512.png', 'public/site.webmanifest', 'public/robots.txt']) {
    assert.ok(existsSync(resolve(root, asset)), `${asset} exists`);
  }
  assert.deepEqual(pngSize('public/og-image.png'), { w: 1200, h: 630 });
  assert.deepEqual(pngSize('public/icon-192.png'), { w: 192, h: 192 });
  assert.deepEqual(pngSize('public/icon-512.png'), { w: 512, h: 512 });
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg" \/>/);
  assert.match(html, /<link rel="icon" sizes="32x32" href="\/favicon\.ico" \/>/);
  assert.match(html, /<link rel="manifest" href="\/site\.webmanifest" \/>/);
});

test('manifest name, colours and icons match the LiveLens mark', () => {
  const manifest = JSON.parse(readFileSync(resolve(root, 'public/site.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'LiveLens');
  assert.equal(manifest.short_name, 'LiveLens');
  assert.equal(manifest.theme_color, '#0066cc');
  assert.equal(manifest.background_color, '#f5f5f7');
  assert.deepEqual(manifest.icons.map(i => i.sizes), ['192x192', '512x512', 'any']);
  assert.equal(meta('theme-color'), '#0066cc');
});

test('favicon.ico is a genuine ICO container with 16 and 32 px entries', () => {
  const b = readFileSync(resolve(root, 'public/favicon.ico'));
  assert.equal(b.readUInt16LE(0), 0, 'reserved');
  assert.equal(b.readUInt16LE(2), 1, 'type is 1 (icon)');
  const count = b.readUInt16LE(4);
  assert.equal(count, 2);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    const w = b.readUInt8(off), h = b.readUInt8(off + 1);
    assert.equal(b.readUInt16LE(off + 6), 32, 'bit count');
    const bytes = b.readUInt32LE(off + 8), imgOff = b.readUInt32LE(off + 12);
    assert.equal(b.toString('latin1', imgOff, imgOff + 8), '\x89PNG\r\n\x1a\n', 'entry payload is a PNG stream');
    assert.ok(imgOff + bytes <= b.length, 'entry stays inside the file');
    sizes.push([w, h]);
  }
  assert.deepEqual(sizes, [[16, 16], [32, 32]]);
});
