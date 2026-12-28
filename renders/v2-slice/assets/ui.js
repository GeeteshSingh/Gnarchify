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
