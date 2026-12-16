import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LastError, Panel, SkeletonRows, State, StatusTag } from '../components';
import { Spinner } from '../ui';
import { useDeferredFlag } from '../motion';
import {
  ADAPTERS, MAX_UPLOAD_BYTES, SourceApiError, createSourcesApi, errorView, formatCount,
  formatTime, removalCopy, sourceActions, sourceRowSummary, stateView, validateUpload,
} from '../sources';
import type { ActionKey, AdapterKind, PreviewResult, ProjectionLag, PublishState, Source, SourcesData, ValidateResult } from '../sources';

type Result =
  | { kind: 'validate'; ok: boolean; text: string }
  | { kind: 'preview'; preview: PreviewResult }
  | { kind: 'info'; text: string };

type Notice = { kind: 'unavailable' | 'permission' | 'validation' | 'other'; message: string; retry: () => void };

const adapterLabel = (kind: AdapterKind) => ADAPTERS.find(a => a.kind === kind)?.label ?? kind;

export function Sources({ onOpenSource }: { onOpenSource?: (id: string) => void } = {}) {
  const api = useMemo(() => createSourcesApi(), []);
  const [data, setData] = useState<SourcesData | null>(null);
  const [lag, setLag] = useState<ProjectionLag | null>(null);
  const [publish, setPublish] = useState<Record<string, PublishState>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState<{ id: string; action: ActionKey } | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ source: Source; purge: boolean; busy: boolean } | null>(null);
  const inFlight = useRef<string | null>(null);
  const showLoading = useDeferredFlag(!data && !loadError);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [next, ingest] = await Promise.all([api.list(), api.ingestState().catch(() => null)]);
      setData(next);
      if (ingest) { setLag(ingest.projection); setPublish(ingest.publish); }
      setLoadError(null);
    } catch (error) {
      const status = error instanceof SourceApiError ? error.status : 0;
      const detail = error instanceof SourceApiError ? error.detail : 'The API response could not be read.';
      setLoadError(errorView(status, detail).message);
    } finally {
      setRefreshing(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!inFlight.current) void load(); }, 15_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function recoverPublish(source: Source, action: 'retry' | 'abandon') {
    if (inFlight.current) return;
    inFlight.current = source.id;
    setPending({ id: source.id, action: action === 'retry' ? 'start' : 'remove' });
    setNotice(null);
    try {
      await api.recoverPublish(source.id, action);
      await load();
    } catch (error) {
      fail(error, () => { void recoverPublish(source, action); });
      await load();
    } finally {
      inFlight.current = null;
      setPending(null);
    }
  }

  const fail = (error: unknown, retry: () => void) => {
    const status = error instanceof SourceApiError ? error.status : 0;
    const detail = error instanceof SourceApiError ? error.detail : 'The request failed before the API answered.';
    const view = errorView(status, detail);
    setNotice({ ...view, retry });
  };

  async function perform(source: Source, key: ActionKey) {
    if (inFlight.current) return;
    inFlight.current = source.id;
    setPending({ id: source.id, action: key });
    setNotice(null);
    setResults(current => { const next = { ...current }; delete next[source.id]; return next; });
    try {
      if (key === 'validate') {
        const result: ValidateResult = await api.validate(source.id);
        setResults(current => ({ ...current, [source.id]: { kind: 'validate', ok: result.ok, text: result.detail } }));
      } else if (key === 'preview') {
        const preview = await api.preview(source.id);
        setResults(current => ({ ...current, [source.id]: { kind: 'preview', preview } }));
      } else if (key === 'edit') {
        setEditing(source.id);
      } else if (key === 'remove') {
        setRemoving({ source, purge: false, busy: false });
        return;
      } else {
        await api.control(source.id, key);
      }
      await load();
    } catch (error) {
      fail(error, () => { void perform(source, key); });
      await load();
    } finally {
      inFlight.current = null;
      setPending(null);
    }
  }

  async function confirmRemove() {
    if (!removing || removing.busy) return;
    const { source, purge } = removing;
    setRemoving({ ...removing, busy: true });
    try {
      await api.remove(source.id, purge);
      setRemoving(null);
      setNotice({ kind: 'other', message: purge ? `Removed ${source.name} and deleted its ingested data.` : `Removed the configuration for ${source.name}. Ingested data was kept.`, retry: () => { void load(); } });
      await load();
    } catch (error) {
      setRemoving(null);
      fail(error, () => { void confirmRemove(); });
    }
  }

  const sources = data?.sources ?? [];
  const adapters = data?.adapters ?? ADAPTERS.map(a => a.kind);

  return <div className="stack sources-workspace">
    <Panel
      title="Data sources"
      aside={<div className="row">
        <span className="small muted" data-testid="source-count">{sources.length} configured</span>
        <button className="action" onClick={() => void load()} disabled={refreshing} aria-busy={refreshing} aria-label="Refresh sources">{refreshing ? <><Spinner label="Refreshing sources" /> Refreshing…</> : 'Refresh'}</button>
        <button className="action primary" onClick={() => setAdding(v => !v)} aria-expanded={adding}>{adding ? 'Close' : 'Add source'}</button>
      </div>}
    >
      {loadError && <div className="state-note error" role="alert">
        <strong>The source list could not be read.</strong> {loadError}
        <div className="row"><button className="action" onClick={() => void load()}>Retry</button></div>
      </div>}
      {!data && !loadError && (showLoading
        ? <><SkeletonRows rows={4} label="Reading the configured sources from the API" /><p className="small muted">Reading the configured sources from the API…</p></>
        : null)}

      {data && sources.length === 0 && <div className="sources-empty" data-testid="sources-empty">
        <State kind="empty">No sources configured. Nothing is being ingested.</State>
        <p className="small">First, add a source: Wikimedia SSE for push events, USGS for polling, or a CSV file you upload. Validate it, preview real records, then start it. Ingestion begins only after you start the source.</p>
        {!adding && <button className="action primary" onClick={() => setAdding(true)}>Add the first source</button>}
      </div>}

      {adding && <AddSource
        adapters={adapters}
        onCreate={async input => { await api.create(input); await load(); setAdding(false); setNotice(null); }}
        onUpload={async (file, progress) => { await api.uploadCsv(file, progress); await load(); setAdding(false); setNotice(null); }}
      />}

      {sources.length > 0 && <div className="source-list">
        {sources.map(source => {
          const state = stateView(source);
          const busy = pending?.id === source.id;
          const pendingAction = busy ? pending?.action : undefined;
          const displayState = pendingAction === 'start' || pendingAction === 'resume'
            ? { word: 'Connecting', tone: 'degraded' as const, reason: `Requesting ${pendingAction}; waiting for the server to confirm.` }
            : state;
          const result = results[source.id];
          return <article className="source-row" key={source.id} data-source-id={source.id} data-adapter={source.adapter} data-state={source.state} aria-label={sourceRowSummary(source)}>
            <div className="source-ident">
              <div className="src-name">{source.name}</div>
              <div className="small muted">{adapterLabel(source.adapter)} · <span className="num">{source.id}</span></div>
            </div>
            <div className="source-state">
              <StatusTag status={displayState.tone} word={displayState.word} />
              <p className="small source-reason">{source.lastError ? <LastError text={source.lastError} /> : displayState.reason}</p>
            </div>
            <div className="source-meter">
              <div className="small muted">Records ingested</div>
              <div className="num">{formatCount(source.recordsIngested)}</div>
              {lag?.messages !== null && lag?.messages !== undefined && lag.messages > 0 && <div className="small muted" data-testid="awaiting-projection">ingested, awaiting projection: <span className="num">{lag.messages.toLocaleString()}</span></div>}
              <div className="small muted">Last event</div>
              <div className="num-small">{formatTime(source.lastEventAt)}</div>
            </div>
            <div className="source-actions">
              {onOpenSource && <button className="action small" data-action="inspect" aria-label={`Inspect ${source.name}`} onClick={() => onOpenSource(source.id)}>Inspect</button>}
              {sourceActions(source).map(action => <button
                key={action.key}
                className={`action small ${action.key === 'remove' ? 'danger-ghost' : ''}`}
                data-action={action.key}
                disabled={busy}
                aria-busy={busy && pendingAction === action.key}
                title={busy ? 'Another action is still running for this source' : undefined}
                aria-label={`${action.label} ${source.name}${busy ? ' (disabled: another action is running)' : ''}`}
                onClick={() => void perform(source, action.key)}
              >{busy && pendingAction === action.key ? <><Spinner label={`${action.label} in progress`} /> {action.label}</> : action.label}</button>)}
            </div>
            {busy && <p className="small muted source-pending" role="status">Requesting {pendingAction}…</p>}
            {(() => {
              const batch = publish[source.id];
              if (!batch || (batch.stage !== 'publishing' && batch.stage !== 'failed')) return null;
              const stuck = batch.stuckSeconds !== null ? `${batch.stuckSeconds}s` : 'an unknown time';
              return <div className={`source-publish ${batch.stalled ? 'bad' : ''}`} role="status" data-testid="publish-batch">
                <span className="small">{batch.stalled ? 'Stalled publish' : batch.stage === 'failed' ? 'Failed publish' : 'Publishing'}: batch <span className="num">{batch.digest.slice(0, 12)}</span> for {stuck} (acknowledged {batch.acknowledged} of {batch.total}). {batch.reason ?? 'The batch is still inside the publish budget.'}</span>
                <span className="publish-actions">
                  <button className="action small" disabled={busy} title={busy ? 'Another action is still running for this source' : undefined} aria-label={busy ? 'Retry publish (disabled: another action is running)' : undefined} onClick={() => void recoverPublish(source, 'retry')}>Retry publish</button>
                  <button className="action small danger-ghost" disabled={busy} title={busy ? 'Another action is still running for this source' : undefined} aria-label={busy ? 'Abandon publish (disabled: another action is running)' : undefined} onClick={() => void recoverPublish(source, 'abandon')}>Abandon publish</button>
                </span>
              </div>;
            })()}

            {result?.kind === 'validate' && <div className={`source-result ${result.ok ? 'ok' : 'bad'}`} role="status" data-testid="validate-result">
              <StatusTag status={result.ok ? 'healthy' : 'failed'} word={result.ok ? 'Valid' : 'Invalid'} />
              <span className="small">{result.text}</span>
            </div>}
            {result?.kind === 'preview' && (result.preview.ok
              ? <PreviewTable records={result.preview.records} name={source.name} />
              : <div className="source-result bad" role="status" data-testid="preview-error"><StatusTag status="failed" word="Preview failed" /><span className="small">{result.preview.detail}</span></div>)}

            {editing === source.id && <EditSource source={source} onCancel={() => setEditing(null)} onSave={async config => {
              try {
                await api.update(source.id, config);
                setEditing(null);
                await load();
              } catch (error) {
                setEditing(null);
                fail(error, () => { void perform(source, 'edit'); });
              }
            }} />}
          </article>;
        })}
      </div>}
    </Panel>

    {notice && <div className={`state-note error notice notice-${notice.kind}`} role="alert" data-testid="sources-notice">
      <span>{notice.message}</span>
      <button className="action" onClick={() => { setNotice(null); notice.retry(); }}>Retry</button>
    </div>}

    {removing && <RemoveDialog
      source={removing.source}
      purge={removing.purge}
      busy={removing.busy}
      onToggle={purge => setRemoving({ ...removing, purge })}
      onCancel={() => setRemoving(null)}
      onConfirm={() => void confirmRemove()}
    />}
  </div>;
}

function PreviewTable({ records, name }: { records: Record<string, string | number | boolean | null>[]; name: string }) {
  if (records.length === 0) return <p className="small muted source-result" role="status">Preview returned no records. The source may be idle or empty.</p>;
  const keys: string[] = [];
  for (const record of records) for (const key of Object.keys(record)) if (!keys.includes(key) && keys.length < 6) keys.push(key);
  return <div className="source-preview" data-testid="preview-table">
    <table className="data-table">
      <caption className="visually-hidden">Sample records previewed from {name}</caption>
      <thead><tr>{keys.map(key => <th scope="col" key={key}>{key}</th>)}</tr></thead>
      <tbody>{records.map((record, index) => <tr key={index}>{keys.map(key => <td key={key} className="small">{record[key] === null || record[key] === undefined ? '—' : String(record[key]).slice(0, 60)}</td>)}</tr>)}</tbody>
    </table>
    <p className="small muted">Showing {records.length} of up to 5 records returned by the API.</p>
  </div>;
}

function AddSource({ adapters, onCreate, onUpload }: {
  adapters: AdapterKind[];
  onCreate: (input: { adapter: AdapterKind; config: Record<string, string | number> }) => Promise<void>;
  onUpload: (file: File, progress: (loaded: number, total: number) => void) => Promise<void>;
}) {
  const available = ADAPTERS.filter(a => adapters.includes(a.kind));
  const [adapter, setAdapter] = useState<AdapterKind>(available[0]?.kind ?? 'wikimedia.recentchange');
  const [endpoint, setEndpoint] = useState('');
  const [userAgent, setUserAgent] = useState('');
  const [pollInterval, setPollInterval] = useState('60');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const busyRef = useRef(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    setError(null);
    if (adapter === 'upload.csv') {
      if (!file) { setError('Choose a CSV file before adding the source.'); return; }
      const problem = validateUpload(file);
      if (problem) { setError(problem); return; }
      busyRef.current = true; setBusy(true);
      try {
        await onUpload(file, (loaded, total) => setProgress(Math.round((loaded / total) * 100)));
      } catch (caught) {
        const detail = caught instanceof SourceApiError ? caught.detail : 'The upload failed.';
        const status = caught instanceof SourceApiError ? caught.status : 0;
        setError(errorView(status, detail).message);
      } finally {
        busyRef.current = false; setBusy(false); setProgress(null);
      }
      return;
    }
    if (endpoint.trim() && !/^https?:\/\//i.test(endpoint.trim())) {
      setError('The endpoint must start with http:// or https://.');
      return;
    }
    if (adapter === 'wikimedia.recentchange' && !userAgent.trim()) {
      setError('A single-line User-Agent is required by the Wikimedia stream.');
      return;
    }
    const interval = Number(pollInterval);
    if (adapter === 'usgs.earthquake.summary' && (!Number.isInteger(interval) || interval < 60)) {
      setError('The poll interval must be a whole number of seconds, at least 60.');
      return;
    }
    const config: Record<string, string | number> = {};
    if (endpoint.trim()) config.endpoint = endpoint.trim();
    if (adapter === 'wikimedia.recentchange') config.user_agent = userAgent.trim();
    if (adapter === 'usgs.earthquake.summary') config.poll_interval_seconds = interval;
    busyRef.current = true; setBusy(true);
    try {
      await onCreate({ adapter, config });
    } catch (caught) {
      const detail = caught instanceof SourceApiError ? caught.detail : 'The source could not be added.';
      const status = caught instanceof SourceApiError ? caught.status : 0;
      setError(errorView(status, detail).message);
    } finally {
      busyRef.current = false; setBusy(false);
    }
  };

  return <form className="add-source" onSubmit={submit} aria-label="Add a source" data-testid="add-source">
    <fieldset className="adapter-picker">
      <legend className="small muted">Adapter</legend>
      <div className="seg" role="group" aria-label="Source adapter">
        {available.map(item => <button type="button" key={item.kind} className={adapter === item.kind ? 'active' : ''} aria-pressed={adapter === item.kind} onClick={() => { setAdapter(item.kind); setError(null); }}>{item.label}</button>)}
      </div>
      <p className="small muted">{ADAPTERS.find(a => a.kind === adapter)?.help}</p>
    </fieldset>

    <div className="add-fields">
      {adapter !== 'upload.csv' && <label className="field-label" htmlFor="source-endpoint">Endpoint (optional)
        <input id="source-endpoint" className="field" value={endpoint} onChange={e => setEndpoint(e.target.value)} placeholder={adapter === 'usgs.earthquake.summary' ? 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson' : 'https://stream.wikimedia.org/v2/stream/recentchange'} inputMode="url" />
      </label>}
      {adapter === 'wikimedia.recentchange' && <label className="field-label" htmlFor="source-agent">User-Agent
        <input id="source-agent" className="field" value={userAgent} onChange={e => setUserAgent(e.target.value)} placeholder="LiveLens dashboard (operator contact)" maxLength={256} required />
      </label>}
      {adapter === 'usgs.earthquake.summary' && <label className="field-label" htmlFor="source-interval">Poll interval (seconds)
        <input id="source-interval" className="field" type="number" min={60} step={1} value={pollInterval} onChange={e => setPollInterval(e.target.value)} />
      </label>}
      {adapter === 'upload.csv' && <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        data-testid="csv-dropzone"
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); const picked = event.dataTransfer.files[0]; if (picked) { setFile(picked); setError(validateUpload(picked)); } }}
      >
        <label htmlFor="csv-file" className="dropzone-label">Drop a CSV file here, or choose one
          <span className="small muted">Accepted: .csv up to {MAX_UPLOAD_BYTES / 1024 / 1024} MiB.</span>
        </label>
        <input id="csv-file" type="file" accept=".csv,text/csv" className="visually-hidden" onChange={event => { const picked = event.target.files?.[0] ?? null; setFile(picked); setError(picked ? validateUpload(picked) : null); }} />
        {file && <p className="small num">{file.name} · {(file.size / 1024).toFixed(1)} KiB</p>}
        {progress !== null && <progress value={progress} max={100} aria-label="Upload progress">{progress}%</progress>}
      </div>}
    </div>

    {error && <p className="state-note error" role="alert" data-testid="add-error">{error}</p>}
    <div className="row">
      <button className="action primary" type="submit" disabled={busy}>{busy ? 'Adding…' : adapter === 'upload.csv' ? 'Upload CSV source' : 'Add source'}</button>
    </div>
  </form>;
}

function EditSource({ source, onSave, onCancel }: { source: Source; onSave: (config: Record<string, string | number>) => Promise<void>; onCancel: () => void }) {
  const [endpoint, setEndpoint] = useState(typeof source.config.endpoint === 'string' ? source.config.endpoint : '');
  const [userAgent, setUserAgent] = useState('');
  const [pollInterval, setPollInterval] = useState(String(typeof source.config.poll_interval_seconds === 'number' ? source.config.poll_interval_seconds : 60));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wikimedia = source.adapter === 'wikimedia.recentchange';
  const usgs = source.adapter === 'usgs.earthquake.summary';
  return <form className="add-source edit-source" aria-label={`Edit ${source.name}`} onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const config: Record<string, string | number> = {};
    if (endpoint.trim()) config.endpoint = endpoint.trim();
    if (wikimedia && userAgent.trim()) config.user_agent = userAgent.trim();
    if (usgs) {
      const interval = Number(pollInterval);
      if (!Number.isInteger(interval) || interval < 60) { setError('The poll interval must be a whole number of seconds, at least 60.'); return; }
      config.poll_interval_seconds = interval;
    }
    setError(null);
    setBusy(true);
    await onSave(config);
    setBusy(false);
  }}>
    {source.adapter !== 'upload.csv' && <label className="field-label" htmlFor={`edit-endpoint-${source.id}`}>Endpoint
      <input id={`edit-endpoint-${source.id}`} className="field" value={endpoint} onChange={e => setEndpoint(e.target.value)} inputMode="url" />
    </label>}
    {wikimedia && <label className="field-label" htmlFor={`edit-agent-${source.id}`}>User-Agent {source.config.user_agent_set ? '(set; enter a new value to replace)' : ''}
      <input id={`edit-agent-${source.id}`} className="field" value={userAgent} onChange={e => setUserAgent(e.target.value)} maxLength={256} />
    </label>}
    {usgs && <label className="field-label" htmlFor={`edit-interval-${source.id}`}>Poll interval (seconds)
      <input id={`edit-interval-${source.id}`} className="field" type="number" min={60} step={1} value={pollInterval} onChange={e => setPollInterval(e.target.value)} />
    </label>}
    {error && <p className="state-note error" role="alert">{error}</p>}
    <div className="row">
      <button className="action primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
      <button className="action" type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

function RemoveDialog({ source, purge, busy, onToggle, onCancel, onConfirm }: { source: Source; purge: boolean; busy: boolean; onToggle: (purge: boolean) => void; onCancel: () => void; onConfirm: () => void }) {
  const copy = removalCopy(purge);
  return <div className="dlg-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="dlg" role="dialog" aria-modal="true" aria-labelledby="remove-title" aria-describedby="remove-body" data-testid="remove-dialog" onKeyDown={event => { if (event.key === 'Escape') onCancel(); }}>
      <h2 id="remove-title">{copy.title}</h2>
      <p id="remove-body">{copy.body}</p>
      <p className="small muted">Source: <span className="num">{source.name}</span> ({source.id}).</p>
      <label className="check">
        <input type="checkbox" checked={purge} onChange={event => onToggle(event.target.checked)} />
        Also permanently delete ingested data (cannot be undone)
      </label>
      <p className="small muted">Leave this unchecked to keep every record. Removing configuration never deletes data by default.</p>
      <div className="row dlg-actions">
        <button className="action" autoFocus onClick={onCancel} disabled={busy}>Cancel</button>
        <button className={`action ${purge ? 'danger' : 'danger-ghost'}`} onClick={onConfirm} disabled={busy}>{busy ? 'Removing…' : copy.confirm}</button>
      </div>
    </div>
  </div>;
}
