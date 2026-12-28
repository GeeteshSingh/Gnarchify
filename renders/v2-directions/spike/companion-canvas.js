/* Hand-written Canvas 2D 2.5D companion — no framework, no library. Lazy-loaded only by the spike page. */
(function () {
  const canvas = document.getElementById('c2d');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    document.documentElement.dataset.fallback = 'svg';
    const svg = document.getElementById('fallback');
    if (svg) svg.hidden = false;
    window.__spike = { mode: 'fallback', ms: performance.now() };
    return;
  }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = 260;
  canvas.width = size * dpr; canvas.height = size * dpr;
  ctx.scale(dpr, dpr);
  let t = 0, raf = 0, started = performance.now(), firstAt = 0;

  function draw(now) {
    const bob = reduce ? 0 : Math.sin(now / 900) * 2.4;
    const blink = reduce ? 1 : (Math.sin(now / 1300) > 0.97 ? 0.25 : 1);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(130, 126 + bob);
    // soft lens field
    const halo = ctx.createRadialGradient(0, 12, 18, 0, 12, 108);
    halo.addColorStop(0, 'rgba(95,216,197,0.22)');
    halo.addColorStop(1, 'rgba(95,216,197,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 12, 108, 0, Math.PI * 2); ctx.fill();
    // pebble body
    ctx.beginPath();
    ctx.moveTo(0, -86);
    ctx.bezierCurveTo(48, -86, 79, -40, 79, 7);
    ctx.bezierCurveTo(79, 58, 45, 92, 0, 92);
    ctx.bezierCurveTo(-45, 92, -79, 58, -79, 7);
    ctx.bezierCurveTo(-79, -40, -48, -86, 0, -86);
    ctx.closePath();
    const body = ctx.createLinearGradient(-50, -80, 60, 90);
    body.addColorStop(0, '#D2E9E8'); body.addColorStop(1, '#9CC7C3');
    ctx.fillStyle = body; ctx.fill();
    ctx.lineWidth = 2.4; ctx.strokeStyle = '#0E1F1E'; ctx.stroke();
    // valve cap
    ctx.beginPath(); ctx.roundRect(-16, -108, 32, 16, 5); ctx.fillStyle = '#FCFEFC'; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -108); ctx.lineTo(0, -96); ctx.stroke();
    // brass bezel
    ctx.beginPath(); ctx.arc(0, -2, 52, 0, Math.PI * 2);
    ctx.strokeStyle = '#9A4B12'; ctx.lineWidth = 3; ctx.setLineDash([34, 7]); ctx.stroke(); ctx.setLineDash([]);
    // lens rings
    ctx.beginPath(); ctx.arc(0, -2, 42, 0, Math.PI * 2); ctx.fillStyle = '#FCFEFC'; ctx.fill(); ctx.strokeStyle = '#0E1F1E'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -2, 22 * blink, 0, Math.PI * 2); ctx.fillStyle = '#0A6570'; ctx.fill();
    ctx.beginPath(); ctx.arc(-8, -11, 5.5, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
    if (!reduce) raf = requestAnimationFrame(draw);
    if (!firstAt) { firstAt = performance.now() - started; window.__spike = { mode: 'canvas2d', ms: firstAt, bytes: 0 }; }
  }
  // first frame painted synchronously on load; loop continues only when motion is allowed
  started = performance.now();
  draw(0);
  if (reduce) { firstAt = performance.now() - started; window.__spike = { mode: 'canvas2d', ms: firstAt }; }
})();
