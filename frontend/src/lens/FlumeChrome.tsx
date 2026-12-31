import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Screen } from '../routes.ts';
import { applyTheme, readTheme } from '../theme.ts';
import { useDarkTheme } from './hooks.ts';

const THEME_KEY = 'livelens.theme';

/** Flume header: brand, primary navigation (Playground, Architecture, Onboarding, Workspace),
 * a context chip and the light / dark switch. */
export function FlumeHeader({ go, current, chip, overlay = false }: { go: (screen: Screen) => void; current: 'landing' | 'onboarding' | 'lab' | 'ws' | 'architecture'; chip?: ReactNode; overlay?: boolean }) {
  const link = (target: Screen) => (event: React.MouseEvent) => {
    event.preventDefault();
    go(target);
  };
  return (
    <header className={`fl-top${overlay ? ' fl-top--overlay' : ''}`}>
      <a className="fl-brand" href="#" onClick={link('landing')} aria-label="LiveLens home">
        <span className="fl-brand__mark" aria-hidden="true" />
        <span>LiveLens</span>
      </a>
      <nav className="fl-nav" aria-label="Primary">
        <a href="#architecture" aria-current={current === 'architecture' ? 'page' : undefined} onClick={link('architecture')}>Architecture</a>
        <a href="#lab" aria-current={current === 'lab' ? 'page' : undefined} onClick={link('lab')}>Lab</a>
        <a href="#onboarding" aria-current={current === 'onboarding' ? 'page' : undefined} onClick={link('onboarding')}>Onboarding</a>
        <a href="#ws" aria-current={current === 'ws' ? 'page' : undefined}>Workspace</a>
        <a href="#ws?view=runs">Recorded runs</a>
      </nav>
      <span className="fl-top__spacer" />
      {chip}
      <FlumeThemeToggle />
      {/* Below the desktop breakpoint the primary row is hidden, so the same destinations stay
          reachable as one scrollable strip under the header instead of a hidden menu. */}
      <nav className="fl-nav-strip" aria-label="Sections">
        <a href="#architecture" aria-current={current === 'architecture' ? 'page' : undefined} onClick={link('architecture')}>Architecture</a>
        <a href="#lab" aria-current={current === 'lab' ? 'page' : undefined} onClick={link('lab')}>Lab</a>
        <a href="#onboarding" aria-current={current === 'onboarding' ? 'page' : undefined} onClick={link('onboarding')}>Onboarding</a>
        <a href="#ws" aria-current={current === 'ws' ? 'page' : undefined} onClick={link('ws')}>Workspace</a>
        <a href="#ws?view=runs">Recorded runs</a>
      </nav>
    </header>
  );
}

export function FlumeThemeToggle() {
  const dark = useDarkTheme();
  const [theme, setTheme] = useState(readTheme);
  useEffect(() => {
    if (theme === 'light' || theme === 'dark') applyTheme(theme);
    try {
      const onStorage = () => setTheme(readTheme());
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    } catch {
      return;
    }
  }, []);
  const next = dark ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="fl-theme"
      data-testid="flume-theme-toggle"
      aria-label={`Appearance: ${dark ? 'Nightwater (dark)' : 'Daylight (light)'}. Switch to ${next}.`}
      title={`Appearance: ${dark ? 'Nightwater' : 'Daylight'} — switch to ${next}`}
      onClick={() => {
        applyTheme(next);
        setTheme(next);
        try { localStorage.setItem(THEME_KEY, next); } catch { /* storage unavailable */ }
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        {dark ? (
          <>
            <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 2.4a5.6 5.6 0 0 1 0 11.2z" fill="currentColor" />
          </>
        ) : (
          <>
            <circle cx="8" cy="8" r="3.2" fill="currentColor" />
            <path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3 3l1.3 1.3M11.7 11.7 13 13M13 3l-1.3 1.3M4.3 11.7 3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
      </svg>
      <span>{dark ? 'Nightwater' : 'Daylight'}</span>
    </button>
  );
}

export function FlumeFooter() {
  return (
    <footer className="fl-foot">
      <span>LiveLens · Flume · local-first pipeline observability</span>
      <span>Static page — no backend is called. The workspace connects to your own read-only API.</span>
    </footer>
  );
}
