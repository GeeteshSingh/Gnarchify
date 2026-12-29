import { Suspense, lazy, useEffect, useMemo, useReducer, useRef } from 'react';
import type { Screen } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
const MechanismStage = lazy(() => import('../flume/MechanismStage').then(m => ({ default: m.MechanismStage })));
import { Pebble } from '../lens/Pebble';
import { useFlumeLayout } from '../lens/hooks';
import { STAGE_IDS } from '../playground/scenarios.ts';
import {
  LAB_SCENARIOS,
  LAB_SCENARIO_CHIP,
  LAB_SPEEDS,
  explainRecord,
  initialLabState,
  labFocusStage,
  labLumenAnswers,
  labMetric,
  labPebble,
  labReconciliation,
  labReducer,
  labStageRows,
  labStep,
  labUniforms,
} from '../lens/lab-model.ts';
import type { LabSpeed } from '../lens/lab-model.ts';
import '../style-lab.css';

const STEP_MS = 1800;

function Stage(props: React.ComponentProps<typeof MechanismStage>) {
  return (
    <Suspense fallback={<div className="fl-stage" data-backend="pending" data-ready="false"><div className="fl-stage__loading"><span className="fl-skeleton" /></div></div>}>
      <MechanismStage {...props} />
    </Suspense>
  );
}

/** Pipeline laboratory — the interactive pipeline in the Flume identity.
 *
 * Every value comes from the deterministic playground engine: the five scenarios, the step
 * playback and scrubbing, the stage inspection, record-level explanations, the reconciliation
 * identity, and Lumen's four answers built from the engine's own step notes. Nothing here is
 * live data and the page says so on every reading. */
export function Lab({ go }: { go: (screen: Screen) => void }) {
  const [state, dispatch] = useReducer(labReducer, undefined, initialLabState);
  const layout = useFlumeLayout();
  const step = useMemo(() => labStep(state.scenario, state.step), [state.scenario, state.step]);
  const uniforms = useMemo(() => labUniforms(step), [step]);
  const stageIndex = labFocusStage(step, state.stage);
  const stageView = step.stages[stageIndex];
  const metric = useMemo(() => labMetric(step, stageIndex), [step, stageIndex]);
  const recon = useMemo(() => labReconciliation(step), [step]);
  const rows = useMemo(() => labStageRows(step), [step]);
  const lumen = useMemo(() => labLumenAnswers(state, step, stageIndex), [state, step, stageIndex]);
  const pebble = labPebble(state, step, stageIndex);
  const selectedRecord = state.record ? step.records.find(record => record.key === state.record) : undefined;
  const explanation = selectedRecord ? explainRecord(step, selectedRecord) : null;
  const labels = useMemo(() => step.stages.map(stage => ({ name: stage.name, state: stage.state })), [step]);
  const maxCount = rows.reduce((max, row) => Math.max(max, row.value), 1);

  const inspectRef = useRef<HTMLElement>(null);
  const reconRef = useRef<HTMLElement>(null);
  const recordsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!state.playing) return;
    const timer = setInterval(() => dispatch({ type: 'NEXT' }), Math.round(STEP_MS / state.speed));
    return () => clearInterval(timer);
  }, [state.playing, state.speed]);

  const atStart = state.step === 0;
  const atEnd = state.step >= step.total - 1;

  const onStageKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); dispatch({ type: 'NEXT' }); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); dispatch({ type: 'PREV' }); }
  };

  const touch = useRef<{ x: number; y: number } | null>(null);
  const onStagePointerDown = (event: React.PointerEvent) => { touch.current = { x: event.clientX, y: event.clientY }; };
  const onStagePointerUp = (event: React.PointerEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) dispatch({ type: dx < 0 ? 'NEXT' : 'PREV' });
  };

  const runNav = (id: string) => {
    if (id === 'record') {
      const rejected = step.records.find(record => record.outcome !== 'accepted');
      if (rejected) dispatch({ type: 'SELECT_RECORD', key: rejected.key });
      recordsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      recordsRef.current?.focus({ preventScroll: true });
    } else if (id === 'reconciliation') {
      reconRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      reconRef.current?.focus({ preventScroll: true });
    } else if (id === 'metric') {
      inspectRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inspectRef.current?.focus({ preventScroll: true });
    } else if (id === 'recovery') {
      dispatch({ type: 'GO_STEP', step: step.total - 1 });
    }
  };

  return (
    <main
      className="fl-page fl-lab"
      id="main"
      tabIndex={-1}
      data-route="lab"
      data-flume=""
      data-layout={layout}
      data-scenario={state.scenario}
      data-step={step.index + 1}
      data-selected-stage={stageIndex}
      data-playing={state.playing ? 'true' : 'false'}
      data-speed={state.speed}
      data-pebble-state={pebble}
    >
      <FlumeHeader
        go={go}
        current="lab"
        chip={<span className="fl-chip fl-chip--sim" data-testid="simulated-chip"><span className="fl-dot fl-dot--amber" aria-hidden="true" />Simulated scenario</span>}
      />

      <header className="fl-lab__head">
        <p className="fl-eyebrow"><span>Pipeline laboratory</span><span aria-hidden="true">·</span><span>data in motion</span></p>
        <h1 id="lab-title">Step the line.</h1>
        <p className="fl-lead">
          Walk a simulated run step by step or scrub straight to a step. Select a mechanism to inspect what it did,
          select a record to see what the engine knows about it, and check the counts against the reconciliation identity.
        </p>
        <div className="fl-lab__scenarios" role="group" aria-label="Simulated scenario">
          {LAB_SCENARIOS.map(id => (
            <button
              key={id}
              type="button"
              className="fl-scenario"
              data-scenario={id}
              aria-pressed={state.scenario === id}
              onClick={() => dispatch({ type: 'SELECT_SCENARIO', scenario: id })}
            >
              {LAB_SCENARIO_CHIP[id]}
            </button>
          ))}
        </div>
      </header>

      <section className="fl-lab__stagewrap" aria-label="Five-stage pipeline">
        <div
          className="fl-lab__stage"
          tabIndex={0}
          role="group"
          aria-label={`Pipeline at step ${step.index + 1} of ${step.total}. Left and right arrows step through the run.`}
          onKeyDown={onStageKey}
          onPointerDown={onStagePointerDown}
          onPointerUp={onStagePointerUp}
        >
          <Stage
            states={uniforms}
            selected={stageIndex}
            onSelect={index => dispatch({ type: 'SELECT_STAGE', stage: index })}
            layout={layout}
            labels={labels}
            focus={layout === 'mobile' ? stageIndex : null}
          />
        </div>

        <div className="fl-lab__playback">
          <div className="fl-lab__transport" role="group" aria-label="Step playback">
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'PREV' })} disabled={atStart} aria-label="Previous step">Back</button>
            <button type="button" className="fl-btn fl-btn--primary fl-btn--sm" onClick={() => dispatch({ type: 'TOGGLE_PLAY' })} aria-pressed={state.playing} data-testid="play">
              {state.playing ? 'Pause' : 'Play'}
            </button>
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'NEXT' })} disabled={atEnd} aria-label="Next step">Step</button>
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'RESET' })} disabled={atStart && !state.playing} aria-label="Reset to the first step">Reset</button>
          </div>

          <div className="fl-lab__speed" role="group" aria-label="Playback speed">
            <span className="fl-lab__speedlabel">Speed</span>
            {LAB_SPEEDS.map(speed => (
              <button
                key={speed}
                type="button"
                className="fl-lab__speedbtn"
                data-speed={speed}
                aria-pressed={state.speed === speed}
                aria-label={`Playback speed ${speed} times`}
                onClick={() => dispatch({ type: 'SET_SPEED', speed: speed as LabSpeed })}
              >
                {speed}×
              </button>
            ))}
          </div>

          <label className="fl-lab__scrub">
            <span className="fl-lab__speedlabel">Timeline</span>
            <input
              type="range"
              min={1}
              max={step.total}
              step={1}
              value={step.index + 1}
              aria-label={`Scrub through the run, step ${step.index + 1} of ${step.total}`}
              aria-valuetext={`Step ${step.index + 1} of ${step.total}: ${step.title}`}
              data-testid="scrub"
              onChange={event => dispatch({ type: 'GO_STEP', step: Number(event.target.value) - 1 })}
            />
          </label>

          <ol className="fl-lab__steps" aria-label="Steps in this scenario">
            {Array.from({ length: step.total }, (_, i) => (
              <li key={i}>
                <button
                  type="button"
                  className={`fl-lab__dot${i === step.index ? ' is-on' : ''}`}
                  aria-label={`Step ${i + 1} of ${step.total}`}
                  aria-current={i === step.index ? 'step' : undefined}
                  data-step-index={i}
                  onClick={() => dispatch({ type: 'GO_STEP', step: i })}
                />
              </li>
            ))}
          </ol>
          <p className="fl-lab__steptitle" data-testid="step-title">
            <span className="fl-lab__stepnum">Step {step.index + 1} of {step.total}</span>
            <b>{step.title}</b>
          </p>
        </div>
      </section>

      <div className="fl-lab__stagesel" role="group" aria-label="Select a stage to inspect">
        {STAGE_IDS.map((id, i) => (
          <button
            key={id}
            type="button"
            className="fl-lab__stageselbtn"
            data-stage-index={i}
            data-tone={step.stages[i].state}
            aria-pressed={stageIndex === i}
            onClick={() => dispatch({ type: 'SELECT_STAGE', stage: i })}
          >
            <span className="fl-lab__stageseldot" data-tone={step.stages[i].state} aria-hidden="true" />
            0{i + 1} {step.stages[i].name}
          </button>
        ))}
      </div>

      <div className="fl-lab__grid">
        <section className="fl-lab__panel" aria-labelledby="inspect-heading" data-testid="inspect" ref={inspectRef} tabIndex={-1}>
          <h2 id="inspect-heading" className="fl-section-title">Stage inspection</h2>
          <div className="fl-lab__stagehead">
            <b data-testid="inspect-stage-name">{stageView.name}</b>
            <span className="fl-lab__state" data-tone={stageView.state} data-testid="inspect-stage-state">{stageView.stateWord}</span>
          </div>
          <p className="fl-lab__purpose">{stageView.purpose}</p>
          <dl className="fl-lab__meta">
            <div><dt>Metric</dt><dd data-testid="metric-label">{metric.label}</dd></div>
            <div><dt>Value</dt><dd data-testid="metric-value">{metric.display}</dd></div>
            <div><dt>Unit</dt><dd data-testid="metric-unit">{metric.unit}</dd></div>
            <div><dt>Window</dt><dd data-testid="metric-window">{metric.window}</dd></div>
            <div><dt>Source</dt><dd data-testid="metric-source">{metric.source}</dd></div>
            <div><dt>Scope</dt><dd data-testid="metric-scope">{metric.scope}</dd></div>
          </dl>
          <p className="fl-lab__dep">{stageView.dependency}</p>
          <p className="fl-caption fl-lab__evidence">
            Evidence on file: {stageView.evidenceSummary} <code>{stageView.evidencePath}</code>
          </p>
          <div className="fl-lab__notes">
            <p><b>What happened.</b> {step.notes.whatHappened}</p>
            <p><b>Why.</b> {step.notes.why}</p>
            <p><b>Affected.</b> {step.notes.affected} · {step.notes.othersWorking}</p>
          </div>
        </section>

        <section className="fl-lab__panel" aria-labelledby="recon-heading" data-testid="reconciliation" ref={reconRef} tabIndex={-1}>
          <h2 id="recon-heading" className="fl-section-title">Reconciliation</h2>
          <p className="fl-lab__identity" data-testid="recon-identity">{recon.identity}</p>
          <p className="fl-caption" data-testid="recon-holds" data-holds={recon.holds ? 'true' : 'false'}>
            {recon.holds ? 'The identity holds: every received record is accepted, quarantined or still pending.' : 'Mismatch: the received count does not equal accepted + quarantined + pending.'}
          </p>
          {recon.pendingNote && <p className="fl-lab__pending" data-testid="recon-pending">{recon.pendingNote}</p>}
          <p className="fl-caption">{recon.window} · {recon.unit} · validated {recon.validated.toLocaleString('en-US')}</p>
          <table className="fl-lab__table">
            <caption className="fl-sr-only">Stage counts at step {step.index + 1} of {step.total}</caption>
            <thead>
              <tr><th scope="col">Stage</th><th scope="col">Reading</th><th scope="col">State</th></tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.stageId} data-selected={i === stageIndex ? 'true' : 'false'}>
                  <th scope="row">{row.name}</th>
                  <td>
                    <b>{row.label}</b> · {row.display}
                    <span className="fl-lab__bar" aria-hidden="true"><span style={{ width: `${Math.round((row.value / maxCount) * 100)}%` }} /></span>
                  </td>
                  <td><span className="fl-lab__state" data-tone={row.state}>{row.state}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="fl-lab__panel fl-lab__panel--records" aria-labelledby="records-heading" data-testid="records" ref={recordsRef} tabIndex={-1}>
          <h2 id="records-heading" className="fl-section-title">Records at this step</h2>
          <p className="fl-caption" data-testid="record-counts">
            {step.arriving.toLocaleString('en-US')} arrived · {step.records.length.toLocaleString('en-US')} listed ·
            {' '}{step.records.filter(r => r.outcome === 'accepted').length} accepted ·
            {' '}{step.records.filter(r => r.outcome === 'quarantined').length} quarantined ·
            {' '}{step.records.filter(r => r.outcome === 'duplicate').length} duplicate
          </p>
          {step.records.length === 0 ? (
            <p className="fl-lab__empty" data-testid="records-empty">No records arrived at this step — the source returned nothing, so no stage received work.</p>
          ) : (
            <ul className="fl-lab__records">
              {step.records.map(record => (
                <li key={record.key}>
                  <button
                    type="button"
                    className="fl-lab__record"
                    aria-pressed={state.record === record.key}
                    data-outcome={record.outcome}
                    data-record-key={record.key}
                    onClick={() => dispatch({ type: 'SELECT_RECORD', key: record.key })}
                  >
                    <span className="fl-lab__recordlabel" data-label={record.label}>{record.label}</span>
                    <span className="fl-lab__recordsummary">{record.summary}</span>
                    <span className="fl-lab__recordoutcome" data-outcome={record.outcome}>{record.outcome}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {explanation && (
            <div className="fl-lab__explain" data-testid="record-explain" data-outcome={explanation.outcome}>
              <h3 className="fl-lab__explainhead">Why this record {explanation.outcome === 'accepted' ? 'was accepted' : explanation.outcome === 'quarantined' ? 'was quarantined' : 'was rejected'}</h3>
              <p className="fl-lab__explaintext" data-testid="record-sentence">{explanation.sentence}</p>
              <ol className="fl-lab__path">
                {explanation.path.map(stepItem => (
                  <li key={stepItem.stageId} data-verdict={stepItem.verdict} className="fl-lab__pathstep">
                    <b>{stepItem.name}</b>
                    <span className="fl-lab__verdict">{stepItem.verdict === 'passed' ? 'Passed' : stepItem.verdict === 'stopped' ? 'Stopped' : 'Not tracked'}</span>
                    <span>{stepItem.detail}</span>
                  </li>
                ))}
              </ol>
              <dl className="fl-lab__fields">
                {explanation.fields.map(field => (
                  <div key={field.name}><dt>{field.name}</dt><dd>{field.value}</dd></div>
                ))}
              </dl>
              <p className="fl-caption">{explanation.label === 'RECORDED' ? 'Fields come from a recorded fixture in this repository.' : 'This row is fabricated by the scenario harness and labelled SYNTHETIC.'}</p>
            </div>
          )}
        </section>
      </div>

      <section className="fl-lab__lumen" aria-label="Lumen reading" data-testid="lumen">
        <div className="fl-lab__lumenhead">
          <Pebble state={lumen.state} size={layout === 'mobile' ? 40 : 56} />
          <div>
            <p className="fl-lab__lumenvia">Lumen · <span>{stageView.name}</span></p>
            <p className="fl-bubble" role="status" aria-live="polite" data-pebble-state={lumen.state} data-testid="lab-lumen">
              <b>{lumen.title}</b> {lumen.happened}
            </p>
          </div>
        </div>
        <dl className="fl-lab__answers">
          <div data-answer="happened"><dt>What happened</dt><dd data-testid="lumen-happened">{lumen.happened}</dd></div>
          <div data-answer="why"><dt>Why it happened</dt><dd data-testid="lumen-why">{lumen.why}</dd></div>
          <div data-answer="affected"><dt>What is affected</dt><dd data-testid="lumen-affected">{lumen.affected}</dd></div>
          <div data-answer="next"><dt>What to do next</dt><dd data-testid="lumen-next">{lumen.next}</dd></div>
        </dl>
        <div className="fl-lab__nav" role="group" aria-label="Related">
          {lumen.nav.map(item => (
            <button key={item.id} type="button" className="fl-btn fl-btn--ghost fl-btn--sm" data-nav={item.id} onClick={() => runNav(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </section>

      <p className="fl-caption fl-lab__scope" data-testid="lab-scope">
        Scope: simulated {LAB_SCENARIO_CHIP[state.scenario].toLowerCase()} scenario from the deterministic playground engine, step {step.index + 1} of {step.total} ·
        source {step.source} · values are illustrative, not live runtime data · evidence path referenced above is on this repository's disk, not fetched.
      </p>

      <FlumeFooter />
    </main>
  );
}
