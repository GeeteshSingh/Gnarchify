import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadProjection } from './projection';
import type { Projection } from './projection';
import { loadReplay, ReplayError, REPLAY_FAILURES } from './replay';
import type { ReplayFailure } from './replay';
import { useObservation } from './useObservation';
import { Overview } from './routes/Overview';
import { Pipeline } from './routes/Pipeline';
import { Alerts } from './routes/Alerts';
import { Sources } from './routes/Sources';
import { Explore } from './routes/Explore';
import { Home } from './routes/Home';
import { Quarantine } from './routes/Quarantine';
import { Quality } from './routes/Quality';
import { Consumer } from './routes/Consumer';
import { SourceDetail } from './routes/SourceDetail';
import { Landing } from './routes/Landing';
import { Onboarding } from './routes/Onboarding';
import { Playground } from './routes/Playground';
import { Brand, ThemeToggle } from './ThemeToggle';
import { PublicShell } from './PublicShell';
import { ModeIndicator } from './ModeIndicator';
import { sources } from './observations';
import type { SourceId } from './observations';
import { dataModeLabel, loadIngestState } from './ingestState';
import type { IngestState } from './ingestState';
import { modeFromIngest } from './mode';
import type { DataMode } from './mode';
import { Panel, State, StatusTag, SkeletonRows } from './components';
import { PageHeading, Spinner } from './ui';
import { RouteEntrance, SlidingIndicator } from './motion-ui';
import { useDeferredFlag } from './motion';
import { RuntimeRequired } from './RuntimeRequired';
import { needsRuntimeExplanation } from './runtime';
import { viewFreshness } from './freshness';
import { screenFromHash, hashForScreen, readHash, hashQuery, routeIdentity, documentTitle, PRIMARY_NAV, ADVANCED_NAV, activeNavId, isAdvancedRoute } from './routes';
import type { WorkspaceRoute, Screen } from './routes';
import '../../design-system/tokens.css';
import './style.css';
import './style-flume.css';

const ICONS: Record<WorkspaceRoute, React.ReactNode> = {
  home: <><rect x="3" y="3" width="6" height="6" rx="1.5" /><rect x="11" y="3" width="6" height="6" rx="1.5" /><rect x="3" y="11" width="6" height="6" rx="1.5" /><rect x="11" y="11" width="6" height="6" rx="1.5" /></>,
  overview: <><path d="M3 16V8M10 16V4M17 16v-5" /></>,
  pipeline: <><rect x="2" y="2" width="6" height="6" rx="1.5" /><rect x="12" y="12" width="6" height="6" rx="1.5" /><path d="M8 5h7v7M5 8v7h7" /></>,
  explore: <><rect x="2.5" y="3" width="15" height="14" rx="2" /><path d="M2.5 7.5h15M8 7.5v9.5M12.5 7.5v9.5" /></>,
  sources: <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5" /></>,
  quarantine: <><path d="M3 5h14M6 5v11h8V5M8 8v5M12 8v5" /></>,
  quality: <><path d="M4 16V8M10 16V4M16 16v-6" /></>,
  consumers: <><circle cx="10" cy="10" r="6" /><path d="M10 4v6l4 2" /></>,
  alerts: <><path d="M4 14h12l-2-4V7a4 4 0 0 0-8 0v3zM8 17h4" /></>,
  replay: <><circle cx="10" cy="10" r="7" /><path d="M10 6v4l3 2" /></>,
  source: <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5" /></>,
};

const TITLES: Record<WorkspaceRoute, { eyebrow: string; title: string; lead: string }> = {
  home: { eyebrow: 'OVERVIEW', title: 'Overview', lead: 'What is happening now, what needs attention, and the next useful action.' },
  overview: { eyebrow: 'ACTIVITY', title: 'Activity and analytics', lead: 'Recorded activity detail, analytics and anomaly evidence behind the Overview.' },
  pipeline: { eyebrow: 'ARCHITECTURE', title: 'Data journey', lead: 'Every component the API can check, with the evidence behind its state.' },
  explore: { eyebrow: 'DATA EXPLORER', title: 'Explore data', lead: 'Bounded, read-only views of Bronze, Silver and Gold with server-side filters and safe CSV export.' },
  sources: { eyebrow: 'SOURCES', title: 'Sources', lead: 'Configure, validate, preview and run this workspace’s source adapters.' },
  quarantine: { eyebrow: 'EVIDENCE', title: 'Quarantine and dead letters', lead: 'Records the pipeline rejected, with the reason codes it recorded. Read-only.' },
  quality: { eyebrow: 'EVIDENCE', title: 'Data quality', lead: 'Named expectations decided by the counters the API returns. Read-only.' },
  consumers: { eyebrow: 'EVIDENCE', title: 'Consumer and recovery', lead: 'Consumer-group lag and recovery evidence where the API has it; “not measured” where it does not.' },
  alerts: { eyebrow: 'MONITORING', title: 'Alerts', lead: 'Anomaly evidence from recorded windows.' },
  replay: { eyebrow: 'RECORDED RUN', title: 'Recorded Run', lead: 'Verified artifacts from one recorded run, rendered without a live connection or scrubbable playback.' },
  source: { eyebrow: 'SOURCE INSPECTOR', title: 'Source detail', lead: 'Everything the API knows about one source, and where to go next.' },
};

const STALE_AFTER_MS = 60_000;

/** The mode chip is driven only by real state. While ingest state is unknown the chip
 * says so plainly instead of guessing a mode. */
function WorkspaceMode({ ingest }: { ingest: { state: IngestState | null; unavailable: boolean } }) {
  if (!ingest.state) {
    return <span className="badge" data-testid="data-mode-badge">{dataModeLabel(null, ingest.unavailable)}</span>;
  }
  const mode: DataMode = modeFromIngest(ingest.state.dataMode);
  const basis = ingest.state.dataModeSource === 'explicit' ? 'operator set' : 'derived from sources';
  return <ModeIndicator mode={mode} basis={basis} />;
}

const ADVANCED_KEY = 'livelens.rail.advanced';

function readAdvancedOpen(): boolean {
  try { return localStorage.getItem(ADVANCED_KEY) === 'open'; } catch { return false; }
}

function WorkspaceNav({ route, go }: { route: WorkspaceRoute; go: (screen: Screen) => void }) {
  const active = activeNavId(route);
  const advancedRoute = isAdvancedRoute(route);
  const railRef = useRef<HTMLElement | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(() => advancedRoute || readAdvancedOpen());
  useEffect(() => { if (advancedRoute) setAdvancedOpen(true); }, [advancedRoute]);
  // Below 1024px the rail is a horizontal scroller; bring the active tab fully into
  // view once per route change so a direct deep-link never hides the current screen.
  // Set scrollLeft directly (not scrollIntoView, whose nearest/center modes can leave the
  // last tab clipped by a few pixels) and clamp to the rail's real scroll range.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const scrollActive = () => {
      if (rail.scrollWidth <= rail.clientWidth) return;
      const item = rail.querySelector<HTMLElement>('.nav[aria-current="page"]');
      if (!item) return;
      const railRect = rail.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(rail).paddingRight) || 0;
      let target = rail.scrollLeft;
      if (itemRect.left < railRect.left) target -= railRect.left - itemRect.left + pad;
      else if (itemRect.right > railRect.right) target += itemRect.right - railRect.right + pad;
      rail.scrollLeft = Math.max(0, Math.min(target, rail.scrollWidth - rail.clientWidth));
    };
    // The rail's max scroll and the item's box settle after fonts and the advanced group
    // lay out; re-align a few times so a cold deep-link always ends fully visible.
    const timers: ReturnType<typeof setTimeout>[] = [];
    let tries = 0;
    const settle = () => { scrollActive(); if (tries++ < 8) timers.push(setTimeout(settle, 50)); };
    settle();
    const frame = requestAnimationFrame(scrollActive);
    document.fonts?.ready.then(scrollActive).catch(() => {});
    window.addEventListener('load', scrollActive, { once: true });
    // A scrollbar appearing shrinks the rail's client width after first paint; re-align
    // whenever the rail's box actually changes so the tab cannot land under that edge.
    const observer = new ResizeObserver(scrollActive);
    observer.observe(rail);
    return () => { cancelAnimationFrame(frame); timers.forEach(clearTimeout); observer.disconnect(); window.removeEventListener('load', scrollActive); };
  }, [route, advancedOpen]);
  const toggleAdvanced = () => setAdvancedOpen(current => {
    const next = !current;
    try { localStorage.setItem(ADVANCED_KEY, next ? 'open' : 'closed'); } catch { /* storage unavailable */ }
    return next;
  });
  const navButton = (item: { id: WorkspaceRoute; label: string }) => (
    <button key={item.id} className={`nav ${active === item.id ? 'active' : ''}`} aria-current={active === item.id ? 'page' : undefined} onClick={() => go(item.id)}>
      <svg viewBox="0 0 20 20" aria-hidden="true">{ICONS[item.id]}</svg>{item.label}
    </button>
  );
  return (
    <nav className="rail" aria-label="Workspace" ref={railRef}>
      <SlidingIndicator containerRef={railRef} activeSelector={'.nav[aria-current="page"]'} activeKey={`${active}-${advancedOpen}`} vertical />
      <a className="nav nav-top" href="#playground" onClick={event => { event.preventDefault(); go('playground'); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4.5v11l9-5.5z" /></svg>Playground
      </a>
      <div className="rail-label">WORKSPACE</div>
      {PRIMARY_NAV.map(navButton)}
      <div className="rail-advanced">
        <button type="button" className={`nav rail-advanced-toggle ${advancedRoute ? 'active' : ''}`} aria-expanded={advancedOpen} aria-controls="rail-advanced" onClick={toggleAdvanced}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{ICONS.quality}</svg>
          Advanced <span className="chev" aria-hidden="true">{advancedOpen ? '▾' : '▸'}</span>
        </button>
        <div id="rail-advanced" className="rail-group" hidden={!advancedOpen}>
          {ADVANCED_NAV.map(navButton)}
        </div>
      </div>
    </nav>
  );
}

function WorkspaceShell({ route, go, mode, children }: { route: WorkspaceRoute; go: (screen: Screen) => void; mode: React.ReactNode; children: React.ReactNode }) {
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="topbar">
      <Brand home={() => go('landing')} />
      <span className="brand-sub muted small">Pipeline intelligence</span>
      <span className="spacer" />
      {mode}
      <ThemeToggle />
    </div>
    <div className="layout">
      <WorkspaceNav route={route} go={go} />
      <main id="main" tabIndex={-1}><RouteEntrance routeKey={route}>{children}</RouteEntrance></main>
    </div>
  </>;
}

function ProjectionScreens({ route, go, ingest }: { route: WorkspaceRoute; go: (screen: Screen) => void; ingest: { state: IngestState | null; unavailable: boolean } }) {
  const [source, setSource] = useState<SourceId>('wikimedia.recentchange');
  const { result, retry, busy: retrying } = useObservation('projection', loadProjection);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [attemptedAt, setAttemptedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setAttemptedAt(Date.now());
    if (result.status === 'ready') setFetchedAt(Date.now());
  }, [result]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const data: Projection | null = result.status === 'ready' ? result.data : null;
  const failedReason = result.status === 'error'
    ? (result.error instanceof Error && result.error.message ? result.error.message : 'the request did not answer')
    : null;
  const freshness = viewFreshness({ now, fetchedAt, attemptedAt, failedReason, staleAfterMs: STALE_AFTER_MS });
  const title = TITLES[route];
  const needsProjection = route === 'home' || route === 'overview' || route === 'explore' || route === 'alerts';
  const detailSourceId = hashQuery(location.hash, 'id');
  const showLoading = useDeferredFlag(result.status === 'loading' && needsProjection);

  return <>
    {freshness?.kind === 'failed' && <div className="stalebar" role="status" data-testid="freshness-banner"><strong>API REQUEST FAILED</strong> · {freshness.text} <button className="link" onClick={retry} disabled={retrying} aria-busy={retrying}>{retrying ? <><Spinner label="Retrying the API request" /> Retrying…</> : 'Retry now'}</button></div>}
    {freshness?.kind === 'stale' && data && <div className="stalebar" role="status" data-testid="freshness-banner"><strong>STALE</strong> · {freshness.text} <button className="link" onClick={retry} disabled={retrying} aria-busy={retrying}>{retrying ? <><Spinner label="Refreshing" /> Refreshing…</> : 'Refresh now'}</button></div>}
    <PageHeading eyebrow={title.eyebrow} title={title.title} lead={title.lead} />
    <div className="content">
      {needsProjection && !data && <div className="loading-region">
        {result.status === 'loading' && showLoading && <Panel title="Connecting"><SkeletonRows rows={5} label="Waiting for the read-only API" /><p className="small muted">Waiting for the read-only API…</p></Panel>}
        {result.status === 'error' && <Panel title="The API did not answer"><State kind="error">LiveLens could not read the local API. Nothing on this page is measured while this is shown.</State><button className="action" onClick={retry} disabled={retrying} aria-busy={retrying}>{retrying ? <><Spinner label="Retrying" /> Retrying…</> : 'Retry'}</button></Panel>}
      </div>}
      {data && route === 'home' && <Home data={data} dataMode={ingest.state?.dataMode ?? null} onOpenSources={() => go('sources')} onOpenSource={id => { location.hash = `source?id=${encodeURIComponent(id)}`; }} onOpenReplay={() => go('replay')} onOpenPlayground={() => go('playground')} onOpenOverview={() => go('overview')} onOpenPipeline={() => go('pipeline')} onOpenExplore={() => go('explore')} onOpenQuality={() => go('quality')} onOpenQuarantine={() => go('quarantine')} />}
      {data && route === 'overview' && <Overview data={data} onOpenPipeline={() => go('pipeline')} />}
      {route === 'pipeline' && <Pipeline onOpenSource={kind => { if ((sources as readonly string[]).includes(kind)) setSource(kind as SourceId); go('sources'); }} />}
      {data && route === 'explore' && <Explore initialSource={hashQuery(location.hash, 'source')} />}
      {route === 'sources' && <Sources onOpenSource={id => { location.hash = `source?id=${encodeURIComponent(id)}`; }} />}
      {route === 'source' && (detailSourceId
        ? <SourceDetail sourceId={detailSourceId} onBack={() => go('sources')} onOpenExplorer={adapter => { location.hash = `explore?source=${encodeURIComponent(adapter)}`; }} />
        : <Panel title="Source detail"><State kind="empty">Open a source from the Sources screen to inspect it.</State><button className="action" onClick={() => go('sources')}>Go to Sources</button></Panel>)}
      {route === 'quarantine' && <Quarantine />}
      {route === 'quality' && <Quality />}
      {route === 'consumers' && <Consumer />}
      {data && route === 'alerts' && <Alerts source={source} setSource={setSource} />}
    </div>
    <footer className="foot">LiveLens · Local read-only API · {dataModeLabel(ingest.state, ingest.unavailable)} · Replay status unknown</footer>
  </>;
}

const replayFailure = (error: unknown): ReplayFailure => (error instanceof ReplayError ? error.kind : 'integrity');

function ReplayScreens() {
  const { result, retry, busy: retrying } = useObservation('replay', loadReplay);
  const replay = result.status === 'ready' ? result.data : null;
  const failure = result.status === 'error' ? REPLAY_FAILURES[replayFailure(result.error)] : null;
  const state = result.status === 'ready' ? 'ready' : result.status === 'error' ? replayFailure(result.error) : 'loading';
  const scored = replay ? replay.anomalies.windows.filter(row => row.status === 'scored').length : 0;
  const unscored = replay ? replay.windows.length - scored : 0;
  const showLoading = useDeferredFlag(result.status === 'loading');
  return <div data-replay-state={state}>
    <div className="replaybar">RECORDED RUN · NOT LIVE {replay && <>· recorded <span className="num">{replay.recordedAt}</span></>}</div>
    <PageHeading eyebrow="RECORDED RUN" title="Recorded Run" lead="Verified artifacts from one recorded USGS run. It is a static recording: there is no live connection and no playback to scrub. Freshness is anchored to the recording, never to your clock." />
    {!replay && <div className="loading-region">
      {result.status === 'loading' && showLoading && <Panel title="Checking artifacts"><SkeletonRows rows={4} label="Loading and verifying replay artifacts" /><p className="small muted">Loading and verifying replay artifacts…</p></Panel>}
      {failure && <Panel title={failure.title}><State kind="error">{failure.message}</State><button className="action" onClick={retry} disabled={retrying} aria-busy={retrying}>{retrying ? <><Spinner label="Retrying" /> Retrying…</> : 'Retry'}</button></Panel>}
    </div>}
    {replay && <div className="stack">
      <div className="metrics">
        <div className="metric"><div className="muted small">Recorded at</div><div className="num small-num">{replay.recordedAt}</div><div className="muted small">Artifact timestamp</div></div>
        <div className="metric"><div className="muted small">Recorded windows</div><div className="num">{replay.windows.length}</div><div className="muted small">Event-time windows in this recorded run</div></div>
        <div className="metric"><div className="muted small">Integrity</div><div className="num healthy"><StatusTag status="healthy" word="Hash links match" /></div><div className="muted small">Integrity only, not authenticity</div></div>
      </div>
      <p className="reconciliation small" data-testid="replay-equation" data-windows={replay.windows.length} data-scored={scored} data-unscored={unscored}>
        Window counts reconcile: <strong><span className="num">{replay.windows.length}</span> recorded windows = <span className="num">{scored}</span> scored + <span className="num">{unscored}</span> unscored</strong>.
      </p>
      <Panel title="Recorded windows">
        <div className="table-scroll" role="region" aria-label="Recorded anomaly windows" tabIndex={0}>
        <table className="data-table">
          <caption className="visually-hidden">Recorded anomaly scores</caption>
          <thead><tr><th scope="col">Window (UTC)</th><th scope="col">Events in window</th><th scope="col">State</th></tr></thead>
          <tbody>{[...replay.anomalies.windows].reverse().map(row => <tr key={row.minute}>
            <th scope="row">{row.minute}</th><td className="num">{row.count}</td>
            <td>{row.status === 'scored' ? (row.isAnomaly ? <StatusTag status="degraded" word={`Flagged · ${row.score!.toFixed(2)}`} /> : <StatusTag status="healthy" word={`Not flagged · ${row.score!.toFixed(2)}`} />) : <StatusTag status="unknown" word={`Unscored · ${row.status.replaceAll('_', ' ')}`} />}</td>
          </tr>)}</tbody>
        </table>
        </div>
        <p className="small muted">An <strong>unscored window</strong> is an event-time minute the detector leaves without a score because there are too few earlier windows to form a baseline or the baseline spread is zero. <strong>MAD</strong> (median absolute deviation) is the robust spread of the baseline window counts; when it is zero, no score can be computed, so the window stays unscored rather than being called healthy.</p>
      </Panel>
      <Panel title="Provenance"><p className="small">{replay.attribution}</p><p className="small muted num hash">Pipeline run {replay.runHash}</p><p className="small muted">Hashes establish file integrity. They do not authenticate the source.</p></Panel>
    </div>}
    <footer className="foot">LiveLens · DEMO_REPLAY · Recorded run, not a live connection</footer>
  </div>;
}

function LiveWorkspace({ route, go }: { route: WorkspaceRoute; go: (screen: Screen) => void }) {
  const [ingest, setIngest] = useState<{ state: IngestState | null; unavailable: boolean; detail: string | null }>({ state: null, unavailable: false, detail: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval>;
    const load = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const state = await loadIngestState(controller.signal);
        if (live) setIngest({ state, unavailable: false, detail: null });
      } catch (error) {
        if (live) setIngest(current => ({ state: current.state, unavailable: true, detail: error instanceof Error && error.message ? error.message : 'the request did not answer' }));
      } finally {
        clearTimeout(timeout);
      }
    };
    load();
    timer = setInterval(load, 15000);
    return () => { live = false; clearInterval(timer); };
  }, [attempt]);
  if (needsRuntimeExplanation(ingest)) {
    return <WorkspaceShell route={route} go={go} mode={<WorkspaceMode ingest={ingest} />}>
      <RuntimeRequired title={TITLES[route]} detail={ingest.detail} recheck={() => setAttempt(n => n + 1)} />
    </WorkspaceShell>;
  }
  return <WorkspaceShell route={route} go={go} mode={<WorkspaceMode ingest={ingest} />}>
    <ProjectionScreens route={route} go={go} ingest={ingest} />
  </WorkspaceShell>;
}

/** Recorded runs read three static artifacts and nothing else, so they render outside the
 * live workspace: no ingest probe, no projection, and a chip that says what they are. */
function Workspace({ route, go }: { route: WorkspaceRoute; go: (screen: Screen) => void }) {
  if (route === 'replay') {
    return <WorkspaceShell route={route} go={go} mode={<ModeIndicator mode="recorded" />}>
      <ReplayScreens />
    </WorkspaceShell>;
  }
  return <LiveWorkspace route={route} go={go} />;
}

function App() {
  const [screen, setScreen] = useState<Screen>(() => screenFromHash(location.hash));
  // The entrance is keyed on the full route identity, not the parent screen: the playground's
  // checker is a route of its own, so moving to it (and back) replays the entrance.
  const [routeKey, setRouteKey] = useState(() => routeIdentity(screenFromHash(location.hash), location.hash));
  useEffect(() => {
    const onHash = () => {
      const next = screenFromHash(location.hash);
      setScreen(next);
      setRouteKey(routeIdentity(next, location.hash));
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
  if (screen === 'landing' || screen === 'onboarding') {
    // Flume surfaces bring their own header and footer; the playground keeps the V1 public
    // shell until Phase 2B rebuilds it in place.
    return (
      <RouteEntrance routeKey={routeKey}>
        {screen === 'landing' ? <Landing go={go} /> : <Onboarding go={go} />}
      </RouteEntrance>
    );
  }
  if (screen === 'playground') {
    return (
      <PublicShell screen={screen} go={go}>
        <RouteEntrance routeKey={routeKey}>
          <Playground go={go} />
        </RouteEntrance>
      </PublicShell>
    );
  }
  return <Workspace route={screen} go={go} />;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
