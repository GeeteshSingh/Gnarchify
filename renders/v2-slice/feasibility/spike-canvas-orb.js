// Feasibility spike: the same orb idea in Canvas 2D (radial gradients, no real 3D).
(function () {
  const c = document.getElementById('orb');
  const s = 380;
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  const t0 = performance.now();
  let time = 0;
  function draw(t) {
    ctx.clearRect(0, 0, s, s);
    const cx = s / 2, cy = s / 2;
    const bob = Math.sin(t * 0.6) * 2;
    // shell
    let g = ctx.createRadialGradient(cx - 46, cy - 60 + bob, 12, cx, cy + bob, 150);
    g.addColorStop(0, '#f6f7f2'); g.addColorStop(0.62, '#c9d3cf'); g.addColorStop(1, '#8fa09c');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy + bob, 148, 0, Math.PI * 2); ctx.fill();
    // brass collar
    g = ctx.createLinearGradient(cx - 90, cy - 90, cx + 90, cy + 90);
    g.addColorStop(0, '#f3d39a'); g.addColorStop(0.5, '#b07a2e'); g.addColorStop(1, '#6f4713');
    ctx.strokeStyle = g; ctx.lineWidth = 22; ctx.beginPath(); ctx.arc(cx, cy + bob, 86, 0, Math.PI * 2); ctx.stroke();
    // glass
    g = ctx.createRadialGradient(cx - 22, cy - 26 + bob, 4, cx, cy + bob, 70);
    g.addColorStop(0, '#f7fbfa'); g.addColorStop(0.5, '#9fb9b3'); g.addColorStop(1, '#223436');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy + bob, 68, 0, Math.PI * 2); ctx.fill();
    // iris
    ctx.fillStyle = '#12201f'; ctx.beginPath(); ctx.arc(cx, cy + bob, 24 + Math.sin(t) * 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(cx - 24, cy - 30 + bob, 11, 0, Math.PI * 2); ctx.fill();
  }
  draw(0);
  window.__firstFrame = performance.now() - t0;
  let n = 0, tStart = 0;
  function loop(t) {
    if (!tStart) tStart = t;
    time = (t - tStart) / 1000;
    draw(time);
    n += 1;
    if (n === 31) window.__frameMs = (t - tStart) / 30;
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
