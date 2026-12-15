import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import { ArchitectureChecker } from './ArchitectureChecker';
import { playgroundViewFromHash, playgroundHash } from '../routes';
import type { PlaygroundView, Screen } from '../routes';
import { buildScenario, SCENARIOS, SCENARIO_IDS } from '../playground/scenarios';
import type { PlaygroundRecord, ScenarioId, StageId, StageView } from '../playground/scenarios';
import { SOURCES, SOURCE_IDS } from '../playground/fixtures';
import { createPlayback, playbackReducer, SPEEDS, tickInterval } from '../playground/playback';
import { STAGE_ICONS } from '../stageIcons';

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

function StageNode({ stage, index, count, selected, onSelect, tick, runScope }: { stage: StageView; index: number; count: number; selected: boolean; onSelect: () => void; tick: boolean; runScope: string }) {
  return (
    <li className={`pg-stage pg-stage--${stage.tone}${selected ? ' is-selected' : ''}${tick ? ' is-tick' : ''}`} data-stage={stage.id} data-stage-state={stage.state} data-count={count} data-selected={selected} data-tick={tick}>
      <button type="button" className="pg-stage-btn" aria-pressed={selected} aria-controls="pg-stage-detail" onClick={onSelect}>
        <span className="pg-stage-top">
          <span className="pg-stage-index" aria-hidden="true">{index + 1}</span>
          <span className="pg-stage-icon" aria-hidden="true"><svg viewBox="0 0 24 24">{STAGE_ICONS[stage.id]}</svg></span>
          <span className={`tag ${stage.tone}`} data-state-word={stage.stateWord}>{stage.stateWord}</span>
        </span>
        <span className="pg-stage-name">{stage.name}</span>
        <span className="pg-stage-tech">{stage.tech}</span>
        <span className="pg-stage-count"><strong className={`num${tick ? ' tally' : ''}`} key={tick ? `tick-${index}-${count}` : 'steady'}>{count.toLocaleString('en-US')}</strong> {stage.metricLabel.toLowerCase()} <span className="pg-stage-scope" data-counter-scope>{runScope}</span></span>
      </button>
    </li>
  );
}

/** A scenario named in the hash (`#playground?scenario=source-failure`) is the deep link
 * a failure call to action uses, so a reader lands on the scenario that demonstrates it. */
function scenarioFromHash(hash: string): ScenarioId | null {
  const query = hash.replace(/^#/, '').split('?')[1];
  const value = query ? new URLSearchParams(query).get('scenario') : null;
  return value && (SCENARIO_IDS as string[]).includes(value) ? value as ScenarioId : null;
}

function hashForScenario(scenario: ScenarioId): string {
  return `playground?scenario=${scenario}`;
}

export function Playground({ go }: { go: (screen: Screen) => void }) {
  const view = usePlaygroundView();
  const [state, dispatch] = useReducer(playbackReducer, undefined, () => createPlayback(scenarioFromHash(location.hash) ?? 'normal'));
  useEffect(() => {
    const sync = () => {
      const scenario = scenarioFromHash(location.hash);
      if (scenario) { genuineAdvance.current = false; dispatch({ type: 'SELECT_SCENARIO', scenario }); }
    };
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, []);
  const steps = useMemo(() => buildScenario(state.scenario), [state.scenario]);
  const step = steps[Math.min(state.index, steps.length - 1)];
  const scenario = SCENARIOS[state.scenario];
  const reduced = useReducedMotion();
  const [selectedStage, setSelectedStage] = useState<StageId>('collect');
  const selected = step.stages.find(stage => stage.id === selectedStage) ?? step.stages[0];
  const selectedRecording = step.records.length;
  const sourceScenarios = SCENARIO_IDS.filter(id => SCENARIOS[id].source === scenario.source);
  const prevStep = state.index > 0 ? steps[state.index - 1] : null;
  // An event only animates when playback genuinely advances it a step. Scrubbing, a reset,
  // a scenario change or a pause are instant: the state moved, but nothing is in motion.
  const genuineAdvance = useRef(false);
  const act = (action: Parameters<typeof playbackReducer>[1]) => {
    genuineAdvance.current = action.type === 'TICK' || action.type === 'STEP' || action.type === 'PLAY';
    dispatch(action);
  };
  const tickedStageIds = new Set(genuineAdvance.current && prevStep ? step.stages.filter(s => step.counts[s.id] !== prevStep.counts[s.id]).map(s => s.id) : []);
  const recordedInStep = step.records.filter(record => record.label === 'RECORDED').length;
  const syntheticInStep = step.records.length - recordedInStep;
  const runScope = `run total, steps 1–${step.index + 1}`;
  const failedStage = step.stages.find(stage => stage.state === 'failed') ?? null;

  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(() => act({ type: 'TICK' }), tickInterval(state.speed));
    return () => clearTimeout(timer);
  }, [state.playing, state.index, state.speed]);

  const selectScenario = (value: string) => {
    if (!(SCENARIO_IDS as string[]).includes(value)) return;
    act({ type: 'SELECT_SCENARIO', scenario: value as ScenarioId });
    if (scenarioFromHash(location.hash) !== value) location.hash = hashForScenario(value as ScenarioId);
  };

  const selectSource = (value: string) => {
    const match = SCENARIO_IDS.find(id => SCENARIOS[id].source === value);
    if (!match) return;
    act({ type: 'SELECT_SCENARIO', scenario: match });
    if (scenarioFromHash(location.hash) !== match) location.hash = hashForScenario(match);
  };

  const statusWord = state.playing ? `playing at ${state.speed}×` : state.completed ? 'scenario complete' : 'paused';
  const toggleLabel = state.playing ? 'Pause' : state.completed ? 'Restart' : state.index > 0 ? 'Resume' : 'Play';
  const toggleState = state.playing ? 'pause' : state.completed ? 'restart' : state.index > 0 ? 'resume' : 'play';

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
              <div className="pg-transport">
                <button className="button small-button primary-pill" data-control="toggle" data-toggle-state={toggleState} onClick={() => act({ type: state.playing ? 'PAUSE' : 'PLAY' })}>
                  <span className="transport-icon" aria-hidden="true">
                    {state.playing ? <svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2.5" width="3.4" height="11" rx="1" /><rect x="9.6" y="2.5" width="3.4" height="11" rx="1" /></svg>
                      : state.completed ? <svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 4.2c0-.6.66-.97 1.18-.65l4.2 2.8a.78.78 0 0 1 0 1.3l-4.2 2.8A.78.78 0 0 1 3 9.8V4.2Z" /><path d="M9.4 4.2c0-.6.66-.97 1.18-.65l2.8 2.1a.78.78 0 0 1 0 1.3l-2.8 2.1a.78.78 0 0 1-1.18-.65V4.2Z" /></svg>
                      : <svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 3.3c0-.66.72-1.06 1.28-.72l6.3 3.9a.85.85 0 0 1 0 1.44l-6.3 3.9A.85.85 0 0 1 4 11.1V3.3Z" /></svg>}
                  </span>
                  {toggleLabel}
                </button>
                <div className="pg-scrub">
                  <input
                    type="range"
                    className="pg-scrub-range"
                    data-control="scrub"
                    aria-label="Step timeline"
                    aria-valuetext={`Step ${state.index + 1} of ${state.total}: ${step.title}`}
                    min={0}
                    max={state.total - 1}
                    step={1}
                    value={state.index}
                    onChange={event => act({ type: 'SEEK', index: Number(event.target.value) })}
                  />
                  <span className="pg-scrub-label num" aria-hidden="true">{state.index + 1}/{state.total}</span>
                </div>
              </div>
              <div className="pg-secondary" role="group" aria-label="Secondary playback controls">
                <button className="button small-button" data-control="reset" onClick={() => act({ type: 'RESET' })}>Reset</button>
                <button className="button small-button" data-control="step" onClick={() => act({ type: 'STEP' })}>Step</button>
                <div className="seg" role="group" aria-label="Playback speed">
                  {SPEEDS.map(speed => (
                    <button key={speed} data-speed={speed} aria-pressed={state.speed === speed} className={state.speed === speed ? 'active' : ''} onClick={() => dispatch({ type: 'SET_SPEED', speed })}>{speed}×</button>
                  ))}
                </div>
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
            <p className="pg-counter-scope muted small" data-testid="counter-scope-note">
              Every counter below is a cumulative total for the <strong>{scenario.name}</strong> run, counting every record from step 1 through step {step.index + 1}; none is per-step or per-window.
            </p>
            <ol className="pg-flow" aria-label="Five processing stages with current simulated state">
              {step.stages.map((stage, index) => (
                <StageNode key={stage.id} stage={stage} index={index} count={step.counts[stage.id]} selected={stage.id === selectedStage} onSelect={() => setSelectedStage(stage.id)} tick={tickedStageIds.has(stage.id)} runScope={runScope} />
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
                <div><dt>{selected.metricLabel}</dt><dd><span className="num">{step.counts[selected.id].toLocaleString('en-US')}</span> · run total through step {step.index + 1} · simulated</dd></div>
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
              <p className="reconciliation small" data-testid="reconciliation" data-received={step.reconciliation.received} data-accepted={step.reconciliation.accepted} data-quarantined={step.reconciliation.quarantined} data-pending={step.reconciliation.pending} data-validated={step.reconciliation.validated} data-processed={step.reconciliation.processed}>
                {!step.reconciliation.processed
                  ? <>Validation has not run at Clean yet, so nothing is accepted or quarantined. <strong><span className="num">{step.reconciliation.received.toLocaleString('en-US')}</span> records reached Clean = <span className="num">0</span> accepted + <span className="num">0</span> quarantined + <span className="num">{step.reconciliation.pending.toLocaleString('en-US')}</span> pending</strong>{step.reconciliation.pending > 0 ? ' — the pending records are stored and waiting at Clean.' : '.'}</>
                  : <>Counters reconcile: <strong><span className="num">{step.reconciliation.received.toLocaleString('en-US')}</span> records reached Clean = <span className="num">{step.reconciliation.accepted.toLocaleString('en-US')}</span> accepted + <span className="num">{step.reconciliation.quarantined.toLocaleString('en-US')}</span> quarantined + <span className="num">{step.reconciliation.pending.toLocaleString('en-US')}</span> pending</strong>.{step.reconciliation.pending > 0 ? ` The ${step.reconciliation.pending.toLocaleString('en-US')} pending records are stored but not yet validated, waiting at Clean; they are not quarantined until validation rejects them.` : ''}</>}
              </p>
              <p className="reconciliation small" data-testid="step-origin" data-arriving={step.arriving} data-recorded={recordedInStep} data-synthetic={syntheticInStep}>
                This step&rsquo;s {step.arriving} record{step.arriving === 1 ? '' : 's'} = <span className="num">{recordedInStep}</span> recorded + <span className="num">{syntheticInStep}</span> synthetic.
              </p>
              <p className="small muted">{selectedRecording} record{selectedRecording === 1 ? '' : 's'} in this step. {step.notes.recovery}</p>
              {failedStage && <p className="pg-failure-cta">
                {state.scenario === 'source-failure'
                  ? <button type="button" className="button small-button" data-control="failure-cta" onClick={() => act({ type: 'RESET' })}>Restart the source-failure scenario from step 1</button>
                  : <a className="button small-button" data-control="failure-cta" href={`#${hashForScenario('source-failure')}`} onClick={event => { event.preventDefault(); location.hash = hashForScenario('source-failure'); }}>Open the source-failure scenario</a>}
              </p>}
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
              <p className="small muted">Every control is a native button, select or range: Tab to it and press Enter, Space or the arrow keys. {reduced ? 'Reduced motion is on, so a step never pulses; counts still update.' : 'A record tick pulses on the stage that changed only when a step transition happens, never while paused.'} The five stage tiles are buttons, so the stage detail is keyboard operable.</p>
            </div>
          </details>
        </main>
      )}
    </PublicShell>
  );
}
