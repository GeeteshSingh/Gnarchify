import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadProjection } from './projection';
import type { Projection } from './projection';
import { loadReplay, ReplayError } from './replay';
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
import { applyTheme, readTheme } from './theme';
import type { Theme } from './theme';
import { sources } from './observations';
import type { SourceId } from './observations';
import { dataModeLabel, loadIngestState } from './ingestState';
import type { IngestState } from './ingestState';
import { Panel, State, StatusTag } from './components';
import { viewFreshness } from './freshness';
import '../../design-system/tokens.css';
import './style.css';

type Route = 'home' | 'overview' | 'pipeline' | 'explore' | 'sources' | 'quarantine' | 'quality' | 'consumers' | 'alerts';
const ROUTES: { id: Route; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Workspace', icon: <><path d="M3 9.5 10 3l7 6.5" /><rect x="4" y="9" width="12" height="8" rx="1.5" /></> },
  { id: 'overview', label: 'Overview', icon: <><rect x="3" y="3" width="6" height="6" rx="1.5" /><rect x="11" y="3" width="6" height="6" rx="1.5" /><rect x="3" y="11" width="6" height="6" rx="1.5" /><rect x="11" y="11" width="6" height="6" rx="1.5" /></> },
  { id: 'pipeline', label: 'Pipeline Health', icon: <><rect x="2" y="2" width="6" height="6" rx="1.5" /><rect x="12" y="12" width="6" height="6" rx="1.5" /><path d="M8 5h7v7M5 8v7h7" /></> },
  { id: 'explore', label: 'Data Explorer', icon: <><rect x="2.5" y="3" width="15" height="14" rx="2" /><path d="M2.5 7.5h15M8 7.5v9.5M12.5 7.5v9.5" /></> },
  { id: 'sources', label: 'Sources', icon: <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5" /></> },
  { id: 'quarantine', label: 'Quarantine', icon: <><path d="M3 5h14M6 5v11h8V5M8 8v5M12 8v5" /></> },
  { id: 'quality', label: 'Data quality', icon: <><path d="M4 16V8M10 16V4M16 16v-6" /></> },
  { id: 'consumers', label: 'Consumer & recovery', icon: <><circle cx="10" cy="10" r="6" /><path d="M10 4v6l4 2" /></> },
  { id: 'alerts', label: 'Alerts', icon: <><path d="M4 14h12l-2-4V7a4 4 0 0 0-8 0v3zM8 17h4" /></> },
];
const TITLES: Record<Route, { eyebrow: string; title: string; lead: string }> = {
  home: { eyebrow: 'WORKSPACE', title: 'Workspace home', lead: 'Is data being collected, where from, what has been processed, and what to do next.' },
  overview: { eyebrow: 'WORKSPACE', title: 'Activity overview', lead: 'Recorded pipeline activity and what the probes currently report.' },
  pipeline: { eyebrow: 'ARCHITECTURE', title: 'Pipeline health', lead: 'Every component the API can check, with the evidence behind its state.' },
  explore: { eyebrow: 'DATA EXPLORER', title: 'Data explorer', lead: 'Bounded, read-only views of Bronze, Silver and Gold with server-side filters and safe CSV export.' },
  sources: { eyebrow: 'SOURCES', title: 'Sources', lead: 'Configure, validate, preview and run this workspace’s source adapters.' },
  quarantine: { eyebrow: 'EVIDENCE', title: 'Quarantine and dead letters', lead: 'Records the pipeline rejected, with the reason codes it recorded. Read-only.' },
  quality: { eyebrow: 'EVIDENCE', title: 'Data quality', lead: 'Named expectations decided by the counters the API returns. Read-only.' },
  consumers: { eyebrow: 'EVIDENCE', title: 'Consumer and recovery', lead: 'Consumer-group lag and recovery evidence where the API has it; “not measured” where it does not.' },
  alerts: { eyebrow: 'MONITORING', title: 'Alerts', lead: 'Anomaly evidence from recorded windows.' },
};

type Screen = Route | 'replay' | 'source';
const routeFromHash = (): Screen => {
  const [name] = location.hash.replace('#', '').split('?');
  if (name === 'replay') return 'replay';
  if (name === 'source') return 'source';
  return (ROUTES.some(r => r.id === name) ? name : 'home') as Route;
};
const queryFromHash = (key: string): string | null => {
  const query = location.hash.split('?')[1] ?? '';
  return new URLSearchParams(query).get(key);
};

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const next: Theme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
  return <button className="icon-button" onClick={() => setTheme(next)} aria-label={`Theme: ${theme}. Switch to ${next}.`} title={`Theme: ${theme}`}>{theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'}</button>;
}

const STALE_AFTER_MS = 60_000;

function ProjectionApp({ route, go, detailSourceId, setDetailSource, onOpenReplay }: {
  route: Exclude<Screen, 'replay'>;
  go: (id: Screen) => void;
  detailSourceId: string | null;
  setDetailSource: (id: string) => void;
  onOpenReplay: () => void;
}) {
  const [source, setSource] = useState<SourceId>('wikimedia.recentchange');
  const { result, retry } = useObservation('projection', loadProjection);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [attemptedAt, setAttemptedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [ingest, setIngest] = useState<{ state: IngestState | null; unavailable: boolean }>({ state: null, unavailable: false });
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval>;
    const load = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const state = await loadIngestState(controller.signal);
        if (live) setIngest({ state, unavailable: false });
      } catch {
        if (live) setIngest(current => ({ state: current.state, unavailable: true }));
      } finally {
        clearTimeout(timeout);
      }
    };
    load();
    timer = setInterval(load, 15000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  useEffect(() => {
    setAttemptedAt(Date.now());
    if (result.status === 'ready') setFetchedAt(Date.now());
  }, [result]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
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
  const meta = route === 'source'
    ? { eyebrow: 'SOURCE INSPECTOR', title: 'Source detail', lead: 'Everything the API knows about one source, and where to go next.' }
    : TITLES[route];
  const navActive: Route = route === 'source' ? 'sources' : route;
  const needsProjection = route === 'home' || route === 'overview' || route === 'explore' || route === 'alerts';

  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="topbar">
      <div className="brand"><span className="logo" aria-hidden="true"><svg viewBox="0 0 30 30" width="28" height="28"><rect width="30" height="30" rx="8" className="logo-bg" /><path d="M4 15h5l3-8 4 16 4-8h6" className="logo-mark" /></svg></span>LiveLens<span className="muted small brand-sub">Pipeline intelligence</span></div>
      <span className="spacer" />
      <span className="badge" data-testid="data-mode-badge">{dataModeLabel(ingest.state, ingest.unavailable)}</span>
      <button className="link small" onClick={onOpenReplay}>Historical replay</button>
      <ThemeToggle />
    </div>
    <div className="layout">
      <nav className="rail" aria-label="Primary">
        <div className="rail-label">WORKSPACE</div>
        {ROUTES.map(item => <button key={item.id} className={`nav ${navActive === item.id ? 'active' : ''}`} aria-current={navActive === item.id ? 'page' : undefined} onClick={() => go(item.id)}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{item.icon}</svg>{item.label}
        </button>)}
      </nav>
      <main id="main" tabIndex={-1}>
        {freshness?.kind === 'failed' && <div className="stalebar" role="status" data-testid="freshness-banner"><strong>API REQUEST FAILED</strong> · {freshness.text} <button className="link" onClick={retry}>Retry now</button></div>}
        {freshness?.kind === 'stale' && data && <div className="stalebar" role="status" data-testid="freshness-banner"><strong>STALE</strong> · {freshness.text} <button className="link" onClick={retry}>Refresh now</button></div>}
        <p className="eyebrow">{meta.eyebrow}</p>
        <h1>{meta.title}</h1>
        <p className="lead muted">{meta.lead}</p>
        <div className="content">
          {result.status === 'loading' && needsProjection && <Panel title="Connecting"><State kind="loading">Waiting for the read-only API…</State></Panel>}
          {result.status === 'error' && needsProjection && <Panel title="The API did not answer"><State kind="error">LiveLens could not read the local API. Nothing on this page is measured while this is shown.</State><button className="action" onClick={retry}>Retry</button></Panel>}
          {data && route === 'home' && <Home data={data} dataMode={ingest.state?.dataMode ?? null} onOpenSources={() => go('sources')} onOpenSource={id => { setDetailSource(id); location.hash = `source?id=${encodeURIComponent(id)}`; }} onOpenReplay={onOpenReplay} />}
          {data && route === 'overview' && <Overview data={data} onOpenPipeline={() => go('pipeline')} />}
          {route === 'pipeline' && <Pipeline onOpenSource={kind => { if ((sources as readonly string[]).includes(kind)) setSource(kind as SourceId); go('sources'); }} />}
          {data && route === 'explore' && <Explore initialSource={queryFromHash('source')} />}
          {route === 'sources' && <Sources onOpenSource={id => { setDetailSource(id); location.hash = `source?id=${encodeURIComponent(id)}`; }} />}
          {route === 'source' && (detailSourceId
            ? <SourceDetail sourceId={detailSourceId} onBack={() => go('sources')} onOpenExplorer={adapter => { location.hash = `explore?source=${encodeURIComponent(adapter)}`; }} />
            : <Panel title="Source detail"><State kind="empty">Open a source from the Sources screen to inspect it.</State><button className="action" onClick={() => go('sources')}>Go to Sources</button></Panel>)}
          {route === 'quarantine' && <Quarantine />}
          {route === 'quality' && <Quality />}
          {route === 'consumers' && <Consumer />}
          {data && route === 'alerts' && <Alerts source={source} setSource={setSource} />}
        </div>
        <footer className="foot">LiveLens · Local read-only API · {dataModeLabel(ingest.state, ingest.unavailable)} · Replay status unknown</footer>
      </main>
    </div>
  </>;
}

const REPLAY_FAILURES: Record<ReplayFailure, { title: string; message: string }> = {
  unavailable: {
    title: 'Artifact server unavailable',
    message: 'The local replay artifact server did not answer. Start the stack with scripts/local_up.py, or check that LIVELENS_REPLAY_PORT is free. No replay data is shown.',
  },
  missing: {
    title: 'Artifacts not published',
    message: 'The replay origin answered, but the verified artifacts are missing. Publish them with scripts/export_demo_replay.py (see docs/LOCAL_RUN_CONTRACT.md), then Retry. No replay data is shown.',
  },
  integrity: {
    title: 'Integrity verification failed',
    message: 'The artifacts were served, but their SHA-256 links or manifest metadata do not match. The files may be altered or from a different run. Nothing is rendered as verified.',
  },
};
const replayFailure = (error: unknown): ReplayFailure =>
  error instanceof ReplayError ? error.kind : 'integrity';

function ReplayApp({ onExit }: { onExit: () => void }) {
  const { result, retry } = useObservation('replay', loadReplay);
  const replay = result.status === 'ready' ? result.data : null;
  const failure = result.status === 'error' ? REPLAY_FAILURES[replayFailure(result.error)] : null;
  const state = result.status === 'ready' ? 'ready' : result.status === 'error' ? replayFailure(result.error) : 'loading';
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="replaybar">HISTORICAL REPLAY · NOT LIVE {replay && <>· recorded <span className="num">{replay.recordedAt}</span></>} <button className="link" onClick={onExit}>Return to live projection</button></div>
    <div className="topbar"><div className="brand"><span className="logo" aria-hidden="true"><svg viewBox="0 0 30 30" width="28" height="28"><rect width="30" height="30" rx="8" className="logo-bg" /><path d="M4 15h5l3-8 4 16 4-8h6" className="logo-mark" /></svg></span>LiveLens<span className="muted small brand-sub">Recorded run</span></div><span className="spacer" /><ThemeToggle /></div>
    <div className="layout replay-layout"><main id="main" tabIndex={-1} className="replay-main" data-replay-state={state}>
      <p className="eyebrow">DEMO REPLAY</p><h1>Recorded pipeline run</h1>
      <p className="lead muted">Verified artifacts from one recorded USGS run. Freshness is anchored to the recording, never to your clock.</p>
      {result.status === 'loading' && <Panel title="Checking artifacts"><State kind="loading">Loading and verifying replay artifacts…</State></Panel>}
      {failure && <Panel title={failure.title}><State kind="error">{failure.message}</State><button className="action" onClick={retry}>Retry</button></Panel>}
      {replay && <div className="stack">
        <div className="metrics">
          <div className="metric"><div className="muted small">Recorded at</div><div className="num small-num">{replay.recordedAt}</div><div className="muted small">Artifact timestamp</div></div>
          <div className="metric"><div className="muted small">Recorded windows</div><div className="num">{replay.windows.length}</div><div className="muted small">Event-time minutes</div></div>
          <div className="metric"><div className="muted small">Integrity</div><div className="num healthy"><StatusTag status="healthy" word="Hash links match" /></div><div className="muted small">Integrity only, not authenticity</div></div>
        </div>
        <Panel title="Recorded windows">
          <div className="table-scroll">
          <table className="data-table">
            <caption className="visually-hidden">Recorded anomaly scores</caption>
            <thead><tr><th scope="col">Window (UTC)</th><th scope="col">Count</th><th scope="col">State</th></tr></thead>
            <tbody>{[...replay.anomalies.windows].reverse().map(row => <tr key={row.minute}>
              <th scope="row">{row.minute}</th><td className="num">{row.count}</td>
              <td>{row.status === 'scored' ? (row.isAnomaly ? <StatusTag status="degraded" word={`Flagged · ${row.score!.toFixed(2)}`} /> : <StatusTag status="healthy" word={`Not flagged · ${row.score!.toFixed(2)}`} />) : <StatusTag status="unknown" word={`Unscored · ${row.status.replaceAll('_', ' ')}`} />}</td>
            </tr>)}</tbody>
          </table>
          </div>
        </Panel>
        <Panel title="Provenance"><p className="small">{replay.attribution}</p><p className="small muted num hash">Pipeline run {replay.runHash}</p><p className="small muted">Hashes establish file integrity. They do not authenticate the source.</p></Panel>
      </div>}
      <footer className="foot">LiveLens · DEMO_REPLAY · Historical recording, not a live connection</footer>
    </main></div>
  </>;
}

function App() {
  const [route, setRoute] = useState<Screen>(routeFromHash);
  const [detailSourceId, setDetailSource] = useState<string | null>(() => queryFromHash('id'));
  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    addEventListener('hashchange', onHash);
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [route]);
  const go = (id: Screen) => {
    if (location.hash !== `#${id}`) location.hash = id;
    setRoute(id);
  };
  if (route === 'replay') return <ReplayApp onExit={() => go('home')} />;
  return <ProjectionApp route={route} go={go} detailSourceId={detailSourceId} setDetailSource={setDetailSource} onOpenReplay={() => go('replay')} />;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
