import { useEffect, useReducer, useState } from 'react';
import { PipelineStages } from '../PipelineStages';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import type { Screen } from '../routes';
import { activeStageId, createHeroDemo, DEGRADABLE_STAGE, HERO_TICK_MS, heroDemoReducer } from '../heroDemo';
import { PIPELINE_STAGES } from '../stages';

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

/**
 * Public landing page at route `/`. Static and backend-free: it reads no API. The hero is a
 * real interactive demonstration of the five-stage pipeline — real DOM, real state, one
 * control that degrades a stage and shows the failure propagating. Every value is labelled
 * example; nothing here is a live measurement.
 */
export function Landing({ go }: { go: (screen: Screen) => void }) {
  const link = (target: Screen) => (event: React.MouseEvent) => { event.preventDefault(); go(target); };
  const failureLink = (event: React.MouseEvent) => { event.preventDefault(); location.hash = 'playground?scenario=source-failure'; };
  const [state, dispatch] = useReducer(heroDemoReducer, undefined, createHeroDemo);
  const reduced = useReducedMotion();
  const activeId = activeStageId(state);
  const active = PIPELINE_STAGES[state.index];

  useEffect(() => {
    if (reduced) dispatch({ type: 'PAUSE' });
    else dispatch({ type: 'PLAY' });
  }, [reduced]);

  useEffect(() => {
    if (!state.playing || reduced) return;
    const timer = setTimeout(() => dispatch({ type: 'TICK' }), HERO_TICK_MS);
    return () => clearTimeout(timer);
  }, [state.playing, state.index, reduced]);

  return (
    <PublicShell screen="landing" go={go}>
      <main className="landing landing-hero" id="main" tabIndex={-1} data-route="landing">
        <div className="hero-grid">
          <section className="hero-copy">
            <p className="eyebrow">LIVE DATA OBSERVABILITY</p>
            <h1>See the whole journey of live data.</h1>
            <p className="hero-lead muted">Connect a source, follow your data through every processing stage, and understand what happens when something goes wrong.</p>
            <div className="hero-actions">
              <a className="button primary" href="#playground" onClick={link('playground')}>Open Live Playground</a>
              <a className="button" href="#home" onClick={link('home')}>Open Engineering Workspace</a>
            </div>
            <p className="hero-mode muted" data-testid="workspace-requirement">
              <ModeIndicator mode="simulation" basis="illustrative" /> Simulated walkthrough — the playground and architecture checker use example values; the Engineering Workspace needs a local runtime.
            </p>
          </section>

          <section className="hero-demo" aria-labelledby="hero-demo-heading" data-demo-root>
            <div className="hero-demo-head">
              <h2 id="hero-demo-heading" className="eyebrow">Pipeline demonstration</h2>
              <span className="tag example">SIMULATION</span>
            </div>
            <PipelineStages
              active={activeId}
              degradedStage={state.degraded ? DEGRADABLE_STAGE : null}
              showEvent
            />
            <div className="hero-demo-controls" role="group" aria-label="Pipeline demonstration controls">
              <button className="button small-button" type="button" data-control="toggle" onClick={() => dispatch({ type: state.playing ? 'PAUSE' : 'PLAY' })}>
                {state.playing ? 'Pause' : 'Play'}
              </button>
              <button className="button small-button" type="button" data-control="step" onClick={() => dispatch({ type: 'STEP' })}>Step</button>
              <button
                className="button small-button"
                type="button"
                data-control="degrade"
                aria-pressed={state.degraded}
                onClick={() => dispatch({ type: 'TOGGLE_DEGRADE' })}
              >
                {state.degraded ? 'Restore Clean' : 'Degrade Clean'}
              </button>
            </div>
            <p className="hero-demo-status" data-demo-status data-stage={activeId}>
              Event at <strong>{active.name}</strong> · step <span className="num">{state.index + 1}</span> of <span className="num">{PIPELINE_STAGES.length}</span> · example
            </p>
            <p className="hero-demo-note" data-demo-note={state.degraded ? 'degraded' : 'healthy'}>
              {state.degraded
                ? <><span className="tag amber">Clean degraded</span> Bad rows are quarantined, not dropped, and Gold is only as fresh as its input. Restore Clean to see it recover.</>
                : <>One control knocks over the Clean stage so you can watch a single failure move downstream instead of inventing a red light.</>}
            </p>
          </section>
        </div>

        <div className="landing-blocks">
          <section className="landing-block" aria-labelledby="what-heading">
            <h2 id="what-heading">What it is</h2>
            <p>A local-first pipeline: source → broker → Bronze → Silver → Gold → read-only API. Connected ingestion runs locally, not here.</p>
            <a className="link" href="#playground" onClick={link('playground')}>Walk the stages in the playground</a>
          </section>
          <section className="landing-block" aria-labelledby="who-heading">
            <h2 id="who-heading">Who it helps</h2>
            <p>Data engineers debugging a stage, reviewers checking delivery guarantees, and anyone learning how streaming really behaves.</p>
            <a className="link" href="#playground?scenario=source-failure" onClick={failureLink}>See a source failure and its recovery</a>
          </section>
          <section className="landing-block" aria-labelledby="failures-heading">
            <h2 id="failures-heading">How failures propagate</h2>
            <p>A stalled source leaves Bronze stale; bad rows are quarantined, not dropped; Gold is only as fresh as what it consumed.</p>
            <a className="link" href="#playground?scenario=source-failure" onClick={failureLink}>Trace a dependency path</a>
          </section>
          <section className="landing-block" aria-labelledby="experiment-heading">
            <h2 id="experiment-heading">How to experiment</h2>
            <p data-testid="recorded-run-note">Step each scenario in the playground. The recorded run at #replay is a real USGS run from 2026-12-06, replayed — not live.</p>
            <a className="link" href="#replay" onClick={link('replay')}>Open the recorded run</a>
          </section>
        </div>
      </main>
    </PublicShell>
  );
}
