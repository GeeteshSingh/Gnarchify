import { useEffect, useMemo, useReducer } from 'react';
import type { Screen } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
import { Pebble } from '../lens/Pebble';
import { hashQuery } from '../routes';
import { SOURCES } from '../playground/fixtures.ts';
import {
  KIND_COPY,
  KIND_REJECT,
  KIND_START,
  ONBOARDING_CAPS,
  ONBOARDING_KINDS,
  canContinue,
  canEnterStep,
  onboardingFromQuery,
  onboardingLumen,
  onboardingReducer,
  sampleOutcome,
  validateSample,
} from '../lens/onboarding-model.ts';
import type { OnboardingKind, OnboardingStep } from '../lens/onboarding-model.ts';

const STEPS: { step: OnboardingStep; label: string }[] = [
  { step: 0, label: 'Source' },
  { step: 1, label: 'Validate' },
  { step: 2, label: 'Review' },
  { step: 3, label: 'Start' },
];

const VALIDATE_DELAY_MS = 700;

/** Guided first-source setup at `#onboarding`. Four steps, the three supported source kinds,
 * a sample validated against the real admission caps, and Lumen reading each step from the
 * wizard's own state. This route opens no connection and says so. */
export function Onboarding({ go }: { go: (screen: Screen) => void }) {
  const [state, dispatch] = useReducer(onboardingReducer, undefined, () =>
    onboardingFromQuery(hashQuery(location.hash, 'step'), hashQuery(location.hash, 'kind'), hashQuery(location.hash, 'validated')),
  );
  const kind = state.kind;
  const source = kind ? SOURCES[kind] : null;
  const reading = useMemo(() => onboardingLumen(state), [state]);
  const checks = useMemo(() => (kind ? validateSample(kind) : []), [kind]);
  const counts = useMemo(() => (kind ? sampleOutcome(kind) : null), [kind]);

  useEffect(() => {
    if (!state.validating) return;
    const timer = setTimeout(() => dispatch({ type: 'VALIDATE_DONE' }), VALIDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.validating]);

  const continueLabel = state.step === 2 ? 'Continue to start' : 'Continue';
  const hint = state.step === 0 && !state.kind ? 'Pick a source kind to continue'
    : state.step === 1 && !state.validated ? 'Run validation to continue'
    : state.step === 3 ? (state.started ? '' : 'Use Start ingestion above')
    : '';
  const tone = (outcome: string) => (outcome === 'quarantined' ? 'amber' : outcome === 'duplicate' ? 'off' : 'aqua');

  return (
    <main className="fl-page fl-onboard" id="main" tabIndex={-1} data-route="onboarding" data-flume="" data-onboard-step={state.step} data-onboard-kind={kind ?? ''}>
      <FlumeHeader go={go} current="onboarding" chip={<span className="fl-chip">Guided setup · no connection opened</span>} />
      <div className="fl-onboard__head">
        <p className="fl-eyebrow"><span>The first source</span></p>
        <h1>From nothing to a moving channel.</h1>
        <p className="fl-lead">Four short steps: pick one of the three supported source kinds, validate a sample before anything starts, review what will be kept and what will be quarantined, then start. Lumen names what is missing and what happens next.</p>
      </div>

      <div className="fl-onboard__grid">
        <section className="fl-panel" aria-labelledby="wizard-heading">
          <h2 id="wizard-heading" className="fl-sr-only">First-source setup</h2>
          <ol className="fl-steps" aria-label="Setup steps">
            {STEPS.map(item => {
              const reachable = canEnterStep(state, item.step);
              const current = state.step === item.step;
              return (
                <li key={item.step}>
                  <button
                    type="button"
                    className="fl-step"
                    data-step={item.step}
                    aria-current={current ? 'step' : undefined}
                    data-done={item.step < state.step ? 'true' : 'false'}
                    disabled={!reachable}
                    onClick={() => dispatch({ type: 'GO', step: item.step })}
                  >
                    <span className="fl-step__n">{item.step < state.step ? '✓' : `0${item.step + 1}`}</span>
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="fl-wizard" aria-live="polite">
            {state.step === 0 && (
              <>
                <h3 className="fl-wizard__title">Choose a source kind</h3>
                <div className="fl-kinds" role="group" aria-label="Source kinds">
                  {ONBOARDING_KINDS.map((id: OnboardingKind) => {
                    const def = SOURCES[id];
                    const on = kind === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className="fl-kind"
                        data-kind={id}
                        aria-pressed={on}
                        onClick={() => dispatch({ type: 'PICK_KIND', kind: id })}
                      >
                        <span className="fl-kind__id">{id}</span>
                        <span className="fl-kind__name">{def.name}</span>
                        <span className="fl-kind__desc">{KIND_COPY[id]}</span>
                        <span className="fl-kind__transport">{def.transport}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="fl-caption">No generic URL kind exists on purpose: each kind has its own transport, caps and evidence path.</p>
              </>
            )}

            {state.step === 1 && kind && source && (
              <>
                <h3 className="fl-wizard__title">Validate a sample before start</h3>
                <p className="fl-caption">
                  {kind} · {source.transport} · sample of {source.records.length} recorded rows. CSV caps: 1 MiB, 1,000 rows, 64 columns, {ONBOARDING_CAPS.maxField.toLocaleString('en-US')} characters per field.
                </p>
                {state.validated ? (
                  <ul className="fl-checks" data-testid="validation-checks">
                    {checks.map(check => (
                      <li key={check.label} className="fl-check" data-ok={check.ok ? 'true' : 'false'}>
                        <span className="fl-check__mark" aria-hidden="true">{check.ok ? '✓' : '!'}</span>
                        <span><b>{check.label}</b> <span className="fl-check__note">{check.note}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <button type="button" className="fl-btn fl-btn--primary" data-action="validate" disabled={state.validating} aria-busy={state.validating} onClick={() => dispatch({ type: 'RUN_VALIDATE' })}>
                      {state.validating ? <><span className="fl-spinner" aria-hidden="true" /> Validating…</> : 'Run validation'}
                    </button>
                    <p className="fl-caption">Validation reads the sample and checks required fields and field caps. It does not start the source.</p>
                  </>
                )}
              </>
            )}

            {state.step === 2 && (
              <>
                <h3 className="fl-wizard__title">What will be kept, what will be quarantined</h3>
                <ul className="fl-checks">
                  <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">✓</span><span><b>Accepted rows</b> <span className="fl-check__note">Silver tier · deterministic event id · deduplicated</span></span></li>
                  <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">✓</span><span><b>Rejected rows</b> <span className="fl-check__note">quarantine with reason code · counted · never dropped</span></span></li>
                  <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">✓</span><span><b>Raw payload</b> <span className="fl-check__note">kept unchanged in Bronze before cleaning</span></span></li>
                  <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">✓</span><span><b>Removal keeps data</b> <span className="fl-check__note">disconnecting a source does not purge its records by default</span></span></li>
                </ul>
                <p className="fl-caption" data-testid="review-kind">{kind ? KIND_REJECT[kind] : ''}</p>
                <p className="fl-caption">Only accepted rows are aggregated; rejected rows never enter the analysis and are counted separately.</p>
              </>
            )}

            {state.step === 3 && kind && source && (
              <>
                <h3 className="fl-wizard__title">Start the source</h3>
                <dl className="fl-kv">
                  <div><dt>source</dt><dd>{kind}</dd></div>
                  <div><dt>transport</dt><dd>{source.transport}</dd></div>
                  <div><dt>validation</dt><dd>{state.validated ? 'passed' : 'not run'}</dd></div>
                </dl>
                {counts && (
                  <dl className="fl-kv" data-testid="sample-counts">
                    <div><dt>validated</dt><dd>{counts.validated.toLocaleString('en-US')} rows</dd></div>
                    <div><dt>accepted</dt><dd>{counts.accepted.toLocaleString('en-US')} rows</dd></div>
                    <div><dt>rejected</dt><dd>{counts.rejected.toLocaleString('en-US')} rows</dd></div>
                    <div><dt>previewed</dt><dd>{counts.previewed.toLocaleString('en-US')} rows</dd></div>
                    <div><dt>scope</dt><dd>{counts.scope}</dd></div>
                  </dl>
                )}
                {state.started ? (
                  <p className="fl-caption" data-testid="start-state"><span className="fl-pill" data-tone="aqua">● Ready</span> This preview opened no connection. In LiveLens the local runtime starts this source from the Engineering Workspace.</p>
                ) : (
                  <>
                    <button type="button" className="fl-btn fl-btn--primary" data-action="start" onClick={() => dispatch({ type: 'START' })}>Preview start</button>
                    <p className="fl-caption">Single-flight: one request per click. This page previews the state change and opens no connection. {KIND_START[kind]}.</p>
                  </>
                )}
              </>
            )}
          </div>

          <div className="fl-wizard__foot">
            <button type="button" className="fl-btn fl-btn--ghost fl-btn--sm" data-action="back" disabled={state.step === 0} onClick={() => dispatch({ type: 'BACK' })}>Back</button>
            <span className="fl-wizard__hint" data-testid="wizard-hint">{hint}</span>
            {state.step === 3 ? (
              <a
                className="fl-btn fl-btn--primary"
                data-action="open-sources"
                href="#sources"
                onClick={event => { event.preventDefault(); go('sources'); }}
              >
                Open the Sources screen
              </a>
            ) : (
              <button
                type="button"
                className="fl-btn fl-btn--primary"
                data-action="next"
                disabled={!canContinue(state)}
                onClick={() => dispatch({ type: 'NEXT' })}
              >
                {continueLabel}
              </button>
            )}
          </div>
        </section>

        <aside className="fl-onboard__side">
          <section className="fl-panel" aria-labelledby="sample-heading">
            <div className="fl-panel__head">
              <h2 id="sample-heading" className="fl-panel__title">Sample preview</h2>
              <span className="fl-pill" data-tone="off">{kind ? source?.transport : 'pick a source'}</span>
            </div>
            {source ? (
              <>
                <div className="fl-table__scroll" role="region" aria-label="Sample records" tabIndex={0}>
                  <table className="fl-table">
                    <thead><tr><th scope="col">record</th><th scope="col">outcome</th><th scope="col">label</th></tr></thead>
                    <tbody>
                      {source.records.slice(0, 4).map((record, i) => (
                        <tr key={i}>
                          <td>{record.summary}</td>
                          <td><span className="fl-pill" data-tone="off">sample row</span></td>
                          <td>RECORDED · not ingested</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="fl-caption">Sample rows are recorded examples of what this source yields. Nothing here is ingested — this flow opens no connection.</p>
                <details className="fl-fields">
                  <summary>Technical fields ({source.records[0]?.fields.length ?? 0})</summary>
                  <dl>
                    {(source.records[0]?.fields ?? []).map(field => (
                      <div key={field.name}><dt>{field.name}</dt><dd>{field.value}</dd></div>
                    ))}
                  </dl>
                </details>
                <p className="fl-caption">Source: {source.capture}</p>
              </>
            ) : (
              <p className="fl-caption">The sample appears once a source kind is chosen.</p>
            )}
          </section>

          <section className="fl-onboard__lumen" aria-label="Lumen">
            <Pebble state={reading.state} size={72} />
            <div>
              <p className="fl-onboard__lumen-word">Lumen · {reading.word}</p>
              <p className="fl-onboard__lumen-text" role="status" aria-live="polite" data-pebble-state={reading.state}>
                <b>{reading.title}.</b> {reading.text}
              </p>
            </div>
          </section>

          <section className="fl-panel" aria-labelledby="contract-heading">
            <div className="fl-panel__head"><h2 id="contract-heading" className="fl-panel__title">The contract keeps it honest</h2></div>
            <ul className="fl-checks fl-checks--plain">
              <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">●</span><span><b>Three source kinds only.</b> <span className="fl-check__note">wikimedia.recentchange · usgs.earthquakes · csv.batch</span></span></li>
              <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">●</span><span><b>Validate before start.</b> <span className="fl-check__note">Nothing polls or uploads until you start a source.</span></span></li>
              <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">●</span><span><b>CSV caps.</b> <span className="fl-check__note">1 MiB · 1,000 rows · 64 columns · 4,096 chars per field</span></span></li>
              <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">●</span><span><b>One request per action.</b> <span className="fl-check__note">Single-flight; a double click never doubles a run.</span></span></li>
              <li className="fl-check"><span className="fl-check__mark" aria-hidden="true">●</span><span><b>Rejections are counted.</b> <span className="fl-check__note">Bad rows go to quarantine with a reason code, never silently dropped.</span></span></li>
            </ul>
          </section>
        </aside>
      </div>

      <FlumeFooter />
    </main>
  );
}
