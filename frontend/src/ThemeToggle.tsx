import { useEffect, useState } from 'react';
import { applyTheme, readTheme } from './theme';
import type { Theme } from './theme';

/** Light / dark / system switch, shared by the public pages and the workspace. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const next: Theme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
  return (
    <button className="icon-button" onClick={() => setTheme(next)} aria-label={`Theme: ${theme}. Switch to ${next}.`} title={`Theme: ${theme}`}>
      {theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'}
    </button>
  );
}

export function Brand({ home }: { home: () => void }) {
  return (
    <a className="brand brand-link" href="#" onClick={event => { event.preventDefault(); home(); }}>
      <span className="logo" aria-hidden="true">
        <svg viewBox="0 0 30 30" width="28" height="28"><rect width="30" height="30" rx="8" className="logo-bg" /><path d="M4 15h5l3-8 4 16 4-8h6" className="logo-mark" /></svg>
      </span>
      LiveLens
    </a>
  );
}
