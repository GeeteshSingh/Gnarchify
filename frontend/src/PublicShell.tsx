import type { ReactNode } from 'react';
import { Brand, ThemeToggle } from './ThemeToggle';
import type { Screen } from './routes';

/** Shared header/footer for the two backend-free public surfaces: `/` and playground. */
export function PublicShell({ screen, go, children }: { screen: Screen; go: (screen: Screen) => void; children: ReactNode }) {
  const link = (target: Screen) => (event: React.MouseEvent) => { event.preventDefault(); go(target); };
  return (
    <div className="public">
      <header className="public-bar">
        <Brand home={() => go('landing')} />
        <span className="spacer" />
        <nav className="public-nav" aria-label="Sections">
          <a href="#playground" aria-current={screen === 'playground' ? 'page' : undefined} onClick={link('playground')}>Playground</a>
          <a href="#overview" onClick={link('overview')}>Workspace</a>
        </nav>
        <ThemeToggle />
      </header>
      {children}
      <footer className="public-foot">
        <span>LiveLens · local-first pipeline observability</span>
        <span className="muted">Runs with no backend on this page; the workspace connects to your own read-only API.</span>
      </footer>
    </div>
  );
}
