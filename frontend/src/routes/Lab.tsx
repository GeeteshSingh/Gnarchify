import { Suspense, lazy, useEffect, useMemo, useReducer } from 'react';
import type { Screen } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
const MechanismStage = lazy(() => import('../flume/MechanismStage').then(m => ({ default: m.MechanismStage })));
import { Pebble } from '../lens/Pebble';
import { useFlumeLayout } from '../lens/hooks';
import {
  LAB_SCENARIOS,
  LAB_SCENARIO_CHIP,
  explainRecord,
  initialLabState,
  labFocusStage,
  labLumen,
  labMetric,
  labPebble,
  labReconciliation,
  labReducer,
  labStageRows,
  labStep,
  labUniforms,
} from '../lens/lab-model.ts';
import type { LabState } from '../lens/lab-model.ts';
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
 * playback, the stage inspection, record-level explanations and the reconciliation identity.
 * Nothing here is live data and the page says so on every reading. */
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
  const lumen = useMemo(() => labLumen(state, step, stageIndex), [state, step, stageIndex]);
  const pebble = labPebble(state, step, stageIndex);
  const selectedRecord = state.record ? step.records.find(record => record.key === state.record) : undefined;
  const explanation = selectedRecord ? explainRecord(step, selectedRecord) : null;
  const labels = useMemo(() => step.stages.map(stage => ({ name: stage.name, state: stage.state })), [step]);

  useEffect(() => {
    if (!state.playing) return;
    const timer = setInterval(() => dispatch({ type: 'NEXT' }), STEP_MS);
    return () => clearInterval(timer);
  }, [state.playing]);

  const atStart = state.step === 0;
  const atEnd = state.step >= step.total - 1;

  const onStageKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); dispatch({ type: 'NEXT' }); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); dispatch({ type: 'PREV' }); }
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
          Walk a simulated run one step at a time. Select a stage to inspect what it did, select a record to see why it
          was accepted or rejected, and check the counts against the reconciliation identity.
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

      <div className="fl-lab__grid">
        <section className="fl-lab__panel" aria-labelledby="inspect-heading" data-testid="inspect">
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

        <section className="fl-lab__panel" aria-labelledby="recon-heading" data-testid="reconciliation">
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
                  <td><b>{row.label}</b> · {row.display}</td>
                  <td><span className="fl-lab__state" data-tone={row.state}>{row.state}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="fl-lab__panel fl-lab__panel--records" aria-labelledby="records-heading" data-testid="records">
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
                    <span className="fl-lab__verdict">{stepItem.verdict === 'passed' ? 'Passed' : stepItem.verdict === 'stopped' ? 'Stopped' : 'Aggregate'}</span>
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

      <section className="fl-lab__lumen" aria-label="Lumen reading">
        <Pebble state={lumen.state} size={layout === 'mobile' ? 40 : 56} />
        <p className="fl-bubble" role="status" aria-live="polite" data-pebble-state={lumen.state} data-testid="lab-lumen">
          <b>{lumen.title}</b> {lumen.text}
        </p>
      </section>

      <p className="fl-caption fl-lab__scope" data-testid="lab-scope">
        Scope: simulated {LAB_SCENARIO_CHIP[state.scenario].toLowerCase()} scenario from the deterministic playground engine, step {step.index + 1} of {step.total} ·
        source {step.source} · values are illustrative, not live runtime data · evidence path referenced above is on this repository's disk, not fetched.
      </p>

      <FlumeFooter />
    </main>
  );
}
