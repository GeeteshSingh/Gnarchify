import { PipelineStages } from '../PipelineStages';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import type { Screen } from '../routes';

/**
 * Public landing page at route `/`. Static and backend-free: it reads no API and shows
 * only the architecture and honest explanation of what LiveLens does. Every number here
 * would be labelled example/recorded/live; this page states none.
 */
export function Landing({ go }: { go: (screen: Screen) => void }) {
  const link = (target: Screen) => (event: React.MouseEvent) => { event.preventDefault(); go(target); };
  return (
    <PublicShell screen="landing" go={go}>
      <main className="landing" id="main" tabIndex={-1}>
        <section className="hero">
          <p className="eyebrow">LIVE DATA OBSERVABILITY</p>
          <h1>See the whole journey of live data.</h1>
          <p className="hero-lead muted">Connect a source, follow your data through every processing stage, and understand what happens when something goes wrong.</p>
          <div className="hero-actions">
            <a className="button primary" href="#playground" onClick={link('playground')}>Open the playground</a>
            <a className="button" href="#overview" onClick={link('overview')}>Open the workspace</a>
          </div>
          <p className="hero-mode muted">
            <ModeIndicator mode="simulation" basis="illustrative" /> The stages below are an illustration of the architecture, not a live measurement.
          </p>
        </section>

        <section className="hero-stages" aria-labelledby="stages-heading">
          <h2 id="stages-heading" className="visually-hidden">The five processing stages</h2>
          <PipelineStages />
        </section>

        <section className="landing-section" aria-labelledby="what-heading">
          <h2 id="what-heading">What LiveLens is</h2>
          <p>A small, local-first pipeline that takes events from a real source, moves them through a broker into Bronze, cleans them into Silver, aggregates them into Gold, and serves the result through a read-only API and dashboard. It reports its own delivery semantics and limits instead of hiding them.</p>
          <p className="muted">It is a demonstration of data-engineering judgement, not a hosted product, and it needs no credentials or paid services to run.</p>
        </section>

        <section className="landing-section" aria-labelledby="who-heading">
          <h2 id="who-heading">Who it helps</h2>
          <ul className="bullets">
            <li>Data engineers who want to see a pipeline end to end and understand why a stage failed.</li>
            <li>Reviewers who need the delivery guarantees, not just a green dashboard.</li>
            <li>Anyone learning how streaming, batching and backpressure behave in practice.</li>
          </ul>
        </section>

        <section className="landing-section" aria-labelledby="classify-heading">
          <h2 id="classify-heading">Why workload classification matters</h2>
          <p>LiveLens distinguishes a stream from micro-batches and plain batches using arrival timing alone. That decision only changes downstream policy such as window sizing and freshness wording. It never opens, closes or reconfigures a source connection, so a classification change cannot cause data loss, reconnects or duplicates.</p>
        </section>

        <section className="landing-section" aria-labelledby="failures-heading">
          <h2 id="failures-heading">How failures propagate</h2>
          <p>When a stage stops keeping up, the effect moves downstream in a predictable way. A stalled source leaves Bronze behind; dirty records are quarantined in Silver instead of dropped; a Gold aggregate can only be as fresh as the data it consumed. The workspace shows the dependency path behind each state rather than inventing a single red light.</p>
        </section>

        <section className="landing-section" aria-labelledby="experiment-heading">
          <h2 id="experiment-heading">How to experiment</h2>
          <p>Open the playground for a static walk-through of the stages with example values that are always labelled example. When you have the stack running, the workspace connects to your own read-only API and shows live or recorded data, each tagged with the mode it is in.</p>
          <div className="hero-actions">
            <a className="button primary" href="#playground" onClick={link('playground')}>Open the playground</a>
            <a className="button" href="#overview" onClick={link('overview')}>Open the workspace</a>
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
