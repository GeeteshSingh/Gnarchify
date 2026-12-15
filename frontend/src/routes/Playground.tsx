import { useEffect, useMemo, useReducer, useState } from 'react';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import { ArchitectureChecker } from './ArchitectureChecker';
import { playgroundViewFromHash, playgroundHash } from '../routes';
import type { PlaygroundView, Screen } from '../routes';
import { buildScenario, SCENARIOS, SCENARIO_IDS } from '../playground/scenarios';
import type { PlaygroundRecord, ScenarioId, StageId, StageView } from '../playground/scenarios';
import { SOURCES, SOURCE_IDS } from '../playground/fixtures';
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

const RECORD_LIMIT = 8;

function RecordTable({ records }: { records: PlaygroundRecord[] }) {
  if (records.length === 0) return <p className="muted small">No new records arrived in this step.</p>;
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

function StageNode({ stage, index, count, selected, onSelect }: { stage: StageView; index: number; count: number; selected: boolean; onSelect: () => void }) {
  return (
    <li className={`pg-stage pg-stage--${stage.tone}${selected ? ' is-selected' : ''}`} data-stage={stage.id} data-stage-state={stage.state} data-count={count} data-selected={selected}>
      <button type="button" className="pg-stage-btn" aria-pressed={selected} aria-controls="pg-stage-detail" onClick={onSelect}>
        <span className="pg-stage-top">
          <span className="pg-stage-index" aria-hidden="true">{index + 1}</span>
          <span className={`tag ${stage.tone}`} data-state-word={stage.stateWord}>{stage.stateWord}</span>
        </span>
        <span className="pg-stage-name">{stage.name}</span>
        <span className="pg-stage-tech">{stage.tech}</span>
        <span className="pg-stage-count"><strong className="num">{count.toLocaleString('en-US')}</strong> {stage.metricLabel.toLowerCase()}</span>
      </button>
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
  const [selectedStage, setSelectedStage] = useState<StageId>('collect');
  const selected = step.stages.find(stage => stage.id === selectedStage) ?? step.stages[0];
  const selectedRecording = step.records.length;
  const sourceScenarios = SCENARIO_IDS.filter(id => SCENARIOS[id].source === scenario.source);

  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(() => dispatch({ type: 'TICK' }), tickInterval(state.speed));
    return () => clearTimeout(timer);
  }, [state.playing, state.index, state.speed]);

  const selectScenario = (value: string) => {
    if ((SCENARIO_IDS as string[]).includes(value)) dispatch({ type: 'SELECT_SCENARIO', scenario: value as ScenarioId });
  };

  const selectSource = (value: string) => {
    const match = SCENARIO_IDS.find(id => SCENARIOS[id].source === value);
    if (match) dispatch({ type: 'SELECT_SCENARIO', scenario: match });
  };

  const statusWord = state.playing ? `playing at ${state.speed}×` : state.completed ? 'scenario complete' : 'paused';

  return (
    <PublicShell screen="playground" go={go}>
      <nav className="playground-tabs" aria-label="Playground sections">
        <a href={`#${playgroundHash('walkthrough')}`} aria-current={view === 'walkthrough' ? 'page' : undefined}>Scenario playback</a>
        <a href={`#${playgroundHash('architecture')}`} aria-current={view === 'architecture' ? 'page' : undefined}>Architecture checker</a>
      </nav>
      {view === 'architecture' ? <ArchitectureChecker /> : (
        <main className="pg" id="main" data-route="playground" data-scenario={state.scenario} data-step-index={state.index} data-step-title={step.title} tabIndex={-1}>
          <header className="pg-head">
            <div className="pg-title">
              <p className="eyebrow">PLAYGROUND</p>
              <h1>Pipeline playground</h1>
            </div>
            <p className="pg-lead">Step a recorded event through five stages and watch how one failure propagates.</p>
            <ModeIndicator mode="simulation" basis="deterministic scenario" />
          </header>

          <div className="pg-toolbar">
            <div className="pg-controls" role="group" aria-label="Scenario and playback controls">
              <label className="pg-field">
                <span>Scenario</span>
                <select id="scenario-select" value={state.scenario} onChange={event => selectScenario(event.target.value)}>
                  {SCENARIO_IDS.map(id => <option key={id} value={id}>{SCENARIOS[id].name}</option>)}
                </select>
              </label>
              <label className="pg-field">
                <span>Source</span>
                <select id="source-select" value={scenario.source} onChange={event => selectSource(event.target.value)}>
                  {SOURCE_IDS.map(id => <option key={id} value={id}>{SOURCES[id].name}</option>)}
                </select>
              </label>
              <div className="playback-buttons" role="group" aria-label="Playback controls">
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
            <div className="pg-status-row">
              <p className="pg-status" aria-live="polite" data-playback-status>
                <strong className="num">Step {state.index + 1} of {state.total}</strong> · {step.title} · {statusWord}
              </p>
              <p className="pg-scenario-note muted small">{scenario.sourceName} · {scenario.transport} · {sourceScenarios.length} scenario{sourceScenarios.length === 1 ? '' : 's'} on this source</p>
            </div>
          </div>

          <section className="pg-visual" aria-labelledby="pg-flow-heading">
            <div className="pg-visual-head">
              <h2 id="pg-flow-heading">The five stages</h2>
              <span className="small muted">Click a stage to inspect it. Step {step.index + 1}: {step.arriving} record{step.arriving === 1 ? '' : 's'} arriving.</span>
              <span className="tag example" data-mode="simulation">SIMULATION</span>
            </div>
            <ol className={`pg-flow${state.playing && !reduced ? ' advancing' : ''}`} aria-label="Five processing stages with current simulated state">
              {step.stages.map((stage, index) => (
                <StageNode key={stage.id} stage={stage} index={index} count={step.counts[stage.id]} selected={stage.id === selectedStage} onSelect={() => setSelectedStage(stage.id)} />
              ))}
            </ol>
          </section>

          <div className="pg-detail">
            <section className="pg-stage-detail" id="pg-stage-detail" aria-labelledby="pg-stage-detail-title" aria-live="polite">
              <div className="pg-detail-head">
                <h2 id="pg-stage-detail-title">{selected.name} <span className="muted small">{selected.tech}</span></h2>
                <span className={`tag ${selected.tone}`}>{selected.stateWord}</span>
              </div>
              <p className="pg-purpose">{selected.purpose}</p>
              <dl className="pg-facts">
                <div><dt>{selected.metricLabel}</dt><dd className="num">{step.counts[selected.id].toLocaleString('en-US')} · simulated</dd></div>
                <div><dt>Dependency impact</dt><dd>{selected.dependency}</dd></div>
                <div><dt>This step</dt><dd>{step.notes.why}</dd></div>
              </dl>
              <details className="stage-evidence">
                <summary>Evidence for this stage</summary>
                <p className="small muted">{selected.evidenceSummary}</p>
                <CopyPath path={selected.evidencePath} />
              </details>
            </section>

            <aside className="pg-step" aria-labelledby="pg-step-title">
              <h2 id="pg-step-title" className="small-heading">What is happening</h2>
              <p className="pg-step-title"><strong>Step {step.index + 1}: {step.title}</strong></p>
              <p className="small muted">{step.notes.whatHappened}</p>
              <p className="reconciliation small" data-testid="reconciliation" data-received={step.reconciliation.received} data-accepted={step.reconciliation.accepted} data-quarantined={step.reconciliation.quarantined} data-processed={step.reconciliation.processed}>
                {!step.reconciliation.processed
                  ? 'Validation has not run at this step, so there is no accepted/quarantined split to show.'
                  : <>Counters reconcile: <strong><span className="num">{step.reconciliation.received.toLocaleString('en-US')}</span> received = <span className="num">{step.reconciliation.accepted.toLocaleString('en-US')}</span> accepted + <span className="num">{step.reconciliation.quarantined.toLocaleString('en-US')}</span> quarantined</strong></>}
              </p>
              <p className="small muted">{selectedRecording} record{selectedRecording === 1 ? '' : 's'} in this step. {step.notes.recovery}</p>
            </aside>
          </div>

          <details className="pg-about">
            <summary><span className="tag example">SIMULATION</span> What is simulated here, and where the records come from</summary>
            <div className="pg-about-body">
              <p>Simulated: the step timeline, arrival volume, queue depths, per-stage counts and stage states. Recorded: the Wikimedia, USGS and CSV records, copied from the captures named in <code>evidence/captures/</code>. Fabricated: malformed and duplicate rows in the quarantine scenario, which are labelled SYNTHETIC and never shown as real. No request leaves this page.</p>
              <p>Classification detail, moved here from the landing page: LiveLens tells a stream from micro-batches and plain batches using arrival timing alone. That decision only changes downstream policy such as window sizing and freshness wording; it never opens, closes or reconfigures a source connection, so a classification change cannot cause data loss, reconnects or duplicates.</p>
              <p className="small muted">Scenario source: {scenario.sourceName} · {scenario.transport}. {scenario.evidence}</p>
              <h3 className="records-heading">Records arriving in this step</h3>
              <RecordTable records={step.records} />
              <p className="small muted">Every control is a native button or select: Tab to it and press Enter or Space. {reduced ? 'Reduced motion is on, so the flow does not animate; counts still update.' : 'The flow animates only while playback is advancing.'} The five stage tiles are buttons, so the stage detail is keyboard operable.</p>
            </div>
          </details>
        </main>
      )}
    </PublicShell>
  );
}
