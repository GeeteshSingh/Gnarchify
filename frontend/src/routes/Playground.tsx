import { useEffect, useMemo, useReducer, useState } from 'react';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import { ArchitectureChecker } from './ArchitectureChecker';
import { playgroundViewFromHash, playgroundHash } from '../routes';
import type { PlaygroundView, Screen } from '../routes';
import { buildScenario, SCENARIOS, SCENARIO_IDS } from '../playground/scenarios';
import type { PlaygroundRecord, StageView } from '../playground/scenarios';
import { createPlayback, playbackReducer, SPEEDS, tickInterval } from '../playground/playback';

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

function usePlaygroundView(): PlaygroundView {
  const [view, setView] = useState<PlaygroundView>(() => playgroundViewFromHash(location.hash));
  useEffect(() => {
    const sync = () => setView(playgroundViewFromHash(location.hash));
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, []);
  return view;
}

const RECORD_LIMIT = 6;

function RecordTable({ records }: { records: PlaygroundRecord[] }) {
  if (records.length === 0) return <p className="muted">No new records arrived in this step.</p>;
  const shown = records.slice(0, RECORD_LIMIT);
  return (
    <>
      <div className="table-scroll" role="region" aria-label="Records arriving in this step" tabIndex={0}>
        <table className="data-table">
          <caption className="visually-hidden">Records arriving in this step, labelled by origin</caption>
          <thead>
            <tr><th scope="col">Origin</th><th scope="col">Record</th><th scope="col">Outcome</th><th scope="col">Provenance</th></tr>
          </thead>
          <tbody>
            {shown.map(record => (
              <tr key={record.key}>
                <td><span className={`tag ${record.label === 'RECORDED' ? 'recorded' : 'example'}`}>{record.label}</span></td>
                <td>{record.summary}</td>
                <td>{record.outcome === 'accepted' ? 'Accepted' : record.outcome === 'duplicate' ? `Duplicate · ${record.reason}` : `Quarantined · ${record.reason}`}</td>
                <td className="small muted">{record.provenance ?? 'Fabricated by the scenario engine'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {records.length > shown.length && <p className="muted small">Showing {shown.length} of {records.length} records in this step.</p>}
    </>
  );
}

function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard permission can be denied; the path stays selectable as text. */
    }
  };
  return <div className="evidence-path">
    <code className="hash">{path}</code>
    <button className="link small" type="button" onClick={copy} aria-label={`Copy evidence path ${path}`}>{copied ? 'Copied' : 'Copy path'}</button>
  </div>;
}

function StageCard({ stage, index, count }: { stage: StageView; index: number; count: number }) {
  return (
    <li className={`stage stage-${stage.state}`} data-stage={stage.id} data-stage-state={stage.state} data-count={count}>
      <div className="stage-head">
        <span className="stage-index" aria-hidden="true">{index + 1}</span>
        <span className={`tag ${stage.tone}`} data-state-word={stage.stateWord}>{stage.stateWord}</span>
      </div>
      <span className="stage-name">{stage.name}</span>
      <span className="stage-tech">{stage.tech}</span>
      <p className="stage-purpose">{stage.purpose}</p>
      <dl className="stage-facts">
        <div><dt>{stage.metricLabel} (simulated)</dt><dd className="num">{stage.metricValue}</dd></div>
        <div><dt>Evidence available</dt><dd>{stage.evidenceSummary}
          <details className="stage-evidence">
            <summary>Show exact evidence path</summary>
            <CopyPath path={stage.evidencePath} />
          </details>
        </dd></div>
        <div><dt>Dependency impact</dt><dd>{stage.dependency}</dd></div>
      </dl>
    </li>
  );
}

export function Playground({ go }: { go: (screen: Screen) => void }) {
  const view = usePlaygroundView();
  const [state, dispatch] = useReducer(playbackReducer, undefined, () => createPlayback('normal'));
  const steps = useMemo(() => buildScenario(state.scenario), [state.scenario]);
  const step = steps[Math.min(state.index, steps.length - 1)];
  const scenario = SCENARIOS[state.scenario];
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(() => dispatch({ type: 'TICK' }), tickInterval(state.speed));
    return () => clearTimeout(timer);
  }, [state.playing, state.index, state.speed]);

  const selectScenario = (value: string) => {
    if ((SCENARIO_IDS as string[]).includes(value)) dispatch({ type: 'SELECT_SCENARIO', scenario: value as typeof state.scenario });
  };

  return (
    <PublicShell screen="playground" go={go}>
      <nav className="playground-tabs" aria-label="Playground sections">
        <a href={`#${playgroundHash('walkthrough')}`} aria-current={view === 'walkthrough' ? 'page' : undefined}>Scenario playback</a>
        <a href={`#${playgroundHash('architecture')}`} aria-current={view === 'architecture' ? 'page' : undefined}>Architecture checker</a>
      </nav>
      {view === 'architecture' ? <ArchitectureChecker /> : (
        <main className="landing playground" id="main" tabIndex={-1} data-route="playground">
          <section className="hero">
            <p className="eyebrow">PLAYGROUND · SCENARIO PLAYBACK</p>
            <h1>Follow one event through five stages.</h1>
            <p className="hero-lead muted">Pick a scenario and step through what each stage does, where it breaks, and what stays working. Everything runs locally in this page with no backend, account or credential.</p>
            <p className="hero-mode muted">
              <ModeIndicator mode="simulation" basis="deterministic scenario" /> The playground is never live; every state and count is generated in your browser.
            </p>
          </section>

          <section className="landing-section" aria-labelledby="simulated-heading">
            <h2 id="simulated-heading">What is simulated here</h2>
            <p>Simulated: the step timeline, arrival volume, queue depths, per-stage counts and stage states. Recorded: the Wikimedia, USGS and CSV records, copied from the captures named in <code>evidence/captures/</code>. Fabricated: malformed and duplicate rows in the quarantine scenario, which are labelled SYNTHETIC and never shown as real. No request leaves this page.</p>
            <p>Classification detail, moved here from the landing page: LiveLens tells a stream from micro-batches and plain batches using arrival timing alone. That decision only changes downstream policy such as window sizing and freshness wording; it never opens, closes or reconfigures a source connection, so a classification change cannot cause data loss, reconnects or duplicates.</p>
            <p className="example-note"><span className="tag example">SIMULATION</span> Nothing on this page is a live measurement or a production claim.</p>
          </section>

          <section className="landing-section" aria-labelledby="scenario-heading">
            <h2 id="scenario-heading">Scenario</h2>
            <div className="scenario-picker">
              <label htmlFor="scenario-select">Choose a scenario</label>
              <select id="scenario-select" className="action" value={state.scenario} onChange={event => selectScenario(event.target.value)}>
                {SCENARIO_IDS.map(id => <option key={id} value={id}>{SCENARIOS[id].name}</option>)}
              </select>
              <span className="tag example" aria-hidden="true">SIMULATION</span>
            </div>
            <p>{scenario.summary}</p>
            <p className="muted">{scenario.whatToWatch}</p>
            <p className="small muted">Source: {scenario.sourceName} · {scenario.transport}. {scenario.evidence}</p>
          </section>

          <section className="landing-section" aria-labelledby="controls-heading">
            <h2 id="controls-heading">Playback</h2>
            <div className="playback-controls" role="group" aria-label="Playback controls">
              <div className="playback-buttons">
                <button className="button small-button" data-control="play" onClick={() => dispatch({ type: 'PLAY' })}>Play</button>
                <button className="button small-button" data-control="pause" onClick={() => dispatch({ type: 'PAUSE' })} disabled={!state.playing} title={state.playing ? undefined : 'Playback is not running, so there is nothing to pause'} aria-label={state.playing ? undefined : 'Pause (playback is not running)'}>Pause</button>
                <button className="button small-button" data-control="resume" onClick={() => dispatch({ type: 'RESUME' })} disabled={state.playing || state.completed} title={state.playing ? 'Playback is already running' : state.completed ? 'The scenario has finished; use Reset to play it again' : undefined} aria-label={state.playing ? 'Resume (playback is already running)' : state.completed ? 'Resume (scenario complete, use Reset)' : undefined}>Resume</button>
                <button className="button small-button" data-control="reset" onClick={() => dispatch({ type: 'RESET' })}>Reset</button>
                <button className="button small-button" data-control="step" onClick={() => dispatch({ type: 'STEP' })}>Step forward</button>
              </div>
              <div className="seg" role="group" aria-label="Playback speed">
                {SPEEDS.map(speed => (
                  <button key={speed} data-speed={speed} aria-pressed={state.speed === speed} className={state.speed === speed ? 'active' : ''} onClick={() => dispatch({ type: 'SET_SPEED', speed })}>{speed}×</button>
                ))}
              </div>
            </div>
            <p className="playback-status" aria-live="polite" data-playback-status>
              Step {state.index + 1} of {state.total} · {state.playing ? `playing at ${state.speed}×` : state.completed ? 'scenario complete' : 'paused'}
            </p>
            <p className="muted small">Every control is a native button or select: Tab to it and press Enter or Space. {reduced ? 'Reduced motion is on, so the flow does not animate; counts still update.' : 'The flow animates only while playback is advancing.'}</p>
          </section>

          <section className="landing-section wide" aria-labelledby="journey-heading" data-scenario={state.scenario} data-step-index={state.index} data-step-title={step.title}>
            <div className="section-head">
              <h2 id="journey-heading">Data journey</h2>
              <span className="tag example">SIMULATION</span>
            </div>
            <p className="step-title"><strong>Step {step.index + 1}: {step.title}</strong> · {step.arriving} record{step.arriving === 1 ? '' : 's'} arriving</p>
            <p className="reconciliation small" data-testid="reconciliation" data-received={step.reconciliation.received} data-accepted={step.reconciliation.accepted} data-quarantined={step.reconciliation.quarantined} data-processed={step.reconciliation.processed}>
              {!step.reconciliation.processed
                ? 'Validation has not run at this step, so there is no accepted/quarantined split to show.'
                : <>Counters reconcile: <strong><span className="num">{step.reconciliation.received.toLocaleString('en-US')}</span> received = <span className="num">{step.reconciliation.accepted.toLocaleString('en-US')}</span> accepted + <span className="num">{step.reconciliation.quarantined.toLocaleString('en-US')}</span> quarantined</strong>. <span className="muted">Cumulative totals for this simulated run.</span></>}
            </p>
            <ol className={`stages playground-stages${state.playing && !reduced ? ' advancing' : ''}`} aria-label="Five processing stages with current simulated state">
              {step.stages.map((stage, index) => <StageCard key={stage.id} stage={stage} index={index} count={step.counts[stage.id]} />)}
            </ol>
          </section>

          <section className="landing-section wide" aria-labelledby="detail-heading">
            <div className="section-head">
              <h2 id="detail-heading">{step.title}</h2>
              <span className="tag example">SIMULATION</span>
            </div>
            <dl className="playground-notes">
              <div><dt>What happened</dt><dd>{step.notes.whatHappened}</dd></div>
              <div><dt>Why in this example</dt><dd>{step.notes.why}</dd></div>
              <div><dt>Stage affected</dt><dd>{step.notes.affected}</dd></div>
              <div><dt>Other stages still functioning</dt><dd>{step.notes.othersWorking}</dd></div>
              <div><dt>New records</dt><dd>{step.notes.newRecords}</dd></div>
              <div><dt>Existing records</dt><dd>{step.notes.existingRecords}</dd></div>
              <div><dt>Appropriate recovery</dt><dd>{step.notes.recovery}</dd></div>
              <div><dt>Evidence that supports it</dt><dd>{step.notes.evidence}</dd></div>
            </dl>
            <h3 className="records-heading">Records arriving in this step</h3>
            <RecordTable records={step.records} />
          </section>
        </main>
      )}
    </PublicShell>
  );
}
