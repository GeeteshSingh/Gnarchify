/* Shared UI helpers: theme toggle, formatters, state vocabulary. */
(function () {
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STATE_TONE = {
    working: 'healthy', healthy: 'healthy', degraded: 'degraded', failed: 'failed',
    stale: 'stale', replaying: 'replaying', inactive: 'inactive', unknown: 'unknown',
  };
  const STATE_WORD = { working: 'Working', healthy: 'Healthy', degraded: 'Degraded', failed: 'Failed', stale: 'Stale', replaying: 'Replaying', inactive: 'Inactive', unknown: 'Unknown' };
  const STATE_GLYPH = { working: '●', healthy: '●', degraded: '▲', failed: '✕', stale: '◌', replaying: '↻', inactive: '○', unknown: '?' };

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('ll-theme', theme); } catch (e) { /* ignore */ }
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.setAttribute('aria-pressed', String(theme === 'dark'));
      const l = b.querySelector('[data-theme-label]');
      if (l) l.textContent = theme === 'dark' ? 'Chalk' : 'Nightwater';
    });
    document.dispatchEvent(new CustomEvent('ll-theme'));
  }

  function wireTheme() {
    const initial = document.documentElement.dataset.theme || 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      b.setAttribute('aria-pressed', String(initial === 'dark'));
      const l = b.querySelector('[data-theme-label]');
      if (l) l.textContent = initial === 'dark' ? 'Chalk' : 'Nightwater';
      b.addEventListener('click', () => {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      });
    });
  }

  window.UI = { fmt, esc, STATE_TONE, STATE_WORD, STATE_GLYPH, setTheme, wireTheme };
  if (document.readyState !== 'loading') wireTheme();
  else document.addEventListener('DOMContentLoaded', wireTheme);
})();

/* Soft page transitions, deferred loading bar, immediate link feedback (V1 interaction quality). */
(function () {
  function wireTransitions() {
    const bar = document.createElement('div');
    bar.className = 'loadbar';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    const timer = setTimeout(() => { if (document.readyState !== 'complete') bar.classList.add('is-on'); }, 150);
    window.addEventListener('load', () => { clearTimeout(timer); bar.classList.remove('is-on'); });

    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      let url;
      try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (document.documentElement.classList.contains('is-leaving')) return;
      e.preventDefault();
      a.dataset.pressed = 'true';
      document.documentElement.classList.add('is-leaving');
      setTimeout(() => { location.href = a.href; }, 140);
    });
    window.addEventListener('pageshow', (ev) => {
      if (ev.persisted) document.documentElement.classList.remove('is-leaving');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireTransitions);
  else wireTransitions();
})();
