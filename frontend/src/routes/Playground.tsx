import { useState } from 'react';
import { PipelineStages } from '../PipelineStages';
import { ModeIndicator } from '../ModeIndicator';
import { PublicShell } from '../PublicShell';
import { PIPELINE_STAGES } from '../stages';
import type { Screen } from '../routes';

/** What each stage does, in plain language, and one example fact that is always
 * labelled example. No live or production number appears here. */
const STAGE_NOTES: Record<string, { blurb: string; example: string }> = {
  collect: { blurb: 'An adapter pulls events from a source. Push sources stream, poll sources are fetched on an interval, and files can be tailed or uploaded.', example: 'example — one adapter per source, each appended before any processing.' },
  store: { blurb: 'Events land on the broker and are written to Bronze as immutable raw payloads with their ingest metadata.', example: 'example — raw payloads kept exactly as received.' },
  clean: { blurb: 'Records are parsed, validated and deduplicated against a stable event id. Invalid records go to a quarantine with a reason, never dropped silently.', example: 'example — duplicates collapse on the deterministic event id.' },
  analyse: { blurb: 'Silver rows are aggregated into time windows. Anomaly checks compare each window against a threshold and mark flagged windows.', example: 'example — a window is scored against the recorded threshold.' },
  deliver: { blurb: 'A read-only API and dashboard expose the aggregates, freshness and the evidence behind each state without letting anyone change data.', example: 'example — every panel can be traced back to the rows behind it.' },
};

export function Playground({ go }: { go: (screen: Screen) => void }) {
  const [active, setActive] = useState(PIPELINE_STAGES[0].id);
  const stage = PIPELINE_STAGES.find(item => item.id === active) ?? PIPELINE_STAGES[0];
  const note = STAGE_NOTES[stage.id];
  return (
    <PublicShell screen="playground" go={go}>
      <main className="landing playground" id="main" tabIndex={-1}>
        <section className="hero">
          <p className="eyebrow">PLAYGROUND</p>
          <h1>Follow one event through five stages.</h1>
          <p className="hero-lead muted">Pick a stage to see what it does and what real technology sits behind it. This page is static and works with no backend; every value shown is example.</p>
          <p className="hero-mode muted"><ModeIndicator mode="simulation" basis="example data" /> The playground never claims to be live.</p>
        </section>

        <section className="hero-stages">
          <PipelineStages active={active} />
        </section>

        <section className="landing-section" aria-labelledby="stage-heading">
          <p className="eyebrow">STAGE {PIPELINE_STAGES.indexOf(stage) + 1} OF {PIPELINE_STAGES.length}</p>
          <h2 id="stage-heading">{stage.name} · {stage.tech}</h2>
          <p>{note.blurb}</p>
          <p className="example-note"><span className="tag example">Example</span> {note.example}</p>
          <div className="stage-picker" role="group" aria-label="Choose a stage">
            {PIPELINE_STAGES.map(item => (
              <button key={item.id} className={`button small-button${item.id === active ? ' active' : ''}`} aria-pressed={item.id === active} onClick={() => setActive(item.id)}>{item.name}</button>
            ))}
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
