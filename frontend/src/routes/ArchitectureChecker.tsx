import { useMemo, useState } from 'react';
import RULE_DOC from '../playground/architecture-rules.v1.json';
import { evaluate, formatBytes, parseNumberInput } from '../playground/checker.ts';
import type { Design, NumberField, Report, RuleDoc, Status } from '../playground/checker.ts';
import { STARTERS, DEFAULT_DESIGN } from '../playground/starters.ts';
import { PageHeading } from '../ui';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
import type { Screen } from '../routes';

const DOC = RULE_DOC as unknown as RuleDoc;

const ADVANCED_KEY = 'livelens.checker.advanced';
function readAdvancedOpen(): boolean {
  try { return localStorage.getItem(ADVANCED_KEY) === 'open'; } catch { return false; }
}

type Pane = 'config' | 'diagram' | 'findings';
const PANES: { id: Pane; label: string }[] = [
  { id: 'config', label: 'Configure' },
  { id: 'diagram', label: 'Architecture' },
  { id: 'findings', label: 'Findings' },
];

const STATUS_LABEL: Record<Status, string> = {
  error: 'Error', warning: 'Warning', recommendation: 'Recommendation', info: 'Info',
  passed: 'Passed', insufficient_information: 'Not evaluated', not_applicable: 'Not applicable',
};
const STATUS_ORDER: Status[] = ['error', 'warning', 'recommendation', 'info', 'insufficient_information', 'passed', 'not_applicable'];
const STATUS_CLASS: Record<Status, string> = {
  error: 'failed', warning: 'degraded', recommendation: 'rec', info: 'rec',
  passed: 'passed', insufficient_information: 'unknown', not_applicable: 'na',
};
const GROUP_LABEL: Record<Status, string> = {
  error: 'Errors', warning: 'Warnings', recommendation: 'Recommendations', info: 'Info',
  insufficient_information: 'Not evaluated', passed: 'Passed', not_applicable: 'Not applicable',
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

function Num(props: { label: string; field: NumberField; value: number | null; onChange: (v: number | null) => void; placeholder?: string; hint?: string }) {
  const [error, setError] = useState<string | null>(null);
  const errorId = `num-error-${props.field}`;
  return (
    <label className="field-label">
      {props.label}
      <input className="field num" type="text" inputMode="decimal" defaultValue={props.value ?? ''}
        placeholder={props.placeholder} aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={e => {
          const parsed = parseNumberInput(e.target.value, props.field);
          setError(parsed.error);
          props.onChange(parsed.value);
        }} />
      {error && <span className="field-error" id={errorId} role="alert">{error}</span>}
      {props.hint && !error && <span className="muted small">{props.hint}</span>}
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

/* ---- diagram: derived from the chosen design, no library ---- */
const SOURCE_TEXT: Record<Design['sourceType'], string> = {
  push_stream: 'Push stream', polling_api: 'Polling API', static_file: 'Static file', database_cdc: 'Database CDC', unspecified: 'Not specified',
};
const WORKLOAD_TEXT: Record<Design['workload'], string> = {
  streaming: 'Streaming', micro_batch: 'Micro-batch', bounded_batch: 'Bounded batch', unspecified: 'Not specified',
};
const ENGINE_TEXT: Record<Design['engine'], string> = {
  python_consumer: 'Python consumer', spark: 'Spark', none: 'Batch script', unspecified: 'Not specified',
};
const BUFFER_TEXT: Record<Design['buffering'], string> = {
  kafka: 'Kafka broker', file: 'File / object store', in_memory: 'In-memory queue', none: 'None', unspecified: 'Not specified',
};
const STORAGE_TEXT: Record<Design['storage'], string> = {
  parquet: 'Parquet files', sqlite: 'SQLite', object_store: 'Object store', none: 'None', unspecified: 'Not specified',
};
const DELIVERY_TEXT: Record<Design['deliveryGuarantee'], string> = {
  at_most_once: 'At most once', at_least_once: 'At least once', exactly_once: 'Exactly once', unspecified: 'Not specified',
};
const ERROR_TEXT: Record<Design['errorHandling'], string> = {
  quarantine: 'Quarantine', fail_fast: 'Fail fast', drop: 'Drop', unspecified: 'Not specified',
};

/** A published reference becomes a link only when it names a file that exists in this
 * repository under docs/ or evidence/; anything else stays a plain citation so the checker
 * never invents a destination. */
export function referenceHref(reference: string): string | null {
  const path = reference.split(/[\s,;()]+/).find(part => /^(docs|evidence)\/[\w./-]+\.(md|json|log)$/.test(part) || /^(docs|evidence)\/[\w./-]+$/.test(part));
  return path ? `https://github.com/GeeteshSingh/Gnarchify/blob/main/${path.replace(/^[./]+/, '')}` : null;
}

type ArchNode = { key: string; title: string; value: string; tone: 'set' | 'unset' | 'warn' };

export function architectureNodes(design: Design): ArchNode[] {
  const nodes: ArchNode[] = [
    { key: 'source', title: 'Source', value: SOURCE_TEXT[design.sourceType], tone: design.sourceType === 'unspecified' ? 'unset' : 'set' },
  ];
  if (design.buffering !== 'none') {
    nodes.push({ key: 'buffer', title: 'Buffer', value: BUFFER_TEXT[design.buffering], tone: design.buffering === 'unspecified' ? 'unset' : 'set' });
  }
  nodes.push(
    { key: 'process', title: 'Process', value: ENGINE_TEXT[design.engine], tone: design.engine === 'unspecified' ? 'unset' : design.engine === 'none' ? 'warn' : 'set' },
    { key: 'store', title: 'Store', value: STORAGE_TEXT[design.storage], tone: design.storage === 'unspecified' ? 'unset' : design.storage === 'none' ? 'warn' : 'set' },
    { key: 'serve', title: 'Serve', value: 'Read-only API', tone: 'set' },
  );
  return nodes;
}

export function architectureEdges(design: Design): { from: string; to: string; label: string }[] {
  const order = architectureNodes(design).map(n => n.key);
  const labels: Record<string, string> = {
    buffer: design.buffering === 'kafka' ? 'stream' : 'hand-off',
    process: WORKLOAD_TEXT[design.workload],
    store: DELIVERY_TEXT[design.deliveryGuarantee],
    serve: 'read-only',
  };
  return order.slice(1).map((to, i) => ({ from: order[i], to, label: labels[to] ?? '' }));
}

function Diagram({ design }: { design: Design }) {
  const nodes = architectureNodes(design);
  const edges = architectureEdges(design);
  return (
    <div className="arch-wrap">
      <ol className="arch-flow" aria-label="Architecture derived from the current configuration" data-arch-nodes={nodes.map(n => n.key).join(',')} data-arch-edges={edges.map(e => `${e.from}>${e.to}`).join(',')}>
        {nodes.map(node => (
          <li key={node.key} className={`arch-node arch-node--${node.tone}`} data-component={node.key} data-value={node.value}>
            <span className="arch-node-title">{node.title}</span>
            <span className="arch-node-value">{node.value}</span>
            {node.key === 'process' && <span className="arch-node-sub">{ERROR_TEXT[design.errorHandling]} on error</span>}
            {node.key === 'store' && design.retentionDays !== null && <span className="arch-node-sub">retain {design.retentionDays} d</span>}
          </li>
        ))}
      </ol>
      <ul className="arch-edges" aria-label="Connections between components">
        {edges.map(edge => <li key={`${edge.from}-${edge.to}`} data-edge={`${edge.from}>${edge.to}`}><span className="arch-edge-from">{edge.from}</span> → <span className="arch-edge-to">{edge.to}</span> <span className="muted small">· {edge.label}</span></li>)}
      </ul>
    </div>
  );
}

export function ArchitectureChecker({ go, flume = false }: { go?: (screen: Screen) => void; flume?: boolean } = {}) {
  const [design, setDesign] = useState<Design>(DEFAULT_DESIGN);
  const [report, setReport] = useState<Report>(() => evaluate(DEFAULT_DESIGN, DOC));
  const [reportRev, setReportRev] = useState(0);
  const [activeStarter, setActiveStarter] = useState(STARTERS[0].id);
  const [loadCount, setLoadCount] = useState(0);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(() => readAdvancedOpen());
  const [pane, setPane] = useState<Pane>('config');
  const set = <K extends keyof Design>(key: K, value: Design[K]) => setDesign(d => ({ ...d, [key]: value }));

  const toggleAdvanced = () => setAdvancedOpen(current => {
    const next = !current;
    try { localStorage.setItem(ADVANCED_KEY, next ? 'open' : 'closed'); } catch { /* storage unavailable */ }
    return next;
  });

  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const idx = PANES.findIndex(p => p.id === pane);
    let next = idx;
    if (event.key === 'ArrowRight') next = (idx + 1) % PANES.length;
    else if (event.key === 'ArrowLeft') next = (idx + PANES.length - 1) % PANES.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = PANES.length - 1;
    else return;
    event.preventDefault();
    const id = PANES[next].id;
    setPane(id);
    requestAnimationFrame(() => document.getElementById(`cw-tab-${id}`)?.focus());
  };

  const loadStarter = (id: string) => {
    const starter = STARTERS.find(s => s.id === id);
    if (!starter) return;
    setDesign(starter.design);
    setActiveStarter(id);
    setLoadCount(count => count + 1);
    setReport(evaluate(starter.design, DOC));
    setReportRev(rev => rev + 1);
  };

  const run = (event?: React.FormEvent) => {
    event?.preventDefault();
    setReport(evaluate(design, DOC));
    setReportRev(rev => rev + 1);
  };

  const triggered = report.findings.filter(f => ['error', 'warning', 'recommendation', 'info'].includes(f.status));
  const groups = useMemo(() => STATUS_ORDER.map(status => ({
    status,
    items: report.findings.filter(f => f.status === status),
  })).filter(group => group.items.length > 0), [report]);

  const content = (
    <>
      <header className="cw-head">
        <PageHeading eyebrow="PLAYGROUND · ARCHITECTURE CHECKER" title="Architecture checker" lead="Describe a pipeline; the diagram redraws from your choices and a versioned rule set reports what could fail." />
      </header>

      <div className="cw-tabs" role="tablist" aria-label="Checker panes">
        {PANES.map(p => (
          <button key={p.id} type="button" role="tab" id={`cw-tab-${p.id}`} aria-selected={pane === p.id}
            aria-controls={`cw-panel-${p.id}`} tabIndex={pane === p.id ? 0 : -1}
            className={`cw-tab${pane === p.id ? ' active' : ''}`} onClick={() => setPane(p.id)} onKeyDown={onTabKey}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-grid">
        <aside className={`cw-col cw-config${pane === 'config' ? ' is-active' : ''}`} id="cw-panel-config" role="tabpanel" aria-labelledby="cw-tab-config" tabIndex={0}>
          <h2 id="design-heading">Configuration</h2>
          <div className="cw-starters" role="group" aria-label="Starting points">
            {STARTERS.map(s => (
              <button key={s.id} type="button" className={`starter${activeStarter === s.id ? ' active' : ''}`}
                aria-pressed={activeStarter === s.id} onClick={() => loadStarter(s.id)}>
                <span className="starter-label">{s.label}</span>
              </button>
            ))}
          </div>
          <form className="checker-form compact" onSubmit={run} aria-label="Design inputs">
            <fieldset>
              <legend>Basic</legend>
              <div className="cw-fields">
                <Select label="Source type" value={design.sourceType} onChange={v => set('sourceType', v)}
                  options={[['push_stream', 'Push stream (SSE / websocket)'], ['polling_api', 'Polling API'], ['static_file', 'Static file / upload'], ['database_cdc', 'Database change feed'], ['unspecified', 'Not specified']]} />
                <Select label="Workload" value={design.workload} onChange={v => set('workload', v)}
                  options={[['streaming', 'Streaming (continuous)'], ['micro_batch', 'Micro-batch (short interval)'], ['bounded_batch', 'Bounded batch (one run)'], ['unspecified', 'Not specified']]} />
                <Select label="Latency requirement" value={design.latency} onChange={v => set('latency', v)}
                  options={[['realtime', 'Real time (< 1 s)'], ['near_realtime', 'Near real time (seconds–minutes)'], ['batch', 'Batch (minutes+)'], ['unspecified', 'Not specified']]} />
                <Num key={`${loadCount}-eventRate`} label="Estimated event rate (events/s)" field="eventRate" value={design.eventRate} onChange={v => set('eventRate', v)} placeholder="e.g. 2500" />
                <Select label="Processing engine" value={design.engine} onChange={v => set('engine', v)}
                  options={[['python_consumer', 'Python consumer'], ['spark', 'Spark'], ['none', 'None (batch script)'], ['unspecified', 'Not specified']]} />
                <Select label="Buffering strategy" value={design.buffering} onChange={v => set('buffering', v)}
                  options={[['kafka', 'Kafka (broker)'], ['file', 'File / object store'], ['in_memory', 'In-memory queue'], ['none', 'None'], ['unspecified', 'Not specified']]} />
              </div>
            </fieldset>

            <div className="cw-advanced">
              <button type="button" className="cw-advanced-toggle" aria-expanded={advancedOpen} aria-controls="cw-advanced-fields" onClick={toggleAdvanced}>
                Advanced settings <span className="chev" aria-hidden="true">{advancedOpen ? '▾' : '▸'}</span>
              </button>
              <div id="cw-advanced-fields" className="cw-advanced-group" hidden={!advancedOpen}>
                <fieldset>
                  <legend>Volume and retention</legend>
                  <div className="cw-fields">
                    <Num key={`${loadCount}-eventBytes`} label="Average event size (bytes)" field="eventBytes" value={design.eventBytes} onChange={v => set('eventBytes', v)} placeholder="e.g. 2048" />
                    <Num key={`${loadCount}-retentionDays`} label="Retention requirement (days)" field="retentionDays" value={design.retentionDays} onChange={v => set('retentionDays', v)} placeholder="e.g. 7" />
                    <Num key={`${loadCount}-brokerRetentionGb`} label="Broker retention capacity (GB)" field="brokerRetentionGb" value={design.brokerRetentionGb} onChange={v => set('brokerRetentionGb', v)} placeholder="e.g. 500" hint="Only when buffering is Kafka" />
                    {design.workload === 'bounded_batch' && (
                      <>
                        <Num key={`${loadCount}-batchDurationSeconds`} label="Batch duration (seconds)" field="batchDurationSeconds" value={design.batchDurationSeconds} onChange={v => set('batchDurationSeconds', v)} placeholder="e.g. 60" hint="Needed before volume or retention can be projected" />
                        <Num key={`${loadCount}-batchTotalEvents`} label="Total events in the batch" field="batchTotalEvents" value={design.batchTotalEvents} onChange={v => set('batchTotalEvents', v)} placeholder="e.g. 300000" hint="Or give the duration above" />
                        <Num key={`${loadCount}-executionsPerDay`} label="Batch executions per day" field="executionsPerDay" value={design.executionsPerDay} onChange={v => set('executionsPerDay', v)} placeholder="e.g. 4" hint="Needed to project daily or retained volume" />
                        <Num key={`${loadCount}-dutyCyclePercent`} label="Duty cycle (percent of the day the batch runs)" field="dutyCyclePercent" value={design.dutyCyclePercent} onChange={v => set('dutyCyclePercent', v)} placeholder="e.g. 10" hint="Alternative to executions per day — needs a batch duration" />
                      </>
                    )}
                  </div>
                </fieldset>

                <fieldset>
                  <legend>Processing and delivery</legend>
                  <div className="cw-fields">
                    <Select label="Time semantics" value={design.timeSemantics} onChange={v => set('timeSemantics', v)}
                      options={[['event_time', 'Event time (from payload)'], ['processing_time', 'Processing time (clock at ingest)'], ['unspecified', 'Not specified']]} />
                    <Select label="Late-event policy" value={design.lateEventPolicy} onChange={v => set('lateEventPolicy', v)}
                      options={[['none', 'None'], ['drop', 'Drop after allowed lateness'], ['reprocess', 'Reprocess into corrected window'], ['side_output', 'Route to a side output'], ['unspecified', 'Not specified']]} />
                    <Select label="Identity strategy" value={design.identityStrategy} onChange={v => set('identityStrategy', v)}
                      options={[['deterministic_key', 'Deterministic event id'], ['none', 'None'], ['unspecified', 'Not specified']]} />
                    <Select label="Error handling" value={design.errorHandling} onChange={v => set('errorHandling', v)}
                      options={[['quarantine', 'Quarantine with reason'], ['fail_fast', 'Fail fast'], ['drop', 'Drop'], ['unspecified', 'Not specified']]} />
                    <Select label="Delivery guarantee" value={design.deliveryGuarantee} onChange={v => set('deliveryGuarantee', v)}
                      options={[['at_most_once', 'At most once'], ['at_least_once', 'At least once'], ['exactly_once', 'Exactly once'], ['unspecified', 'Not specified']]} />
                    <Select label="Storage and serving" value={design.storage} onChange={v => set('storage', v)}
                      options={[['parquet', 'Parquet files'], ['sqlite', 'SQLite'], ['object_store', 'Object store'], ['none', 'None'], ['unspecified', 'Not specified']]} />
                    <Bool label="Checkpointing" value={design.checkpointing} onChange={v => set('checkpointing', v)} />
                    <Bool label="Schema validation" value={design.schemaValidation} onChange={v => set('schemaValidation', v)} />
                    <Bool label="Deduplication" value={design.deduplication} onChange={v => set('deduplication', v)} />
                    <Bool label="Processing idempotent (evidence)" value={design.processingIdempotent} onChange={v => set('processingIdempotent', v)} />
                    <Bool label="Sink transactional / idempotent (evidence)" value={design.sinkTransactional} onChange={v => set('sinkTransactional', v)} />
                  </div>
                </fieldset>
              </div>
            </div>

            <div className="cw-actions">
              <button type="submit" className="button primary">Validate design</button>
              <span className="muted small" role="status">Rules {DOC.version} · {DOC.rules.length} checks · evaluated locally</span>
            </div>
          </form>
        </aside>

        <section className={`cw-col cw-diagram${pane === 'diagram' ? ' is-active' : ''}`} id="cw-panel-diagram" role="tabpanel" aria-labelledby="cw-tab-diagram" tabIndex={0}>
          <div className="cw-col-head">
            <h2 id="diagram-heading">Architecture</h2>
            <span className="tag example">SIMULATION</span>
          </div>
          <p className="muted small">Redrawn from the components and connections you choose. A node marked “None” is a deliberate gap the rules may flag.</p>
          <Diagram design={design} />

          <h3>Resource estimates</h3>
          <p className="muted small">Only computed where the inputs allow; the arithmetic is shown.</p>
          <div className="estimates">
            {report.estimates.map((e, i) => (
              <div className="estimate" key={i}>
                <div className="kv"><span className="muted">{e.label}</span><span className="num">{e.value}</span></div>
                <p className="small muted arithmetic">{e.arithmetic}</p>
                {e.assumptions.map((assumption, j) => <p className="small muted estimate-assumption" key={j}>{assumption}</p>)}
              </div>
            ))}
          </div>
        </section>

        <section className={`cw-col cw-findings${pane === 'findings' ? ' is-active' : ''}`} id="cw-panel-findings" role="tabpanel" aria-labelledby="cw-tab-findings" aria-live="polite" tabIndex={0}>
          <div className="cw-col-head">
            <h2 id="result-heading">Findings for “{design.name}”</h2>
          </div>
          <div className="result-counts" key={reportRev} aria-label="Finding counts">
            {STATUS_ORDER.map(status => (
              <span key={status} className={`count-chip ${STATUS_CLASS[status]}`}>
                <strong className="num">{report.counts[status]}</strong> {STATUS_LABEL[status]}
              </span>
            ))}
          </div>
          <p className="muted small">{triggered.length} of {report.findings.length} checks raised something at ruleset {report.version}. A clean result means these structural rules held on the input you gave, not production readiness.</p>
          <div className="finding-groups">
            {groups.map(group => group.status === 'not_applicable' ? (
              <details key={group.status} className="finding-group finding-group--na" data-severity={group.status}>
                <summary><h3>{GROUP_LABEL[group.status]} <span className="muted small">({group.items.length})</span></h3><span className="muted small">Rules that do not apply to this design — open to read why.</span></summary>
                <ol className="finding-list">
                  {group.items.map(f => (
                    <li key={f.id}>
                      <details className="finding" data-status={f.status} data-rule={f.id}>
                        <summary>
                          <StatusTag status={f.status} />
                          <span className="finding-id mono">{f.id}</span>
                          <span className="finding-title">{f.status === 'passed' ? f.outcome : f.finding}</span>
                        </summary>
                        <div className="finding-body">
                          {f.status !== 'passed' && <p className="finding-rule"><strong>{f.title}</strong></p>}
                          <p className="finding-outcome"><strong>Outcome:</strong> {f.outcome}</p>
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
                          <p className="small muted"><strong>Reference:</strong> {referenceHref(f.reference)
                            ? <a href={referenceHref(f.reference) as string} target="_blank" rel="noopener noreferrer">{f.reference}</a>
                            : <span data-reference-kind="citation">{f.reference}</span>}</p>
                        </div>
                      </details>
                    </li>
                  ))}
                </ol>
              </details>
            ) : (
              <section key={group.status} className="finding-group" data-severity={group.status} aria-labelledby={`group-${group.status}`}>
                <h3 id={`group-${group.status}`}>{GROUP_LABEL[group.status]} <span className="muted small">({group.items.length})</span></h3>
                <ol className="finding-list">
                  {group.items.map(f => (
                    <li key={f.id}>
                      <details className="finding" data-status={f.status} data-rule={f.id}>
                        <summary>
                          <StatusTag status={f.status} />
                          <span className="finding-id mono">{f.id}</span>
                          <span className="finding-title">{f.status === 'passed' ? f.outcome : f.finding}</span>
                        </summary>
                        <div className="finding-body">
                          {f.status !== 'passed' && <p className="finding-rule"><strong>{f.title}</strong></p>}
                          <p className="finding-outcome"><strong>Outcome:</strong> {f.outcome}</p>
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
                          <p className="small muted"><strong>Reference:</strong> {referenceHref(f.reference)
                            ? <a href={referenceHref(f.reference) as string} target="_blank" rel="noopener noreferrer">{f.reference}</a>
                            : <span data-reference-kind="citation">{f.reference}</span>}</p>
                        </div>
                      </details>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </section>
      </div>

      <section className="cw-notes" aria-labelledby="cw-notes-heading">
        <h2 id="cw-notes-heading">What the checker can and cannot tell you</h2>
        <p className="checker-disclaimer" role="note">
          <strong>Conceptual check, not a guarantee.</strong> This compares your inputs against published engineering guidance. It is not a deployment plan, not production readiness, and not a guarantee that an architecture will meet its goals. No score is shown because none would be meaningful.
        </p>
        <div className="result-grid">
          <div className="result-col">
            <h3>Rules that passed on this input</h3>
            <p className="muted small">Passing means these structural rules held on the input you gave — not production readiness.</p>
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
        <h3>Assumptions and limitations</h3>
        <ul className="bullets small">{report.limitations.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <h3>Shared assumptions behind every result</h3>
        <ul className="bullets small">{report.backendAssumptions.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p className="muted small">Volume example shown for illustration: 1 GB = 1,000,000,000 bytes; formatted as {formatBytes(1_000_000_000)}.</p>
      </section>
    </>
  );

  if (flume && go) {
    return (
      <main className="fl-page fl-arch" id="main" data-route="architecture" data-flume="" tabIndex={-1}>
        <FlumeHeader go={go} current="architecture" chip={<span className="fl-chip"><span className="fl-dot fl-dot--off" aria-hidden="true" />Evaluated locally · ruleset {DOC.version}</span>} />
        <div className="fl-arch__body">{content}</div>
        <FlumeFooter />
      </main>
    );
  }
  return <main className="checker-workspace" id="main" data-route="architecture" tabIndex={-1}>{content}</main>;
}
