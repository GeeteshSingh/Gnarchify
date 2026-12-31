import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { Screen } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
const MechanismStage = lazy(() => import('../flume/MechanismStage').then(m => ({ default: m.MechanismStage })));
import { Pebble } from '../lens/Pebble';
import { useFlumeLayout } from '../lens/hooks';
import { useObservation } from '../useObservation';
import type { Loaded } from '../useObservation';
import { needsRuntimeExplanation, RUNTIME_START_COMMANDS } from '../runtime';

/** How the probe failed: `refused` is a host with no LiveLens API (404, or an HTML fallback that
 * is not JSON); `unreachable` is a runtime that did not answer (network error, timeout, 5xx, 429). */
export type ProbeKind = 'checking' | 'ok' | 'refused' | 'unreachable';

export function probeKind(error: unknown): ProbeKind {
  if (error instanceof RequestError) {
    if (error.status === 0) return 'unreachable';
    if (error.status === 404 || error.status === 200 || error.status === 405) return 'refused';
    return 'unreachable';
  }
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SyntaxError || /invalid ingest state|unexpected token|json/i.test(message)) return 'refused';
  return 'unreachable';
}

/** How many transient probe failures are retried on a short backoff before the workspace shows
 * the unreachable state: three attempts inside ~2 s, so one 503 or timeout never blanks the page. */
export const PROBE_TRANSIENT_RETRIES = 3;

/** A probe that answered before keeps its reading; a static host never had one. */
function runtimeHasReading(probe: { state: unknown | null; kind: ProbeKind }): boolean {
  return probe.state !== null;
}
import { loadProjection, RequestError } from '../projection';
import type { Projection } from '../projection';
import { loadSnapshot } from '../health';
import { loadConsumerLag, loadDeadLetters, loadWorkspaceState } from '../workspace';
import { loadPage, loadSchema, loadTiers } from '../explore';
import type { TierId } from '../explore';
import { loadAnomalies } from '../observations';
import { loadReplay } from '../replay';
import { loadIngestState } from '../ingestState';
import { createSourcesApi } from '../sources';
import {
  NOT_MEASURED,
  WS_VIEWS,
  WS_VIEW_TITLE,
  WS_WINDOWS,
  bufferReading,
  deadLetterSummary,
  freshnessReading,
  freshnessSeries,
  latencyReading,
  modeLabel,
  overviewLumen,
  RUNTIME_STATE,
  runtimeStateFor,
  quarantinedReading,
  recordsReading,
  stageRows,
  stageUniforms,
  storedReading,
  throughputReading,
  throughputSeries,
  wsViewFromHash,
  wsWindowFromHash,
} from '../lens/ws-model.ts';
import type { Reading, RuntimeState, WsView } from '../lens/ws-model.ts';

const SOURCE = 'wikimedia.recentchange';

function ReadingCard({ reading }: { reading: Reading }) {
  return (
    <article className="fl-ws__kpi" data-measured={reading.measured ? 'true' : 'false'} data-reading={reading.id}>
      <header>
        <h2>{reading.label}</h2>
      </header>
      <p className="fl-ws__kpivalue"><b>{reading.value}</b> <span>{reading.unit}</span></p>
      <p className="fl-ws__kpiwindow">{reading.window}</p>
      <p className="fl-ws__kpisource">{reading.source}</p>
      <p className="fl-ws__kpitag">{reading.scope}</p>
      <p className="fl-ws__kpinote">{reading.note ?? ''}</p>
    </article>
  );
}

function Series({ title, points, unit, windowLabel, source, scope, kind, emptyReason }: {
  title: string;
  points: { label: string; value: number | null }[];
  unit: string;
  windowLabel: string;
  source: string;
  scope: string;
  kind: 'line' | 'bar';
  emptyReason?: string | null;
}) {
  const measured = points.filter(point => point.value !== null);
  const max = measured.reduce((m, point) => Math.max(m, point.value as number), 0);
  const min = measured.reduce((m, point) => Math.min(m, point.value as number), Infinity);
  const w = 320;
  const h = 96;
  const path = points.map((point, index) => {
    if (point.value === null) return null;
    const x = points.length <= 1 ? 0 : (index / (points.length - 1)) * w;
    const y = max === 0 ? h - 2 : h - 2 - ((point.value / max) * (h - 8));
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });
  return (
    <figure className="fl-ws__series" data-kind={kind} data-testid={`series-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
      <figcaption>
        <b>{title}</b>
        <span className="fl-caption">{windowLabel} · {unit} · {source} · {scope}</span>
      </figcaption>
      {measured.length === 0 ? (
        <p className="fl-ws__empty">Not measured — {emptyReason ?? (points.length === 0 ? 'no recorded window covers this range.' : 'every recorded value in this range is empty.')}</p>
      ) : (
        <>
          <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${title}: ${measured.length} recorded points, from ${min} to ${max} ${unit}`} preserveAspectRatio="none">
            {kind === 'bar'
              ? path.map((point, index) => point && <rect key={index} x={point.x - 1.4} y={point.y} width={2.8} height={Math.max(1, h - 2 - point.y)} rx={1} />)
              : <polyline points={path.filter(Boolean).map(p => `${p!.x},${p!.y}`).join(' ')} fill="none" strokeWidth={1.6} />}
          </svg>
          <p className="fl-ws__axis"><span>{points[0]?.label}</span><span>max {max.toLocaleString('en-US')} · min {min.toLocaleString('en-US')}</span><span>{points[points.length - 1]?.label}</span></p>
          <details className="fl-ws__table">
            <summary>Data table</summary>
            <table>
              <thead><tr><th scope="col">Minute</th><th scope="col">{unit}</th></tr></thead>
              <tbody>
                {points.slice(-12).map(point => (
                  <tr key={point.label}><th scope="row">{point.label}</th><td>{point.value === null ? NOT_MEASURED : point.value.toLocaleString('en-US')}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </figure>
  );
}

function LumenPanel({ title, lumen }: { title: string; lumen: ReturnType<typeof overviewLumen> }) {
  return (
    <section className="fl-ws__lumen" aria-label="Lumen reading" data-testid="ws-lumen">
      <div className="fl-ws__lumenhead">
        <Pebble state="explaining" size={44} />
        <div>
          <p className="fl-ws__lumenvia">Lumen · <span>{title}</span></p>
          <p className="fl-bubble" role="status" aria-live="polite"><b>{lumen.title}</b></p>
        </div>
      </div>
      <dl className="fl-ws__answers">
        <div data-answer="cause"><dt>Cause</dt><dd data-testid="ws-lumen-cause">{lumen.cause}</dd></div>
        <div data-answer="impact"><dt>Impact</dt><dd data-testid="ws-lumen-impact">{lumen.impact}</dd></div>
        <div data-answer="evidence"><dt>Evidence</dt><dd data-testid="ws-lumen-evidence">{lumen.evidence}</dd></div>
        <div data-answer="next"><dt>Next action</dt><dd data-testid="ws-lumen-next">{lumen.next}</dd></div>
      </dl>
      <div className="fl-ws__nav" role="group" aria-label="Related">
        {lumen.nav.map(item => (
          <a key={item.id} className="fl-btn fl-btn--ghost fl-btn--sm" href={`#ws?view=${item.id}`}>{item.label}</a>
        ))}
      </div>
    </section>
  );
}

function LocalSetup({ detail, recheck, kind }: { detail: string | null; recheck: () => void; kind: ProbeKind }) {
  const refused = Boolean(detail && (/\b429\b|budget|rate limit|too many/i.test(detail)));
  const unreachable = kind === 'unreachable';
  return (
    <section className="fl-ws__setup" data-testid="ws-local-setup" data-probe-kind={kind}>
      <h2 className="fl-section-title">{unreachable ? 'The local runtime did not answer' : 'This workspace runs against a local runtime'}</h2>
      {unreachable ? (
        <p className="fl-lead">
          A LiveLens runtime answered this host earlier or is expected here, and the last probe did not reach it.
          Nothing below is a zero reading — there is no reading at all until it answers again. Recheck once it is running.
        </p>
      ) : refused ? (
        <p className="fl-lead">
          The runtime answered this page but refused the request (the request budget was exhausted — HTTP 429). The
          workspace shows no readings until the budget allows another request; these are not zero readings.
        </p>
      ) : (
        <p className="fl-lead">
          The Engineering Workspace reads a LiveLens runtime running on your own machine. This page is the public
          static site and has no API behind it, so nothing here is measured. These are not zero readings — the
          runtime was never reached.
        </p>
      )}
      <pre className="fl-ws__cmd" tabIndex={0} role="region" aria-label="Local runtime start commands"><code>{RUNTIME_START_COMMANDS.join('\n')}</code></pre>
      <div className="fl-ws__setuprow">
        <button type="button" className="fl-btn fl-btn--primary" onClick={recheck}>Recheck the runtime</button>
        <a className="fl-btn fl-btn--ghost" href="#ws?view=runs">Open the recorded run</a>
        <a className="fl-btn fl-btn--ghost" href="#lab">Step the simulated pipeline</a>
      </div>
      <p className="fl-caption" data-testid="ws-local-diagnostic">GET /api/ingest/state — {detail ?? 'no answer yet'}</p>
      <p className="fl-caption">Full setup and hosting reference: docs/STATIC_DEPLOY.md and docs/LOCAL_RUN_CONTRACT.md in the repository.</p>
    </section>
  );
}

function Rail({ view, windowMinutes }: { view: WsView; windowMinutes: number }) {
  return (
    <nav className="fl-ws__rail" aria-label="Workspace" tabIndex={0}>
      <p className="fl-ws__railgroup">Operate</p>
      <ul>
        {(['overview', 'sources', 'explore', 'quarantine', 'alerts'] as WsView[]).map(id => (
          <li key={id}>
            <a href={`#ws?view=${id}&window=${windowMinutes}`} aria-current={view === id ? 'page' : undefined} data-view={id}>{WS_VIEW_TITLE[id].label}</a>
          </li>
        ))}
      </ul>
      <p className="fl-ws__railgroup">Investigate</p>
      <ul>
        <li><a href={`#ws?view=runs&window=${windowMinutes}`} aria-current={view === 'runs' ? 'page' : undefined} data-view="runs">Recorded runs</a></li>
        <li><a href="#lab" data-nav-lab>Pipeline laboratory</a></li>
        <li><a href="#architecture">Architecture checker</a></li>
        <li><a href="#quality">Data quality</a></li>
        <li><a href="#consumers">Consumer &amp; recovery</a></li>
        <li><a href="#sources">All sources</a></li>
      </ul>
      <p className="fl-caption fl-ws__railnote">Numbers come from the local runtime. When no runtime answers, this workspace shows the setup screen instead of a dashboard.</p>
    </nav>
  );
}

/** Engineering workspace — the V2 (Flume) composition over the unchanged V1 runtime contracts. */
export function Workspace({ go }: { go: (screen: Screen) => void }) {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const view = wsViewFromHash(hash);
  const windowMinutes = wsWindowFromHash(hash);
  const layout = useFlumeLayout();

  // Runtime probe — the same `GET /api/ingest/state` the V1 workspace uses. It keeps running on
  // the refresh cadence, so a runtime that dies mid-session flips the state instead of leaving
  // the header claiming a connection that is gone.
  const [probe, setProbe] = useState<{ state: unknown | null; kind: ProbeKind; detail: string | null }>({ state: null, kind: 'checking', detail: null });
  const [attempt, setAttempt] = useState(0);
  const probeFailures = useRef(0);
  const needsRuntime = view !== 'runs';
  useEffect(() => {
    if (!needsRuntime) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const tick = () => {
      loadIngestState(controller.signal)
        .then(state => {
          if (!live) return;
          probeFailures.current = 0;
          setProbe({ state, kind: 'ok', detail: null });
          timer = setTimeout(tick, 15000);
        })
        .catch(error => {
          if (!live) return;
          const kind = probeKind(error);
          const detail = error instanceof Error && error.message ? error.message : 'the request did not answer';
          // A host with no LiveLens API answers differently from a runtime that is busy: the first
          // is definitive, the second is retried on a short backoff before anything is concluded.
          if (kind === 'refused') {
            probeFailures.current = 0;
            setProbe(current => ({ state: current.state, kind: 'refused', detail }));
            timer = setTimeout(tick, 15000);
            return;
          }
          probeFailures.current += 1;
          if (probeFailures.current <= PROBE_TRANSIENT_RETRIES) {
            setProbe(current => ({ state: current.state, kind: current.kind === 'ok' ? 'ok' : 'checking', detail }));
            timer = setTimeout(tick, 300 * 2 ** (probeFailures.current - 1));
            return;
          }
          setProbe(current => ({ state: current.state, kind: 'unreachable', detail }));
          timer = setTimeout(tick, 5000);
        });
    };
    tick();
    return () => { live = false; if (timer) clearTimeout(timer); controller.abort(); };
  }, [needsRuntime, attempt]);

  // A static host has no API at all (the probe route does not exist there) — that is the only
  // "not configured" case. A runtime that answered before and stopped is unreachable: with a
  // reading it shows the stale one, without a reading it shows the unreachable-no-reading state.
  const probeView = { state: probe.state, unavailable: probe.kind === 'refused' || probe.kind === 'unreachable' };
  const blocked = needsRuntime && (probe.kind === 'refused' ? !runtimeHasReading(probe) : needsRuntimeExplanation(probeView) && probe.kind === 'unreachable');
  const REFRESH_MS = 15000;
  const projection = useObservation('ws-projection', loadProjection, needsRuntime, REFRESH_MS);
  const snapshot = useObservation('ws-snapshot', loadSnapshot, needsRuntime, REFRESH_MS);
  const lag = useObservation('ws-lag', loadConsumerLag, needsRuntime && view === 'overview', REFRESH_MS);
  const dead = useObservation('ws-dead', loadDeadLetters, needsRuntime && (view === 'quarantine' || view === 'overview'), REFRESH_MS);
  const sourcesState = useObservation('ws-sources', loadWorkspaceState, needsRuntime && !blocked && view === 'sources', REFRESH_MS);
  const tiers = useObservation('ws-tiers', loadTiers, needsRuntime && !blocked && view === 'explore');
  const anomalies = useObservation('ws-anomalies', signal => loadAnomalies(SOURCE, signal), needsRuntime && !blocked && view === 'alerts');
  const replay = useObservation('ws-replay', loadReplay, view === 'runs');

  const [tier, setTier] = useState<TierId>('silver');
  const [sourceFilter, setSourceFilter] = useState('');
  const page = useObservation('ws-page', signal => loadPage({ tier, source: sourceFilter, from: '', to: '', q: '', cursor: null }, signal), needsRuntime && !blocked && view === 'explore');
  const schema = useObservation('ws-schema', signal => loadSchema(tier, signal), needsRuntime && !blocked && view === 'explore');

  // The last successful projection read is kept: when the runtime stops answering the workspace
  // shows that reading as stale rather than blanking the screen or calling it zero.
  const lastProjection = useRef<Projection | null>(null);
  useEffect(() => { if (projection.result.status === 'ready') lastProjection.current = projection.result.data; }, [projection.result]);
  const data: Projection | null = projection.result.status === 'ready' ? projection.result.data : lastProjection.current;
  const hasReading = data !== null;
  const runtimeState: RuntimeState = runtimeStateFor({
    view,
    probeAnswered: probe.kind === 'ok' || probe.kind === 'checking',
    probeRefused: probe.kind === 'refused',
    hasReading,
  });
  const runtime = RUNTIME_STATE[runtimeState];
  // Until the first probe answers, neither readings nor the setup screen are rendered: showing
  // one and then the other is what made the workspace body jump on every fresh load.
  const probing = needsRuntime && probe.kind === 'checking';
  const rows = useMemo(() => stageRows(snapshot.result.status === 'ready' ? snapshot.result.data : null), [snapshot.result]);
  const mode = modeLabel(data);
  const stored = storedReading(data);
  const quarantined = quarantinedReading(data);
  const records = recordsReading(data, windowMinutes);
  const throughput = useMemo(() => throughputReading(data?.windows ?? [], windowMinutes, data?.sourceLabel ?? 'source unknown', mode.word), [data, windowMinutes, mode.word]);
  const freshness = freshnessReading(data, Date.now());
  const buffer = bufferReading(lag.result.status === 'ready' ? lag.result.data : null);
  const latency = latencyReading();
  const lumen = overviewLumen(data, rows, null);
  const deadSummary = deadLetterSummary(dead.result.status === 'ready' ? dead.result.data : null);

  useEffect(() => {
    if (sourcesState.result.status === 'ready') {
      const first = sourcesState.result.data.sourceList.sources[0];
      if (first && !sourceFilter) setSourceFilter(first.id);
    }
  }, [sourcesState.result, sourceFilter]);

  return (
    <main className="fl-page fl-ws" id="main" tabIndex={-1} data-route="ws" data-view={view} data-layout={layout} data-window={windowMinutes} data-mode={mode.tone} data-runtime-state={runtimeState}>
      <FlumeHeader
        go={go}
        current="ws"
        chip={<span className="fl-chip" data-testid="mode-chip" data-runtime-state={runtimeState} data-mode-word={mode.word}><span className={`fl-dot ${runtime.tone === 'live' ? 'fl-dot--aqua' : runtime.tone === 'warn' ? 'fl-dot--amber' : 'fl-dot--off'}`} aria-hidden="true" />{runtime.word}</span>}
      />

      <div className="fl-ws__body">
        <Rail view={view} windowMinutes={windowMinutes} />

        <div className="fl-ws__main">
          <header className="fl-ws__head">
            <p className="fl-eyebrow"><span>Workspace</span><span aria-hidden="true">·</span><span>{WS_VIEW_TITLE[view].label}</span></p>
            <h1>{WS_VIEW_TITLE[view].label}</h1>
            <p className="fl-lead">{WS_VIEW_TITLE[view].lead}</p>
            {needsRuntime && (
              <div className="fl-ws__windows" role="group" aria-label="Time window">
                <span className="fl-ws__windowlabel">Window</span>
                {WS_WINDOWS.map(minutes => (
                  <button
                    key={minutes}
                    type="button"
                    className="fl-ws__windowbtn"
                    aria-pressed={windowMinutes === minutes}
                    data-window-opt={minutes}
                    onClick={() => { location.hash = `ws?view=${view}&window=${minutes}`; }}
                  >
                    {minutes} min
                  </button>
                ))}
              </div>
            )}
          </header>

          {needsRuntime && (
            <div className="fl-ws__stateslot" data-testid="ws-state-slot">
              {probing && <p className="fl-ws__notice" role="status" data-testid="ws-probing">Checking the local runtime…</p>}
              {!probing && runtimeState !== 'connected' && (
                <p className="fl-ws__notice" role="status" data-testid="ws-runtime-state" data-runtime-state={runtimeState}>
                  <b>{runtime.word}.</b> {runtime.banner}
                </p>
              )}
            </div>
          )}

          {blocked && !probing && <LocalSetup detail={probe.detail} recheck={() => setAttempt(n => n + 1)} kind={probe.kind} />}

          {!blocked && needsRuntime && [projection, snapshot, lag, dead].some(o => o.result.status === 'error') && (
            <p className="fl-ws__notice" role="status" data-testid="ws-stale">
              The last refresh failed{projection.result.status === 'error' ? `: ${String((projection.result.error as Error)?.message ?? 'no answer')}` : ''}.
              Readings shown are from the previous successful read and will update as soon as the runtime answers again.
            </p>
          )}

          {!blocked && !probing && view === 'overview' && (
            <>
              {projection.result.status === 'error' && (
                <p className="fl-ws__notice" role="status">The projection read failed: {String((projection.result.error as Error)?.message ?? 'no answer')}. Retrying — nothing below is a zero reading.</p>
              )}
              <section className="fl-ws__kpis" aria-label="Key readings">
                <ReadingCard reading={records} />
                <ReadingCard reading={stored} />
                <ReadingCard reading={throughput} />
                <ReadingCard reading={freshness} />
              </section>

              <section className="fl-ws__panel fl-ws__panel--stage" aria-labelledby="ws-stage-heading">
                <header className="fl-ws__panelhead">
                  <h2 id="ws-stage-heading">Pipeline visualisation · five mechanisms</h2>
                  <span className="fl-caption">{mode.word} · stages from GET /api/health/snapshot</span>
                </header>
                <div className="fl-ws__stage">
                  <Suspense fallback={<div className="fl-stage" data-backend="pending" data-ready="false"><div className="fl-stage__loading"><span className="fl-skeleton" /></div></div>}>
                    <MechanismStage
                      states={stageUniforms(rows)}
                      selected={null}
                      layout={layout === 'desktop' ? 'desktop' : layout === 'tablet' ? 'tablet' : 'desktop'}
                      labels={rows.map(row => ({ name: row.label, state: row.state === 'green' ? 'working' : row.state === 'amber' ? 'degraded' : row.state === 'red' ? 'failed' : 'inactive' }))}
                      interactive={false}
                    />
                  </Suspense>
                </div>
                <LumenPanel title="overview" lumen={lumen} />
              </section>

              <section className="fl-ws__charts" aria-label="Separate charts">
                <Series
                  title="Throughput"
                  kind="line"
                  unit="events per minute"
                  windowLabel={throughput.window}
                  source={throughput.source}
                  scope={throughput.scope}
                  points={throughputSeries(data?.windows ?? [], windowMinutes).map(point => ({ label: point.minute.slice(11, 16), value: point.count }))}
                />
                <Series
                  title="Freshness gap"
                  kind="bar"
                  unit="minutes since the last event"
                  windowLabel={records.window}
                  source="derived from GET /api/metrics/windows"
                  scope={`${mode.word} · gap between non-empty minutes`}
                  points={freshnessSeries(data?.windows ?? [], windowMinutes).map(point => ({ label: point.minute.slice(11, 16), value: point.gap }))}
                />
                <Series
                  title="Buffer occupancy"
                  kind="line"
                  unit={buffer.unit}
                  windowLabel={buffer.window}
                  source={buffer.source}
                  scope={buffer.scope}
                  emptyReason={buffer.note ?? 'the runtime holds no consumer-lag evidence.'}
                  points={[]}
                />
                <Series
                  title="Processing time"
                  kind="line"
                  unit={latency.unit}
                  windowLabel={latency.window}
                  source={latency.source}
                  scope={latency.scope}
                  emptyReason={latency.note}
                  points={[]}
                />
              </section>

              <section className="fl-ws__panel" aria-labelledby="ws-health-heading">
                <header className="fl-ws__panelhead">
                  <h2 id="ws-health-heading">Pipeline health · by stage</h2>
                  <span className="fl-caption">probe-derived states from GET /api/health/snapshot</span>
                </header>
                <table className="fl-ws__table">
                  <thead><tr><th scope="col">Stage</th><th scope="col">State</th><th scope="col">What the probe said</th></tr></thead>
                  <tbody>
                    {rows.map(row => (
                      <tr key={row.stage} data-stage={row.stage} data-state={row.state}>
                        <th scope="row">{row.label}</th>
                        <td><span className="fl-ws__state" data-tone={row.state}>{row.state === 'green' ? 'working' : row.state === 'amber' ? 'degraded' : row.state === 'red' ? 'failed' : 'not measured'}</span></td>
                        <td>{row.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="fl-ws__panel" aria-labelledby="ws-quar-heading">
                <header className="fl-ws__panelhead">
                  <h2 id="ws-quar-heading">Quarantine &amp; alerts</h2>
                  <span className="fl-caption" data-testid="ws-quarantine-held">held {deadSummary.held}</span>
                </header>
                {deadSummary.reasons === null ? (
                  <p className="fl-ws__empty">Not measured — the dead-letter evidence endpoint has not answered.</p>
                ) : deadSummary.reasons.length === 0 ? (
                  <p className="fl-ws__empty">No rejected rows are held in the dead-letter evidence.</p>
                ) : (
                  <ul className="fl-ws__reasons">
                    {deadSummary.reasons.map(item => <li key={item.reason}><code>{item.reason}</code><span>{item.count}</span></li>)}
                  </ul>
                )}
                <p className="fl-ws__links">
                  <a className="fl-btn fl-btn--ghost fl-btn--sm" href={`#ws?view=quarantine&window=${windowMinutes}`}>Open quarantine</a>
                  <a className="fl-btn fl-btn--ghost fl-btn--sm" href={`#ws?view=alerts&window=${windowMinutes}`}>Open alerts</a>
                </p>
              </section>
            </>
          )}

          {!blocked && !probing && view === 'sources' && (
            <SourcesPanel state={sourcesState.result} envIngesting={data !== null && (data.eventCount ?? 0) > 0} operatorSource={data?.sourceLabel ?? null} eventCount={data?.eventCount ?? 0} />
          )}

          {!blocked && !probing && view === 'explore' && (
            <section className="fl-ws__panel" aria-labelledby="ws-explore-heading">
              <header className="fl-ws__panelhead">
                <h2 id="ws-explore-heading">Bronze · Silver · Gold</h2>
                <span className="fl-caption">bounded tiers from GET /api/explore/tiers</span>
              </header>
              <div className="fl-ws__tabs" role="tablist" aria-label="Record tier">
                {(['bronze', 'silver', 'gold'] as TierId[]).map(id => (
                  <button key={id} type="button" role="tab" aria-selected={tier === id} className="fl-ws__tab" data-tier={id} onClick={() => setTier(id)}>{id === 'bronze' ? 'Bronze' : id === 'silver' ? 'Silver' : 'Gold'}</button>
                ))}
              </div>
              {tiers.result.status === 'ready' && (
                <ul className="fl-ws__tierlist">
                  {tiers.result.data.map(item => (
                    <li key={item.id} data-tier-summary={item.id}><b>{item.label}</b><span>{item.rowCount.toLocaleString('en-US')} rows · {item.semantics}</span></li>
                  ))}
                </ul>
              )}
              {page.result.status === 'ready' ? (
                <>
                  <p className="fl-caption" data-testid="explore-total">{page.result.data.total.toLocaleString('en-US')} rows · {page.result.data.label} · {page.result.data.semantics} · {page.result.data.columns.length} fields</p>
                  <p className="fl-caption" data-testid="explore-page-note">
                    Showing the first {Math.min(12, page.result.data.rows.length)} of {page.result.data.total.toLocaleString('en-US')} rows — this view is a bounded sample.{' '}
                    <a href="#explore" onClick={event => { event.preventDefault(); location.hash = 'explore'; }}>Open the Data Explorer</a> to page through every row and export.
                  </p>
                  <div className="fl-ws__tablewrap" tabIndex={0} role="region" aria-label="Explore rows table">
                    <table className="fl-ws__table">
                      <thead><tr>{page.result.data.columns.map((column: string) => <th key={column} scope="col">{column}</th>)}</tr></thead>
                      <tbody>
                        {page.result.data.rows.slice(0, 12).map((row: Record<string, string | number | null>, index: number) => (
                          <tr key={index}>{page.result.status === 'ready' && page.result.data.columns.map((column: string) => <td key={column}>{row[column] === null || row[column] === undefined ? 'not provided' : String(row[column]).slice(0, 80)}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : page.result.status === 'error' ? (
                <p className="fl-ws__empty">The explore read failed: {String((page.result.error as Error)?.message ?? 'no answer')}.</p>
              ) : (
                <p className="fl-ws__empty">Loading rows…</p>
              )}
              {schema.result.status === 'ready' && (
                <details className="fl-ws__table">
                  <summary>Schema ({schema.result.data.columns.length} fields)</summary>
                  <table>
                    <thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
                    <tbody>
                      {schema.result.data.columns.map(column => <tr key={column.name}><th scope="row">{column.name}</th><td>{column.type}</td><td>{column.description}</td></tr>)}
                    </tbody>
                  </table>
                </details>
              )}
            </section>
          )}

          {!blocked && !probing && view === 'quarantine' && (
            <section className="fl-ws__panel" aria-labelledby="ws-quar-heading">
              <header className="fl-ws__panelhead">
                <h2 id="ws-quar-heading">Quarantine</h2>
                <span className="fl-caption">read-only · GET /api/v3/dead-letters</span>
              </header>
              {dead.result.status === 'ready' ? (
                <>
                  <p className="fl-caption" data-testid="quarantine-total">{dead.result.data.total === null ? NOT_MEASURED : dead.result.data.total} held · {dead.result.data.returned} listed</p>
                  <div className="fl-ws__tablewrap" tabIndex={0} role="region" aria-label="Quarantine records table">
                    <table className="fl-ws__table">
                      <thead><tr><th scope="col">Reason</th><th scope="col">Source</th><th scope="col">Digest</th></tr></thead>
                      <tbody>
                        {dead.result.data.entries.slice(0, 20).map((entry, index) => (
                          <tr key={`${entry.digest ?? index}`}><td><code>{entry.reason}</code></td><td>{entry.source}</td><td className="fl-ws__mono">{entry.digest ?? 'not provided'}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {dead.result.data.limitations.map(item => <p key={item} className="fl-caption">{item}</p>)}
                </>
              ) : dead.result.status === 'error' ? (
                <p className="fl-ws__empty">The quarantine read failed: {String((dead.result.error as Error)?.message ?? 'no answer')}.</p>
              ) : <p className="fl-ws__empty">Loading quarantine…</p>}
            </section>
          )}

          {!blocked && !probing && view === 'alerts' && (
            <section className="fl-ws__panel" aria-labelledby="ws-alerts-heading">
              <header className="fl-ws__panelhead">
                <h2 id="ws-alerts-heading">Anomaly evidence</h2>
                <span className="fl-caption">GET /api/metrics/anomalies · {SOURCE}</span>
              </header>
              {anomalies.result.status === 'ready' ? (
                <>
                  <p className="fl-caption">Scores are uncalibrated heuristics, not probabilities. Threshold {anomalies.result.data.threshold} · baseline {anomalies.result.data.baselineMin}–{anomalies.result.data.baselineLimit} windows.</p>
                  <div className="fl-ws__tablewrap" tabIndex={0} role="region" aria-label="Anomaly evidence table">
                    <table className="fl-ws__table">
                      <thead><tr><th scope="col">Window</th><th scope="col">Count</th><th scope="col">Status</th><th scope="col">Score</th><th scope="col">Flag</th></tr></thead>
                      <tbody>
                        {anomalies.result.data.windows.slice(-12).map(window => (
                          <tr key={window.minute}>
                            <th scope="row">{window.minute.slice(11, 16)}</th>
                            <td>{window.count}</td>
                            <td>{window.status}</td>
                            <td>{window.score === null ? NOT_MEASURED : `score ${window.score.toFixed(2)} · uncalibrated`}</td>
                            <td>{window.isAnomaly === null ? NOT_MEASURED : window.isAnomaly ? 'flagged' : 'not flagged'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : anomalies.result.status === 'error' ? (
                <p className="fl-ws__empty">The anomaly read failed: {String((anomalies.result.error as Error)?.message ?? 'no answer')}.</p>
              ) : <p className="fl-ws__empty">Loading anomaly evidence…</p>}
            </section>
          )}

          {view === 'runs' && (
            <section className="fl-ws__panel" aria-labelledby="ws-runs-heading">
              <header className="fl-ws__panelhead">
                <h2 id="ws-runs-heading">Recorded run</h2>
                <span className="fl-caption">static artifacts · no API call</span>
              </header>
              {replay.result.status === 'ready' ? (
                <>
                  <p className="fl-ws__notice" data-testid="runs-not-live" data-runtime-state="recorded"><b>RECORDED · NOT LIVE.</b> This run was recorded and is replayed from three static artifacts; nothing here reads a runtime, and a runtime failure elsewhere does not apply to it.</p>
                  <dl className="fl-ws__meta">
                    <div><dt>Recorded at</dt><dd>{replay.result.data.recordedAt}</dd></div>
                    <div><dt>Run hash</dt><dd className="fl-ws__mono">{replay.result.data.runHash}</dd></div>
                    <div><dt>Windows</dt><dd>{replay.result.data.windows.length}</dd></div>
                    <div><dt>Attribution</dt><dd>{replay.result.data.attribution}</dd></div>
                  </dl>
                  <p><a className="fl-btn fl-btn--ghost fl-btn--sm" href="#replay">Open the full recorded run</a></p>
                </>
              ) : replay.result.status === 'error' ? (
                <p className="fl-ws__empty">The recorded run could not be read: {String((replay.result.error as Error)?.message ?? 'no answer')}. <a href="#replay">Open the recorded run screen</a> for the detailed state.</p>
              ) : <p className="fl-ws__empty">Loading the recorded run…</p>}
            </section>
          )}
        </div>
      </div>

      <FlumeFooter />
    </main>
  );
}

function SourcesPanel({ state, envIngesting, operatorSource, eventCount }: { state: Loaded<Awaited<ReturnType<typeof loadWorkspaceState>>>; envIngesting: boolean; operatorSource: string | null; eventCount: number }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const api = useMemo(() => createSourcesApi(), []);
  const act = async (id: string, action: 'start' | 'pause' | 'resume' | 'disconnect') => {
    if (busy) return;
    setBusy(`${id}:${action}`);
    setMessage(null);
    try {
      await api.control(id, action);
      setMessage(`${action} sent for ${id}.`);
    } catch (error) {
      setMessage(`${action} failed: ${error instanceof Error ? error.message : 'no answer'}`);
    } finally {
      setBusy(null);
    }
  };
  if (state.status === 'error') return <p className="fl-ws__empty">The source list read failed: {String((state.error as Error)?.message ?? 'no answer')}.</p>;
  if (state.status === 'loading') return <p className="fl-ws__empty">Loading sources…</p>;
  const sources = state.data.sourceList.sources;
  return (
    <section className="fl-ws__panel" aria-labelledby="ws-sources-heading">
      <header className="fl-ws__panelhead">
        <h2 id="ws-sources-heading">Sources</h2>
        <span className="fl-caption" data-testid="ws-sources-count" data-operator-source={operatorSource ?? ''}>GET /api/sources · {sources.length} configured{sources.length === 0 && operatorSource ? ` · operator source running: ${operatorSource}` : ''}</span>
        <a className="fl-btn fl-btn--primary fl-btn--sm" data-testid="ws-add-source" href="#sources" onClick={event => { event.preventDefault(); location.hash = 'sources'; }}>Add a source</a>
      </header>
      {message && <p className="fl-ws__notice" role="status">{message}</p>}
      {sources.length === 0 ? (
        <p className="fl-ws__empty">
          No source is configured in this list.{' '}
          <a href="#sources" onClick={event => { event.preventDefault(); location.hash = 'sources'; }}>Open the Sources screen</a> to add one — Wikimedia SSE, USGS polling or a CSV upload, validate, preview and start it there.
          {envIngesting && ` The projection holds ${eventCount.toLocaleString('en-US')} records: the runtime is ingesting from the source it was started with${operatorSource ? ` (${operatorSource})` : ' (LIVELENS_SOURCE)'}, which is not managed in this list — the Overview counts it.`}
        </p>
      ) : (
        <ul className="fl-ws__sources">
          {sources.map(source => (
            <li key={source.id} data-source={source.id} data-state={source.state}>
              <div>
                <b>{source.name || source.id}</b>
                <span className="fl-caption">{source.adapter} · state {source.state} · records {source.recordsIngested ?? NOT_MEASURED}</span>
                {source.lastError && <span className="fl-ws__error">{source.lastError}</span>}
              </div>
              <div className="fl-ws__sourceactions">
                {(['start', 'pause', 'resume', 'disconnect'] as const).map(action => (
                  <button key={action} type="button" className="fl-btn fl-btn--ghost fl-btn--sm" disabled={busy !== null} onClick={() => act(source.id, action)}>
                    {busy === `${source.id}:${action}` ? '…' : action}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
