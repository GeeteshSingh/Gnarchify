import { useMemo, useState } from 'react';
import RULE_DOC from '../playground/architecture-rules.v1.json';
import { evaluate, formatBytes } from '../playground/checker.ts';
import type { Design, Report, RuleDoc, Status } from '../playground/checker.ts';
import { STARTERS, DEFAULT_DESIGN } from '../playground/starters.ts';

const DOC = RULE_DOC as unknown as RuleDoc;

const STATUS_LABEL: Record<Status, string> = {
  error: 'Error', warning: 'Warning', recommendation: 'Recommendation', info: 'Info',
  passed: 'Passed', insufficient_information: 'Insufficient information', not_applicable: 'Not applicable',
};
const STATUS_ORDER: Status[] = ['error', 'warning', 'recommendation', 'info', 'insufficient_information', 'passed', 'not_applicable'];
const STATUS_CLASS: Record<Status, string> = {
  error: 'failed', warning: 'degraded', recommendation: 'rec', info: 'rec',
  passed: 'passed', insufficient_information: 'unknown', not_applicable: 'na',
};

function StatusTag({ status }: { status: Status }) {
  const icon = status === 'passed' ? '●' : status === 'error' ? '✕' : status === 'warning' ? '▲'
    : status === 'not_applicable' ? '–' : status === 'insufficient_information' ? '?' : '◆';
  return <span className={`tag ${STATUS_CLASS[status]}`}><span aria-hidden="true" className="tag-icon">{icon}</span>{STATUS_LABEL[status]}</span>;
}

/* ---- form primitives ---- */
function Select<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hint?: string }) {
  return (
    <label className="field-label">
      {props.label}
      <select className="field" value={props.value} onChange={e => props.onChange(e.target.value as T)}>
        {props.options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      {props.hint && <span className="muted small">{props.hint}</span>}
    </label>
  );
}

function Num(props: { label: string; value: number | null; onChange: (v: number | null) => void; placeholder?: string; hint?: string }) {
  return (
    <label className="field-label">
      {props.label}
      <input className="field num" type="number" min={0} inputMode="numeric" value={props.value ?? ''} placeholder={props.placeholder}
        onChange={e => { const raw = e.target.value; props.onChange(raw === '' ? null : Math.max(0, Number(raw))); }} />
      {props.hint && <span className="muted small">{props.hint}</span>}
    </label>
  );
}

function Bool(props: { label: string; value: boolean | null; onChange: (v: boolean | null) => void }) {
  return (
    <Select label={props.label} value={props.value === null ? 'unspecified' : props.value ? 'yes' : 'no'}
      options={[['unspecified', 'Not specified'], ['yes', 'On'], ['no', 'Off']]}
      onChange={v => props.onChange(v === 'unspecified' ? null : v === 'yes')} />
  );
}

export function ArchitectureChecker() {
  const [design, setDesign] = useState<Design>(DEFAULT_DESIGN);
  const [report, setReport] = useState<Report>(() => evaluate(DEFAULT_DESIGN, DOC));
  const [activeStarter, setActiveStarter] = useState(STARTERS[0].id);
  const set = <K extends keyof Design>(key: K, value: Design[K]) => setDesign(d => ({ ...d, [key]: value }));

  const loadStarter = (id: string) => {
    const starter = STARTERS.find(s => s.id === id);
    if (!starter) return;
    setDesign(starter.design);
    setActiveStarter(id);
    setReport(evaluate(starter.design, DOC));
  };

  const run = (event?: React.FormEvent) => {
    event?.preventDefault();
    setReport(evaluate(design, DOC));
  };

  const triggered = report.findings.filter(f => ['error', 'warning', 'recommendation', 'info'].includes(f.status));
  const ordered = useMemo(() => [...report.findings].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)), [report]);

  return (
    <main className="landing checker" id="main" tabIndex={-1}>
      <section className="hero">
        <p className="eyebrow">PLAYGROUND · ARCHITECTURE CHECKER</p>
        <h1>Check a design against published engineering guidance.</h1>
        <p className="hero-lead muted">Describe a pipeline and this checker evaluates the relationships between your choices against a versioned rule set. Every value is example; nothing here is a deployment plan.</p>
        <p className="checker-disclaimer" role="note">
          <strong>Conceptual check, not a guarantee.</strong> This compares your inputs against published engineering guidance. It is not a deployment plan, not production readiness, and not a guarantee that an architecture will meet its goals. No score is shown because none would be meaningful.
        </p>
      </section>

      <section className="landing-section" aria-labelledby="starters-heading">
        <p className="eyebrow">STARTING POINTS</p>
        <h2 id="starters-heading">Load a starter, then change what you need</h2>
        <div className="starter-grid">
          {STARTERS.map(s => (
            <button key={s.id} type="button" className={`starter${activeStarter === s.id ? ' active' : ''}`}
              aria-pressed={activeStarter === s.id} onClick={() => loadStarter(s.id)}>
              <span className="starter-label">{s.label}</span>
              <span className="muted small">{s.blurb}</span>
            </button>
          ))}
        </div>
      </section>

      <form className="checker-form" onSubmit={run} aria-labelledby="design-heading">
        <h2 id="design-heading">Design inputs</h2>
        <fieldset>
          <legend>Source and workload</legend>
          <div className="add-fields">
            <Select label="Source type" value={design.sourceType} onChange={v => set('sourceType', v)}
              options={[['push_stream', 'Push stream (SSE / websocket)'], ['polling_api', 'Polling API'], ['static_file', 'Static file / upload'], ['database_cdc', 'Database change feed'], ['unspecified', 'Not specified']]} />
            <Select label="Workload" value={design.workload} onChange={v => set('workload', v)}
              options={[['streaming', 'Streaming (continuous)'], ['micro_batch', 'Micro-batch (short interval)'], ['bounded_batch', 'Bounded batch (one run)'], ['unspecified', 'Not specified']]} />
            <Select label="Latency requirement" value={design.latency} onChange={v => set('latency', v)}
              options={[['realtime', 'Real time (< 1 s)'], ['near_realtime', 'Near real time (seconds–minutes)'], ['batch', 'Batch (minutes+)'], ['unspecified', 'Not specified']]} />
            <Select label="Time semantics" value={design.timeSemantics} onChange={v => set('timeSemantics', v)}
              options={[['event_time', 'Event time (from payload)'], ['processing_time', 'Processing time (clock at ingest)'], ['unspecified', 'Not specified']]} />
            <Select label="Late-event policy" value={design.lateEventPolicy} onChange={v => set('lateEventPolicy', v)}
              options={[['none', 'None'], ['drop', 'Drop after allowed lateness'], ['reprocess', 'Reprocess into corrected window'], ['side_output', 'Route to a side output'], ['unspecified', 'Not specified']]} />
          </div>
        </fieldset>

        <fieldset>
          <legend>Volume and retention</legend>
          <div className="add-fields">
            <Num label="Estimated event rate (events/s)" value={design.eventRate} onChange={v => set('eventRate', v)} placeholder="e.g. 2500" />
            <Num label="Average event size (bytes)" value={design.eventBytes} onChange={v => set('eventBytes', v)} placeholder="e.g. 2048" />
            <Num label="Retention requirement (days)" value={design.retentionDays} onChange={v => set('retentionDays', v)} placeholder="e.g. 7" hint="0 means no retention needed" />
            <Num label="Broker retention capacity (GB)" value={design.brokerRetentionGb} onChange={v => set('brokerRetentionGb', v)} placeholder="e.g. 500" hint="Used only when buffering is Kafka" />
          </div>
        </fieldset>

        <fieldset>
          <legend>Processing and delivery</legend>
          <div className="add-fields">
            <Select label="Processing engine" value={design.engine} onChange={v => set('engine', v)}
              options={[['python_consumer', 'Python consumer'], ['spark', 'Spark'], ['none', 'None (batch script)'], ['unspecified', 'Not specified']]} />
            <Select label="Buffering strategy" value={design.buffering} onChange={v => set('buffering', v)}
              options={[['kafka', 'Kafka (broker)'], ['file', 'File / object store'], ['in_memory', 'In-memory queue'], ['none', 'None'], ['unspecified', 'Not specified']]} />
            <Bool label="Checkpointing" value={design.checkpointing} onChange={v => set('checkpointing', v)} />
            <Bool label="Schema validation" value={design.schemaValidation} onChange={v => set('schemaValidation', v)} />
            <Bool label="Deduplication" value={design.deduplication} onChange={v => set('deduplication', v)} />
            <Select label="Identity strategy" value={design.identityStrategy} onChange={v => set('identityStrategy', v)}
              options={[['deterministic_key', 'Deterministic event id'], ['none', 'None'], ['unspecified', 'Not specified']]} />
            <Select label="Error handling" value={design.errorHandling} onChange={v => set('errorHandling', v)}
              options={[['quarantine', 'Quarantine with reason'], ['fail_fast', 'Fail fast'], ['drop', 'Drop'], ['unspecified', 'Not specified']]} />
            <Select label="Delivery guarantee" value={design.deliveryGuarantee} onChange={v => set('deliveryGuarantee', v)}
              options={[['at_most_once', 'At most once'], ['at_least_once', 'At least once'], ['exactly_once', 'Exactly once'], ['unspecified', 'Not specified']]} />
            <Bool label="Processing idempotent (evidence)" value={design.processingIdempotent} onChange={v => set('processingIdempotent', v)} />
            <Bool label="Sink transactional / idempotent (evidence)" value={design.sinkTransactional} onChange={v => set('sinkTransactional', v)} />
            <Select label="Storage and serving" value={design.storage} onChange={v => set('storage', v)}
              options={[['parquet', 'Parquet files'], ['sqlite', 'SQLite'], ['object_store', 'Object store'], ['none', 'None'], ['unspecified', 'Not specified']]} />
          </div>
        </fieldset>

        <div className="checker-actions">
          <button type="submit" className="button primary">Validate design</button>
          <span className="muted small" role="status">Rules {DOC.version} · {DOC.rules.length} checks · evaluated locally, no data leaves this page</span>
        </div>
      </form>

      <section className="landing-section checker-result" aria-labelledby="result-heading" aria-live="polite">
        <h2 id="result-heading">Result for “{design.name}”</h2>
        <div className="result-counts" aria-label="Finding counts">
          {STATUS_ORDER.map(status => (
            <span key={status} className={`count-chip ${STATUS_CLASS[status]}`}>
              <strong className="num">{report.counts[status]}</strong> {STATUS_LABEL[status]}
            </span>
          ))}
        </div>

        <div className="result-grid">
          <div className="result-col">
            <h3>What is suitable</h3>
            {report.suitable.length ? <ul className="bullets">{report.suitable.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted small">Nothing in the rule set passed outright; see what needs attention.</p>}
            <h3>What needs attention</h3>
            {report.needsAttention.length ? <ul className="bullets">{report.needsAttention.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted small">No errors or warnings were raised by the checks that applied.</p>}
          </div>
          <div className="result-col">
            <h3>What could fail</h3>
            {report.couldFail.length ? <ul className="bullets">{report.couldFail.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted small">No error-severity condition was met.</p>}
            <h3>Suggested improvements</h3>
            {report.improvements.length ? <ul className="bullets">{report.improvements.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted small">No corrections suggested by the rules that fired.</p>}
          </div>
        </div>

        <div className="result-grid">
          <div className="result-col">
            <h3>Resource estimates</h3>
            <p className="muted small">Only computed where the inputs allow; the arithmetic is shown.</p>
            <div className="estimates">
              {report.estimates.map((e, i) => (
                <div className="estimate" key={i}>
                  <div className="kv"><span className="muted">{e.label}</span><span className="num">{e.value}</span></div>
                  <p className="small muted arithmetic">{e.arithmetic}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="result-col">
            <h3>Assumptions and limitations</h3>
            <ul className="bullets small">{report.limitations.map((t, i) => <li key={i}>{t}</li>)}</ul>
          </div>
        </div>

        <h3 id="findings-heading">Every check</h3>
        <p className="muted small">Expand any check to see why it did or did not trigger and the values it used.</p>
        <ol className="finding-list" aria-labelledby="findings-heading">
          {ordered.map(f => (
            <li key={f.id}>
              <details className="finding" data-status={f.status}>
                <summary>
                  <StatusTag status={f.status} />
                  <span className="finding-id mono">{f.id}</span>
                  <span className="finding-title">{f.title}</span>
                </summary>
                <div className="finding-body">
                  <p><strong>{f.finding}</strong></p>
                  <p>{f.explanation}</p>
                  <div className="table-scroll" role="region" aria-label="Values the rule used" tabIndex={0}>
                    <table className="data-table values-used">
                      <caption>Values the rule used</caption>
                      <thead><tr><th scope="col">Input</th><th scope="col">Value</th></tr></thead>
                      <tbody>{f.used.map(u => <tr key={u.key}><th scope="row">{u.label}</th><td className="num">{u.display}</td></tr>)}</tbody>
                    </table>
                  </div>
                  {f.status !== 'passed' && f.status !== 'not_applicable' && (
                    <p><strong>Recommended correction:</strong> {f.correction}</p>
                  )}
                  <p className="small muted"><strong>Assumptions:</strong> {f.assumptions.join(' ')}</p>
                  <p className="small muted"><strong>Reference:</strong> {f.reference}</p>
                </div>
              </details>
            </li>
          ))}
        </ol>
        <p className="muted small">{triggered.length} of {report.findings.length} checks raised something at version {report.version}. A clean result is not production readiness.</p>
      </section>

      <section className="landing-section">
        <h3>Shared assumptions behind every result</h3>
        <ul className="bullets small">{report.backendAssumptions.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p className="muted small">Volume example shown for illustration: 1 GB = 1,000,000,000 bytes; formatted as {formatBytes(1_000_000_000)}.</p>
      </section>
    </main>
  );
}
