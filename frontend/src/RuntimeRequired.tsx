import React from 'react';
import { Panel, State } from './components';
import { PUBLIC_ALTERNATIVES, RUNTIME_DOCS, RUNTIME_START_COMMANDS } from './runtime';

/** Shown instead of the dashboard when no LiveLens runtime answers the workspace probe.
 * It explains what has to run locally, offers the recorded run that needs no runtime, and
 * keeps the failed probe's own message in diagnostics rather than a generic error. */
export function RuntimeRequired({ title, detail, recheck }: {
  title: { eyebrow: string; title: string; lead: string };
  detail: string | null;
  recheck: () => void;
}) {
  return <>
    <p className="eyebrow">{title.eyebrow}</p>
    <h1>{title.title}</h1>
    <p className="lead muted">{title.lead}</p>
    <div className="content">
      <Panel title="This workspace runs against a local runtime">
        <State kind="empty">The Engineering Workspace reads a LiveLens runtime running on your own machine. This page is the public static site and has no API behind it, so nothing here is measured. These are not zero readings — the runtime was never reached.</State>
        <p>Start it from a checkout of the repository (Python 3.12, Docker with Compose, and Node 22+ for the dashboard):</p>
        <pre className="runtime-cmd mono">{RUNTIME_START_COMMANDS.join('\n')}</pre>
        <p className="small muted">It prints the dashboard URL once the API and dashboard answer. Stop it with <code>--down</code> and the same environment.</p>
        <div className="row">
          <a className="action primary" href="#replay">Open recorded run</a>
          <button className="action" onClick={recheck}>Recheck</button>
        </div>
        <p className="small muted">Recheck asks the local API once more; nothing else is sent.</p>
      </Panel>
      <Panel title="Still available on this public site">
        <ul className="runtime-alternatives">
          {PUBLIC_ALTERNATIVES.map(item => <li key={item.hash}><a className="link" href={item.hash}>{item.label}</a> — {item.note}</li>)}
        </ul>
      </Panel>
      <Panel title="Diagnostics">
        <p className="small muted">What the workspace&rsquo;s first request returned:</p>
        <p className="small mono hash" data-testid="runtime-diagnostic">GET /api/ingest/state — {detail ?? 'no answer'}</p>
        <p className="small muted">Full setup and hosting reference: {RUNTIME_DOCS.join(' and ')} in the repository.</p>
      </Panel>
    </div>
    <footer className="foot">LiveLens · Public static site · Local runtime not running</footer>
  </>;
}
