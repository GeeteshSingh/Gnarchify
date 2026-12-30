import { Suspense, lazy, useEffect, useMemo, useReducer, useRef } from 'react';
import type { Screen } from '../routes';
import { FlumeFooter, FlumeHeader } from '../lens/FlumeChrome';
const MechanismStage = lazy(() => import('../flume/MechanismStage').then(m => ({ default: m.MechanismStage })));
import { Pebble } from '../lens/Pebble';
import { PEBBLE_STATES, pebbleLook } from '../lens/pebble-state.ts';
import { STAGE_IDS } from '../playground/scenarios.ts';
import { useFlumeLayout } from '../lens/hooks';
import {
  SCENARIO_CHIP,
  LANDING_SCENARIOS,
  STAGE_INDEXES,
  focusStage,
  initialLandingState,
  landingChips,
  landingReducer,
  landingStep,
  lumenReading,
  scenarioMeta,
  stageUniforms,
} from '../lens/landing-model.ts';
import type { LandingScenario, StageIndex } from '../lens/landing-model.ts';

const RECOVERY_HOLD_MS = 4000;

function Stage(props: React.ComponentProps<typeof MechanismStage>) {
  return (
    <Suspense fallback={<div className="fl-stage" data-backend="pending" data-ready="false"><div className="fl-stage__loading"><span className="fl-skeleton" /></div></div>}>
      <MechanismStage {...props} />
    </Suspense>
  );
}

/** Public landing at `/` — Flume art direction (frozen 191b43c).
 *
 * One composition in both themes: the five mechanisms on one rail are the hero, three
 * independent layouts (desktop, tablet, mobile pager), and the Lens companion reads the real
 * deterministic scenario signals for the focused stage. Everything shown is a simulated
 * scenario from the playground engine and is labelled as such. */
export function Landing({ go }: { go: (screen: Screen) => void }) {
  const [state, dispatch] = useReducer(landingReducer, undefined, initialLandingState);
  const layout = useFlumeLayout();
  const step = useMemo(() => landingStep(state.scenario), [state.scenario]);
  const uniforms = useMemo(() => stageUniforms(step), [step]);
  const reading = useMemo(() => lumenReading(state), [state]);
  const chips = useMemo(() => landingChips(state), [state]);
  const meta = useMemo(() => scenarioMeta(state.scenario), [state.scenario]);
  const selected: StageIndex = state.selected ?? focusStage(step, null);
  const labels = useMemo(() => step.stages.map(stage => ({ name: stage.name, state: stage.state })), [step]);

  // Recovery is a bounded signal: it settles back into the explaining reading.
  useEffect(() => {
    if (!state.recovering) return;
    const timer = setTimeout(() => dispatch({ type: 'SETTLE' }), RECOVERY_HOLD_MS);
    return () => clearTimeout(timer);
  }, [state.recovering]);

  const touch = useRef<{ x: number; y: number } | null>(null);
  const moveStage = (delta: number) => {
    const next = Math.max(0, Math.min(4, selected + delta)) as StageIndex;
    if (next !== selected) dispatch({ type: 'SELECT_STAGE', stage: next });
  };

  const onPagerKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); moveStage(1); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); moveStage(-1); }
    else if (event.key === 'Home') { event.preventDefault(); dispatch({ type: 'SELECT_STAGE', stage: 0 }); }
    else if (event.key === 'End') { event.preventDefault(); dispatch({ type: 'SELECT_STAGE', stage: 4 }); }
  };

  const stageView = step.stages[selected];
  const sheet = useMemo(() => {
    try { return new URLSearchParams(location.search).get('pebbleSheet') === '1'; } catch { return false; }
  }, []);

  return (
    <main className="fl-page" id="main" tabIndex={-1} data-route="landing" data-flume="" data-layout={layout} data-scenario={state.scenario} data-selected-stage={selected}>
      <section className={`fl-hero fl-hero--${layout}`} aria-labelledby="fl-title">
        {layout === 'mobile' ? (
          <div className="fl-hero__top">
            <FlumeHeader
              go={go}
              current="landing"
              overlay
              chip={<span className="fl-chip fl-chip--sim" data-testid="simulated-chip"><span className="fl-dot fl-dot--amber" aria-hidden="true" />Simulated</span>}
            />
            <div className="fl-hero__copy">
              <p className="fl-eyebrow"><span>Flume</span><span aria-hidden="true">·</span><span>data in motion</span></p>
              <h1 id="fl-title">See the line<br /><em>before</em> it breaks.</h1>
              <p className="fl-lead">Five mechanisms, one rail. Tap a stage to see what it does and what Lumen reads there.</p>
              <div className="fl-cta">
                <button type="button" className="fl-btn fl-btn--primary" onClick={() => go('lab')}>Walk the pipeline</button>
                <button type="button" className="fl-btn fl-btn--ghost" onClick={() => go('home')}>Open the workspace (needs a local runtime)</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="fl-hero__stage">
              <MechanismStage
                states={uniforms}
                selected={selected}
                onSelect={index => dispatch({ type: 'SELECT_STAGE', stage: index as StageIndex })}
                layout={layout}
                labels={labels}
              />
            </div>
            <div className="fl-hero__veil" aria-hidden="true" />
            <FlumeHeader
              go={go}
              current="landing"
              overlay
              chip={<span className="fl-chip fl-chip--sim" data-testid="simulated-chip"><span className="fl-dot fl-dot--amber" aria-hidden="true" />Simulated scenario</span>}
            />
            <div className="fl-hero__copy">
              <p className="fl-eyebrow"><span>Flume</span><span aria-hidden="true">·</span><span>data in motion</span></p>
              <h1 id="fl-title">See the line<br /><em>before</em> it breaks.</h1>
              <p className="fl-lead">Five mechanisms, one rail, one read. LiveLens shows an event pipeline as a system you can follow — and Lumen points at the stage that matters and says why.</p>
              <div className="fl-cta">
                <button type="button" className="fl-btn fl-btn--primary" onClick={() => go('lab')}>Walk the pipeline</button>
                <button type="button" className="fl-btn fl-btn--ghost" onClick={() => go('home')}>Open the workspace (needs a local runtime)</button>
              </div>
              <p className="fl-simnote" data-testid="example-note">Example shown: simulated {SCENARIO_CHIP[state.scenario].toLowerCase()} scenario — values are illustrative, not live runtime data.</p>
            </div>
          </>
        )}

        {layout === 'mobile' && (
          <>
            <Scenarios state={state} dispatch={dispatch} />
            <div
              className="fl-pager"
              role="region"
              aria-roledescription="carousel"
              aria-label="Pipeline stages"
              onKeyDown={onPagerKey}
              onPointerDown={event => { touch.current = { x: event.clientX, y: event.clientY }; }}
              onPointerUp={event => {
                const start = touch.current;
                touch.current = null;
                if (!start) return;
                const dx = event.clientX - start.x;
                const dy = event.clientY - start.y;
                if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) moveStage(dx < 0 ? 1 : -1);
              }}
            >
              <div
                className="fl-pager__view"
                id="fl-pager-panel"
                role="tabpanel"
                aria-labelledby={`fl-tab-${selected}`}
                tabIndex={0}
                data-stage-index={selected}
                data-stage-state={stageView.state}
              >
                <Stage states={uniforms} selected={selected} layout="mobile" focus={selected} />
                <div className="fl-pager__cap">
                  <div>
                    <span className="fl-pager__kicker">0{selected + 1} · {stageView.tech}</span>
                    <b className="fl-pager__name">{stageView.name}</b>
                  </div>
                  <span className="fl-pager__state" data-tone={stageView.state}>{stageView.stateWord}</span>
                </div>
              </div>
              <div className="fl-pager__tabs" role="tablist" aria-label="Select a stage">
                {STAGE_INDEXES.map(i => {
                  const stage = step.stages[i];
                  const on = i === selected;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      role="tab"
                      id={`fl-tab-${i}`}
                      className={`fl-mtab${on ? ' is-on' : ''}`}
                      aria-selected={on}
                      aria-controls="fl-pager-panel"
                      tabIndex={on ? 0 : -1}
                      data-stage-index={i}
                      onClick={() => dispatch({ type: 'SELECT_STAGE', stage: i })}
                    >
                      <span className="fl-mtab__d" data-tone={stage.state} aria-hidden="true" />
                      {stage.name}
                    </button>
                  );
                })}
              </div>
              <p className="fl-pager__journey" data-testid="journey-context">
                Stage {selected + 1} of 5 · {selected === 0 ? 'first in the line' : `after ${step.stages[selected - 1].name}`}
                {selected === 4 ? ' · last in the line' : ` · before ${step.stages[selected + 1].name}`} · {stageView.metricLabel.toLowerCase()} {stageView.metricValue}
              </p>
            </div>
            <div className="fl-mlumen">
              <Pebble state={reading.state} size={40} className="fl-mlumen__pebble" />
              <p className="fl-mlumen__text" role="status" aria-live="polite" data-pebble-state={reading.state}>
                <b>{reading.title}</b> {reading.text}
              </p>
            </div>
          </>
        )}

        {layout !== 'mobile' && (
          <div className="fl-hero__bottom">
            <div className="fl-hero__left">
              <Scenarios state={state} dispatch={dispatch} />
              <div className="fl-chips" data-testid="status-chips">
                {chips.map(chip => (
                  <span key={chip.label} className="fl-chip" data-tone={chip.tone}>
                    <span className={`fl-dot fl-dot--${chip.tone}`} aria-hidden="true" />
                    {chip.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="fl-lumen">
              <p className="fl-bubble" role="status" aria-live="polite" data-pebble-state={reading.state}>
                <b>{reading.title}</b> {reading.text}
              </p>
              <Pebble state={reading.state} size={layout === 'tablet' ? 56 : 64} />
            </div>
          </div>
        )}
      </section>

      {layout === 'tablet' && (
        <section className="fl-journey fl-journey--tablet" aria-labelledby="journey-heading">
          <h2 id="journey-heading" className="fl-sr-only">The five stages in this simulated scenario</h2>
          <ol className="fl-journey__grid">
            {step.stages.map((stage, i) => (
              <li key={stage.id} className="fl-journey__item">
                <button
                  type="button"
                  className="fl-journey__btn"
                  aria-pressed={selected === i}
                  data-selected={selected === i ? 'true' : 'false'}
                  onClick={() => dispatch({ type: 'SELECT_STAGE', stage: i as StageIndex })}
                >
                  <span className="fl-journey__num">0{i + 1}</span>
                  <span className="fl-journey__text"><b>{stage.name}</b><span>{stage.purpose}</span></span>
                  <span className="fl-journey__state" data-tone={stage.state}>{stage.stateWord}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="fl-detail" aria-labelledby="detail-heading">
        <div className="fl-detail__head">
          <h2 id="detail-heading" className="fl-section-title">On the line now</h2>
          <p className="fl-caption">
            {meta.name} · step {meta.step} of {meta.total} · {meta.summary}
          </p>
        </div>
        <ol className="fl-detail__list">
          {step.stages.map((stage, i) => {
            const id = STAGE_IDS[i];
            const on = selected === i;
            return (
              <li key={id} className="fl-detail__item" data-selected={on ? 'true' : 'false'}>
                <button
                  type="button"
                  className="fl-detail__btn"
                  aria-pressed={on}
                  data-stage-index={i}
                  onClick={() => dispatch({ type: 'SELECT_STAGE', stage: i as StageIndex })}
                >
                  <span className="fl-detail__num">0{i + 1}</span>
                  <span className="fl-detail__name">{stage.name}</span>
                  <span className="fl-detail__state" data-tone={stage.state}>{stage.stateWord}</span>
                  <span className="fl-detail__metric">{stage.metricLabel}: {stage.metricValue}</span>
                  <span className="fl-detail__purpose">{stage.purpose}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="fl-caption fl-caption--scope" data-testid="scenario-scope">
          Scope: {meta.name}, step {meta.step} of {meta.total} · Source: deterministic playground engine, simulated scenario · {meta.evidence}
        </p>
      </section>

      {sheet && (
        <section className="fl-sheet" data-testid="pebble-sheet" aria-label="Pebble signal states">
          <h2 className="fl-section-title">Pebble — eight signal states</h2>
          <p className="fl-caption">Same body, eight deterministic poses. Shape, posture and lamp tone carry the state; the 40 px row is the legibility test.</p>
          <div className="fl-sheet__row fl-sheet__row--40">
            {PEBBLE_STATES.map(name => (
              <figure key={name} className="fl-sheet__item">
                <Pebble state={name} size={40} />
                <figcaption>{pebbleLook(name).word}</figcaption>
              </figure>
            ))}
          </div>
          <div className="fl-sheet__row">
            {PEBBLE_STATES.map(name => (
              <figure key={name} className="fl-sheet__item">
                <Pebble state={name} size={92} />
                <figcaption>{pebbleLook(name).word}<span>{pebbleLook(name).meaning}</span></figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="fl-blocks" aria-label="What LiveLens is">
        <article className="fl-block">
          <h2>What it is</h2>
          <p>A local-first pipeline: source → broker → Bronze → Silver → Gold → read-only API. Connected ingestion runs locally, not here.</p>
          <a className="fl-link" href="#playground" onClick={event => { event.preventDefault(); go('playground'); }}>Walk the stages in the playground</a>
        </article>
        <article className="fl-block">
          <h2>Who it helps</h2>
          <p>Data engineers debugging a stage, reviewers checking delivery guarantees, and anyone learning how streaming really behaves.</p>
          <a className="fl-link" href="#onboarding" onClick={event => { event.preventDefault(); go('onboarding'); }}>Set up a first source</a>
        </article>
        <article className="fl-block">
          <h2>How failures propagate</h2>
          <p>A stalled source leaves Bronze stale; bad rows are quarantined, not dropped; Gold is only as fresh as what it consumed.</p>
          <a className="fl-link" href="#playground?scenario=source-failure" onClick={event => { event.preventDefault(); location.hash = 'playground?scenario=source-failure'; }}>Trace a dependency path</a>
        </article>
        <article className="fl-block">
          <h2>How to experiment</h2>
          <p data-testid="recorded-run-note">Step each scenario in the playground. The recorded run at #replay is a real USGS run from 2026-12-06, replayed — not live.</p>
          <a className="fl-link" href="#replay" onClick={event => { event.preventDefault(); go('replay'); }}>Open the recorded run</a>
        </article>
      </section>

      <FlumeFooter />
    </main>
  );
}

function Scenarios({ state, dispatch }: { state: ReturnType<typeof initialLandingState>; dispatch: React.Dispatch<Parameters<typeof landingReducer>[1]> }) {
  const recoverable = state.scenario === 'source-failure';
  return (
    <div className="fl-scenarios" role="group" aria-label="Simulated scenario">
      {LANDING_SCENARIOS.map((id: LandingScenario) => (
        <button
          key={id}
          type="button"
          className="fl-scenario"
          data-scenario={id}
          aria-pressed={state.scenario === id}
          onClick={() => dispatch({ type: 'SELECT_SCENARIO', scenario: id })}
        >
          {SCENARIO_CHIP[id]}
        </button>
      ))}
      {recoverable && (
        <button type="button" className="fl-scenario fl-scenario--recover" data-action="recover" onClick={() => dispatch({ type: 'RECOVER' })}>
          Simulate recovery
        </button>
      )}
    </div>
  );
}
