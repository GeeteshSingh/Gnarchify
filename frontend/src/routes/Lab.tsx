import { Suspense, lazy, useEffect, useMemo, useReducer, useRef } from 'react';
import type { Screen } from '../routes';
import { hashQuery } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
const MechanismStage = lazy(() => import('../flume/MechanismStage').then(m => ({ default: m.MechanismStage })));
import { Pebble } from '../lens/Pebble';
import { useFlumeLayout } from '../lens/hooks';
import { STAGE_IDS } from '../playground/scenarios.ts';
import {
  LAB_SCENARIOS,
  LAB_SCENARIO_CHIP,
  LAB_SPEEDS,
  initialLabState,
  labConsistency,
  labReducer,
  labSnapshot,
} from '../lens/lab-model.ts';
import type { LabScenario, LabSpeed } from '../lens/lab-model.ts';

const STEP_MS = 1800;

function Stage(props: React.ComponentProps<typeof MechanismStage>) {
  return (
    <Suspense fallback={<div className="fl-stage" data-backend="pending" data-ready="false"><div className="fl-stage__loading"><span className="fl-skeleton" /></div></div>}>
      <MechanismStage {...props} />
    </Suspense>
  );
}

function RecordRow({ record, selected, onSelect }: {
  record: ReturnType<typeof labSnapshot>['records'][number];
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="fl-lab__record"
        aria-pressed={selected}
        data-record-key={record.key}
        data-state={record.state}
        data-outcome={record.state}
        onClick={onSelect}
      >
        <span className="fl-lab__recordlabel" data-label={record.label}>{record.label}</span>
        <span className="fl-lab__recordsummary">{record.summary}</span>
        <span className="fl-lab__recordoutcome" data-state={record.state}>{record.stateWord}</span>
      </button>
    </li>
  );
}

/** Pipeline laboratory — the interactive pipeline in the Flume identity.
 *
 * Every value on this screen comes from one snapshot of the deterministic playground engine
 * (`labSnapshot`): the scenario, the step, the counters, the record states, the reconciliation
 * identity and Lumen's four structured answers. Nothing here is live data and the page says so
 * on every reading. */
export function Lab({ go }: { go: (screen: Screen) => void }) {
  const [state, dispatch] = useReducer(labReducer, undefined, () => {
    const base = initialLabState();
    const wanted = hashQuery(location.hash, 'scenario');
    return wanted && (LAB_SCENARIOS as string[]).includes(wanted)
      ? labReducer(base, { type: 'SELECT_SCENARIO', scenario: wanted as LabScenario })
      : base;
  });
  const layout = useFlumeLayout();
  const snapshot = useMemo(() => labSnapshot(state), [state]);
  const problems = useMemo(() => labConsistency(snapshot), [snapshot]);
  const { step, stageIndex, stage: stageView, metric, recon, stageRows: rows, recordCounts, lumen, pebble, records, validatedNow, rejected, selected } = snapshot;
  const maxCount = rows.reduce((max, row) => Math.max(max, row.value), 1);

  const inspectRef = useRef<HTMLElement>(null);
  const reconRef = useRef<HTMLElement>(null);
  const recordsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!state.playing) return;
    const timer = setInterval(() => dispatch({ type: 'NEXT' }), Math.round(STEP_MS / state.speed));
    return () => clearInterval(timer);
  }, [state.playing, state.speed]);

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
      const target = [...records, ...validatedNow, ...rejected].find(item => item.state === 'quarantined' || item.state === 'duplicate');
      if (target) dispatch({ type: 'SELECT_RECORD', key: target.key });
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

  const playLabel = snapshot.playing ? 'Pause' : snapshot.atEnd ? 'Replay' : 'Play';

  return (
    <main
      className="fl-page fl-lab"
      id="main"
      tabIndex={-1}
      data-route="lab"
      data-flume=""
      data-layout={layout}
      data-scenario={state.scenario}
      data-step={snapshot.stepNumber}
      data-total={snapshot.total}
      data-stage-index={stageIndex}
      data-selected-stage={stageIndex}
      data-playing={snapshot.playing ? 'true' : 'false'}
      data-speed={state.speed}
      data-pebble-state={pebble}
      data-consistent={problems.length === 0 ? 'true' : 'false'}
    >
      <FlumeHeader
        go={go}
        current="lab"
        chip={<span className="fl-chip fl-chip--sim" data-testid="simulated-chip"><span className="fl-dot fl-dot--amber" aria-hidden="true" />Simulated scenario</span>}
      />

      <header className="fl-lab__head">
        <div className="fl-lab__title">
          <h1 id="lab-title">Pipeline laboratory</h1>
          <p className="fl-lead">Step a simulated run or scrub straight to a step. Select a mechanism to inspect it, a record to see what the engine knows, and check the counts against the reconciliation identity.</p>
        </div>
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
          aria-label={`Pipeline at step ${snapshot.stepNumber} of ${snapshot.total}. Left and right arrows step through the run.`}
          onKeyDown={onStageKey}
          onPointerDown={onStagePointerDown}
          onPointerUp={onStagePointerUp}
        >
          <Stage
            states={snapshot.uniforms}
            selected={stageIndex}
            onSelect={index => dispatch({ type: 'SELECT_STAGE', stage: index })}
            layout={layout}
            labels={snapshot.labels}
            focus={layout === 'mobile' ? stageIndex : null}
          />
        </div>

        <div className="fl-lab__playback">
          <div className="fl-lab__transport" role="group" aria-label="Step playback">
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'PREV' })} disabled={snapshot.atStart} aria-label="Back a step">Back</button>
            <button type="button" className="fl-btn fl-btn--primary fl-btn--sm" onClick={() => dispatch({ type: 'TOGGLE_PLAY' })} aria-pressed={snapshot.playing} data-testid="play" data-label={playLabel}>
              {playLabel}
            </button>
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'NEXT' })} disabled={snapshot.atEnd} aria-label="Next step">Step</button>
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" onClick={() => dispatch({ type: 'RESET' })} disabled={snapshot.atStart && !snapshot.playing} aria-label="Reset to the first step">Reset</button>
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
              max={snapshot.total}
              step={1}
              value={snapshot.stepNumber}
              aria-label={`Scrub through the run, step ${snapshot.stepNumber} of ${snapshot.total}`}
              aria-valuetext={`Step ${snapshot.stepNumber} of ${snapshot.total}: ${snapshot.title}`}
              data-testid="scrub"
              onChange={event => dispatch({ type: 'GO_STEP', step: Number(event.target.value) - 1 })}
            />
          </label>

          <ol className="fl-lab__steps" aria-label="Steps in this scenario">
            {Array.from({ length: snapshot.total }, (_, i) => (
              <li key={i}>
                <button
                  type="button"
                  className={`fl-lab__dot${i === snapshot.stepIndex ? ' is-on' : ''}`}
                  aria-label={`Step ${i + 1} of ${snapshot.total}`}
                  aria-current={i === snapshot.stepIndex ? 'step' : undefined}
                  data-step-index={i}
                  onClick={() => dispatch({ type: 'GO_STEP', step: i })}
                />
              </li>
            ))}
          </ol>
          <p className="fl-lab__steptitle" data-testid="step-title">
            <span className="fl-lab__stepnum">Step {snapshot.stepNumber} of {snapshot.total}</span>
            <b>{snapshot.title}</b>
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

      <p className="fl-lab__summary" data-testid="stage-summary">
        <b>{stageView.name}</b> · {stageView.stateWord} · {metric.label} {metric.display} · {metric.window.replace(/records \(count\)/, '').trim()}
      </p>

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
          <p className="fl-caption fl-lab__evidence" data-testid="evidence-ref">
            Evidence on file: {stageView.evidenceSummary}{' '}
            <a href={`https://github.com/GeeteshSingh/Gnarchify/blob/main/${stageView.evidencePath}`} target="_blank" rel="noopener noreferrer" data-evidence-path={stageView.evidencePath}><code>{stageView.evidencePath}</code></a>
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
          <p className="fl-caption" data-testid="recon-scope">Accounting boundary: {recon.window} · {recon.unit} · validated {recon.validated.toLocaleString('en-US')} = accepted {recon.accepted.toLocaleString('en-US')} + quarantined {recon.quarantined.toLocaleString('en-US')} · received = stored count ({recon.received.toLocaleString('en-US')}). Occurrences are counted per record occurrence, not per event id · quarantined includes duplicates.</p>
          <table className="fl-lab__table">
            <caption className="fl-sr-only">Stage counts at step {snapshot.stepNumber} of {snapshot.total}</caption>
            <thead>
              <tr><th scope="col">Stage</th><th scope="col">Reading</th><th scope="col">State</th></tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.stageId} data-selected={i === stageIndex ? 'true' : 'false'} data-stage={row.stageId} data-value={row.value}>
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
            {snapshot.arriving.toLocaleString('en-US')} arrived in step {snapshot.stepNumber} · {records.length.toLocaleString('en-US')} listed ·
            {' '}{recordCounts.arrived} arrived at Collect · {recordCounts.pending} pending at Clean ·
            {' '}{recordCounts.accepted} accepted · {recordCounts.quarantined} quarantined · {recordCounts.duplicate} duplicate
          </p>
          {records.length === 0 ? (
            <p className="fl-lab__empty" data-testid="records-empty">No records arrived at this step — the source returned nothing, so no stage received work.</p>
          ) : (
            <ul className="fl-lab__records">
              {records.map(record => (
                <RecordRow key={record.key} record={record} selected={state.record === record.key} onSelect={() => dispatch({ type: 'SELECT_RECORD', key: record.key })} />
              ))}
            </ul>
          )}

          {rejected.length > 0 && (
            <>
              <h3 className="fl-lab__explainhead" data-testid="rejected-so-far-heading">Quarantined in this run so far ({rejected.length})</h3>
              <ul className="fl-lab__records">
                {rejected.map(record => (
                  <RecordRow key={record.key} record={record} selected={state.record === record.key} onSelect={() => dispatch({ type: 'SELECT_RECORD', key: record.key })} />
                ))}
              </ul>
            </>
          )}

          {validatedNow.length > 0 && (
            <>
              <h3 className="fl-lab__explainhead" data-testid="validated-now-heading">Validated at this step ({validatedNow.length})</h3>
              <ul className="fl-lab__records">
                {validatedNow.map(record => (
                  <RecordRow key={record.key} record={record} selected={state.record === record.key} onSelect={() => dispatch({ type: 'SELECT_RECORD', key: record.key })} />
                ))}
              </ul>
            </>
          )}

          {selected && (
            <div className="fl-lab__explain" data-testid="record-explain" data-outcome={selected.state} data-decided={selected.decided ? 'true' : 'false'}>
              <h3 className="fl-lab__explainhead">Why this record {selected.stateWord.charAt(0).toLowerCase() + selected.stateWord.slice(1)}</h3>
              <p className="fl-lab__explaintext" data-testid="record-sentence">{selected.sentence}</p>
              <p className="fl-caption" data-testid="record-eventual">
                Current state: {selected.stateWord} · fixture outcome: {selected.eventualWord}{selected.decided ? ' (decided)' : ' (not decided yet — the record has not reached the validation boundary)'}.
              </p>
              <ol className="fl-lab__path">
                {selected.path.map(stepItem => (
                  <li key={stepItem.stageId} data-verdict={stepItem.verdict} className="fl-lab__pathstep">
                    <b>{stepItem.name}</b>
                    <span className="fl-lab__verdict">{stepItem.verdict === 'passed' ? 'Passed' : stepItem.verdict === 'stopped' ? 'Stopped' : stepItem.verdict === 'pending' ? 'Not reached' : 'Not tracked'}</span>
                    <span>{stepItem.detail}</span>
                  </li>
                ))}
              </ol>
              <dl className="fl-lab__fields">
                {selected.fields.map(field => (
                  <div key={field.name}><dt>{field.name}</dt><dd>{field.value}</dd></div>
                ))}
              </dl>
              <p className="fl-caption">{selected.label === 'RECORDED' ? 'Fields come from a recorded fixture in this repository.' : 'This row is fabricated by the scenario harness and labelled SYNTHETIC.'}</p>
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
              <b>{lumen.title}</b>
            </p>
          </div>
        </div>
        <dl className="fl-lab__answers">
          <div data-answer="cause"><dt>Cause</dt><dd data-testid="lumen-why">{lumen.cause}</dd></div>
          <div data-answer="impact"><dt>Impact</dt><dd data-testid="lumen-affected">{lumen.impact}</dd></div>
          <div data-answer="evidence"><dt>Evidence</dt><dd data-testid="lumen-happened">{lumen.evidence}</dd></div>
          <div data-answer="next"><dt>Next action</dt><dd data-testid="lumen-next">{lumen.next}</dd></div>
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
        Scope: simulated {LAB_SCENARIO_CHIP[state.scenario].toLowerCase()} scenario from the deterministic playground engine, step {snapshot.stepNumber} of {snapshot.total} ·
        source {step.source} · values are illustrative, not live runtime data · evidence links point at files in this repository's source, not fetched content.
      </p>

      <FlumeFooter />
    </main>
  );
}
