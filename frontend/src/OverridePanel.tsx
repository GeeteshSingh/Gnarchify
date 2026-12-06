import { useEffect, useMemo, useState } from 'react';
import { Kv, Panel, State } from './components';
import { LABELS, OverrideError, loadOverrideState, loadReported, submitOverride, overrideErrorText, validateOverride } from './overrides';
import type { ActiveOverride, Label, OverrideEntry, OverrideState } from './overrides';
import { useObservation } from './useObservation';

const OPERATOR_KEY = 'livelens.operator';
type Loaded<T> = { status: 'loading' } | { status: 'error'; detail: string } | { status: 'ready'; data: T };
type Pending = { entry: OverrideEntry; request: { actor: string; reason: string; fromLabel: Label | null; toLabel: Label | null } } | null;

function readOperator(): string {
  try { return localStorage.getItem(OPERATOR_KEY) ?? ''; } catch { return ''; }
}

function load<T>(path: (signal: AbortSignal) => Promise<T>): { result: Loaded<T>; retry: () => void } {
  const [result, setResult] = useState<Loaded<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    let live = true;
    setResult({ status: 'loading' });
    path(controller.signal)
      .then(data => { if (live) setResult({ status: 'ready', data }); })
      .catch((error: unknown) => {
        if (!live) return;
        const detail = error instanceof OverrideError ? error.message : 'the API did not answer';
        setResult({ status: 'error', detail });
      })
      .finally(() => clearTimeout(timeout));
    return () => { live = false; clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
  return { result, retry: () => setAttempt(n => n + 1) };
}

const short = (sha: string) => sha.slice(0, 12);

/**
 * Classification override with its audit trail. The control exists only where the API advertises a
 * writable, append-only store: a 503 from the read route disables writing and says so.
 */
export function OverridePanel({ source }: { source: string }) {
  const state = load<OverrideState>(signal => loadOverrideState(source, signal));
  const reported = useObservation(`reported:${source}`, signal => loadReported(source, signal));
  const [actor, setActor] = useState(readOperator);
  const [reason, setReason] = useState('');
  const [toLabel, setToLabel] = useState<Label | ''>('');
  const [pending, setPending] = useState<Pending>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<OverrideEntry | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { try { localStorage.setItem(OPERATOR_KEY, actor); } catch { /* private mode keeps it in memory */ } }, [actor]);

  const writable = state.result.status === 'ready' && state.result.data.appendOnly;
  const computed: Label | null = reported.result.status === 'ready' ? reported.result.data.computedLabel : null;
  const active: ActiveOverride | null = reported.result.status === 'ready' && reported.result.data.overrideApplied ? reported.result.data.override : null;
  const history = state.result.status === 'ready' ? state.result.data.history : [];
  const chainValid = state.result.status === 'ready' ? state.result.data.chainValid : null;

  const target = toLabel === '' ? (active ? active.label : computed) : toLabel;
  const request = { source, actor, reason, fromLabel: computed, toLabel: target };
  const validation = validateOverride(request);
  const capacity = state.result.status === 'ready' ? `${history.length} of ${state.result.data.capacityPerSource} entries` : 'capacity unknown';

  const optimistic: OverrideEntry | null = pending ? {
    ...pending.entry,
    recordedAt: new Date().toISOString(),
    entrySha256: '0'.repeat(64)
  } : null;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFailure(null);
    const message = validateOverride(request);
    if (message) { setFailure(message); return; }
    setBusy(true);
    setPending({ entry: { id: history.length + 1, actor: request.actor.trim(), reason: request.reason.trim(), fromLabel: request.fromLabel, toLabel: request.toLabel, recordedAt: new Date().toISOString(), entrySha256: '0'.repeat(64) }, request: { actor: request.actor, reason: request.reason, fromLabel: request.fromLabel, toLabel: request.toLabel } });
    const controller = new AbortController();
    try {
      const entry = await submitOverride(request, controller.signal);
      setConfirmed(entry);
      setPending(null);
      setReason('');
      state.retry();
      reported.retry();
    } catch (error: unknown) {
      setPending(null);
      setFailure(error instanceof OverrideError ? overrideErrorText(error.status, error.message) : 'The override did not reach the audit trail: the API did not answer. Nothing was written.');
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(() => [...history].reverse(), [history]);

  return (
    <Panel title="Classification override" aside={<span className="small muted">{writable ? 'append-only audit trail' : 'read-only'}</span>}>
      {state.result.status === 'loading' && <State kind="loading">Loading the override history…</State>}
      {state.result.status === 'error' && <>
        <State kind="error">Overrides are read-only here: {state.result.detail}. No override can be written or verified from this screen.</State>
        <button className="action" onClick={state.retry}>Retry</button>
      </>}
      {state.result.status === 'ready' && <>
        <div className="verdict-row">
          <span className="verdict" id="override-computed">{computed ?? 'UNKNOWN'}</span>
          <span className="muted num-small">{computed ? 'reported label from /classification' : 'classification unavailable'}</span>
        </div>
        <Kv label="Active override">{active
          ? <span data-testid="override-active">{`${active.label} · ${active.actor} · ${active.recordedAt} · ${active.reason}`}</span>
          : 'None in force: the reported label is the computed label'}</Kv>
        <Kv label="Chain">{chainValid === null ? 'unknown' : chainValid
          ? <span className="small">Every entry re-hashes to its predecessor ({history.length} checked)</span>
          : <span className="tag failed"><span aria-hidden="true">✕</span>History failed its integrity check</span>}</Kv>
        <Kv label="Log">{capacity}</Kv>

        {failure && <p className="state-note error" role="alert" data-testid="override-error">{failure}</p>}
        {confirmed && <p className="state-note" role="status" data-testid="override-confirmed">{`Recorded by the API at ${confirmed.recordedAt} as entry ${confirmed.id}; entry digest ${short(confirmed.entrySha256)}.`}</p>}

        <form className="override-form" onSubmit={onSubmit} aria-describedby="override-form-help">
          <div className="row">
            <label className="small muted" htmlFor="override-author">Author</label>
            <input id="override-author" className="field" value={actor} onChange={e => setActor(e.target.value)} maxLength={64} autoComplete="off" disabled={!writable || busy} placeholder="who is making this change" />
            <label className="small muted" htmlFor="override-label">Report as</label>
            <select id="override-label" value={toLabel} onChange={e => setToLabel(e.target.value as Label | '')} disabled={!writable || busy}>
              <option value="">{target ?? 'choose a label'}</option>
              {LABELS.filter(l => l !== target).map(l => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div className="row">
            <label className="small muted" htmlFor="override-reason">Reason</label>
            <input id="override-reason" className="field" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} autoComplete="off" disabled={!writable || busy} placeholder="why the reported label should change" />
            <button className="action" type="submit" disabled={!writable || busy} data-testid="override-submit">{busy ? 'Recording…' : `Record override${target ? ` → ${target}` : ''}`}</button>
          </div>
          <p className="small muted" id="override-form-help">
            {writable
              ? 'The API stamps the time, links each entry to the previous digest and never rewrites history. The detector keeps running, so its own label stays visible.'
              : 'Writing is disabled: this screen cannot advertise a writable override store.'}
            {validation && writable ? ` ${validation}` : ''}
          </p>
        </form>

        <table className="data-table" data-testid="override-history">
          <caption className="visually-hidden">Append-only override history for {source}, newest first</caption>
          <thead><tr><th scope="col">Recorded</th><th scope="col">Author</th><th scope="col">Change</th><th scope="col">Reason</th><th scope="col">Entry digest</th></tr></thead>
          <tbody>
            {optimistic && <tr className="pending" data-testid="override-pending" aria-busy="true">
              <th scope="row">{optimistic.recordedAt}</th><td>{optimistic.actor}</td>
              <td>{`${optimistic.fromLabel ?? '—'} → ${optimistic.toLabel ?? 'clear'}`}</td><td>{optimistic.reason}</td>
              <td className="muted">saving…</td>
            </tr>}
            {rows.map(entry => <tr key={entry.id} data-testid="override-row">
              <th scope="row">{entry.recordedAt}</th><td>{entry.actor}</td>
              <td>{`${entry.fromLabel ?? '—'} → ${entry.toLabel ?? 'clear'}`}</td><td>{entry.reason}</td>
              <td className="num muted">{short(entry.entrySha256)}</td>
            </tr>)}
            {!optimistic && rows.length === 0 && <tr><td colSpan={5} className="muted">No override has ever been recorded for this source. The reported label is the detector's own.</td></tr>}
          </tbody>
        </table>
      </>}
    </Panel>
  );
}
