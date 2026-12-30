import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Landing } from './routes/Landing';
const Onboarding = lazy(() => import('./routes/Onboarding').then(m => ({ default: m.Onboarding })));
const Lab = lazy(() => import('./routes/Lab').then(m => ({ default: m.Lab })));
const WorkspaceV2 = lazy(() => import('./routes/Workspace').then(m => ({ default: m.Workspace })));
const Playground = lazy(() => import('./routes/Playground').then(m => ({ default: m.Playground })));
const Workspace = lazy(() => import('./workspace-app').then(m => ({ default: m.Workspace })));
import { RouteEntrance } from './motion-ui';
import { PublicShell } from './PublicShell';
import { screenFromHash, hashForScreen, readHash, routeIdentity, documentTitle, foldedHash } from './routes';
import type { WorkspaceRoute, Screen } from './routes';
import '../../design-system/tokens.css';
import './style-flume.css';
import './style-lab.css';
import './style-ws.css';

let v1CssLoaded = false;
const loadV1Css = () => (v1CssLoaded
  ? Promise.resolve(undefined)
  : import('./style.css').then(() => { v1CssLoaded = true; return undefined; }));

function RouteLoading({ label }: { label: string }) {
  return <div role="status" aria-live="polite" style={{ padding: 'var(--space-6, 24px)', fontSize: '0.875rem', color: 'var(--text-muted, #6b7280)' }}>{label}</div>;
}

/** Rewrites a folded V1 hash to its V2 destination before the route is resolved, so a old
 * deep link lands on the workspace instead of a retired screen. */
function settleHash(): string {
  const folded = foldedHash(location.hash);
  if (folded) {
    history.replaceState(null, '', `${location.pathname}${location.search}#${folded}`);
    return `#${folded}`;
  }
  return location.hash;
}

function App() {
  const [screen, setScreen] = useState<Screen>(() => screenFromHash(settleHash()));
  // The entrance is keyed on the full route identity, not the parent screen: the playground's
  // checker is a route of its own, so moving to it (and back) replays the entrance.
  const [routeKey, setRouteKey] = useState(() => routeIdentity(screenFromHash(location.hash), location.hash));
  useEffect(() => {
    const onHash = () => {
      const hash = settleHash();
      const next = screenFromHash(hash);
      setScreen(next);
      setRouteKey(routeIdentity(next, hash));
    };
    addEventListener('hashchange', onHash);
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const root = document.getElementById('root');
    if (root) root.dataset.route = screen;
    document.documentElement.dataset.route = screen;
  }, [screen]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);
  useEffect(() => {
    document.title = documentTitle(screen, location.hash);
    const onHash = () => { document.title = documentTitle(screenFromHash(location.hash), location.hash); };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [screen]);
  useEffect(() => {
    const root = document.getElementById('root');
    const sync = () => {
      const route = screen === 'playground'
        ? (readHash(location.hash).startsWith('playground/architecture') ? 'playground/architecture' : 'playground')
        : screen;
      if (root) root.dataset.route = route;
    };
    sync();
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, [screen]);
  const go = (next: Screen) => {
    const hash = hashForScreen(next);
    if (readHash(location.hash) !== hash) {
      if (hash === '') {
        history.pushState(null, '', location.pathname + location.search);
      } else {
        location.hash = hash;
      }
    }
    setScreen(next);
    setRouteKey(routeIdentity(next, hash));
  };
  const needsV1Css = screen !== 'landing' && screen !== 'onboarding' && screen !== 'lab' && screen !== 'ws';
  // The V1 stylesheet is a lazy chunk: load it whenever a V1 screen is reached, not only when the
  // first screen happened to be one, and remember it across navigations either way.
  const [v1CssReady, setV1CssReady] = useState(v1CssLoaded);
  useEffect(() => {
    if (needsV1Css && !v1CssReady) loadV1Css().then(() => setV1CssReady(true)).catch(() => setV1CssReady(true));
  }, [needsV1Css, v1CssReady]);
  if (needsV1Css && !v1CssReady) return <RouteLoading label="Loading…" />;
  if (screen === 'landing' || screen === 'onboarding' || screen === 'lab' || screen === 'ws') {
    // Flume surfaces bring their own header and footer; the playground keeps the V1 public
    // shell until Phase 2B rebuilds it in place.
    return (
      <RouteEntrance routeKey={routeKey}>
        <Suspense fallback={<RouteLoading label="Loading…" />}>
          {screen === 'landing' ? <Landing go={go} /> : screen === 'lab' ? <Lab go={go} /> : screen === 'ws' ? <WorkspaceV2 go={go} /> : <Onboarding go={go} />}
        </Suspense>
      </RouteEntrance>
    );
  }
  if (screen === 'playground') {
    return (
      <PublicShell screen={screen} go={go}>
        <RouteEntrance routeKey={routeKey}>
          <Suspense fallback={<RouteLoading label="Loading the playground…" />}>
            <Playground go={go} />
          </Suspense>
        </RouteEntrance>
      </PublicShell>
    );
  }
  return <Suspense fallback={<RouteLoading label="Loading the workspace…" />}><Workspace route={screen} go={go} /></Suspense>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
