import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Brand, ThemeToggle } from './ThemeToggle';
import { BUILD_ID } from './buildId';
import { SlidingIndicator } from './motion-ui';
import type { Screen } from './routes';

/** Shared header/footer for the two backend-free public surfaces: `/` and playground. */
export function PublicShell({ screen, go, children }: { screen: Screen; go: (screen: Screen) => void; children: ReactNode }) {
  const link = (target: Screen) => (event: React.MouseEvent) => { event.preventDefault(); go(target); };
  const navRef = useRef<HTMLElement>(null);
  return (
    <div className="public">
      <header className="public-bar">
        <Brand home={() => go('landing')} />
        <span className="spacer" />
        <nav className="public-nav" aria-label="Sections" ref={navRef}>
          <SlidingIndicator containerRef={navRef} activeSelector={'a[aria-current="page"]'} activeKey={screen} className="nav-underline" />
          <a href="#playground" aria-current={screen === 'playground' ? 'page' : undefined} onClick={link('playground')}>Playground</a>
          <a href="#home" onClick={link('home')}>Workspace <span className="entry-req muted entry-req-full">· needs a local runtime</span><span className="entry-req muted entry-req-short">· local</span></a>
        </nav>
        <ThemeToggle />
      </header>
      {children}
      <footer className="public-foot">
        <span>LiveLens · local-first pipeline observability</span>
        <span className="muted">Runs with no backend on this page; the workspace connects to your own read-only API.</span>
        <span className="public-build mono muted" data-testid="build-id">build {BUILD_ID}</span>
      </footer>
    </div>
  );
}
