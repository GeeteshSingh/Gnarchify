/** The public static bundle has no API behind it, so the Engineering Workspace must
 * explain the local runtime instead of rendering a dashboard of failed requests.
 * The branch is driven only by the probe the shell already makes: once the ingest
 * read fails and no mode was ever read, there is no LiveLens runtime answering. */

export type Probe = { state: unknown | null; unavailable: boolean };

export function needsRuntimeExplanation(probe: Probe): boolean {
  return probe.unavailable && probe.state === null;
}

/** Portable, repository-local setup a stranger can run after cloning: a virtualenv inside the
 * checkout, the pinned requirements, then the one-command local run. Every line runs from the
 * repository root; `scripts/local_up.py` reads LIVELENS_PROJECT and the port variables. */
export const RUNTIME_START_COMMANDS: readonly string[] = [
  'python3 -m venv .venv',
  '.venv/bin/pip install -r requirements.txt',
  'LIVELENS_PROJECT=preview .venv/bin/python scripts/local_up.py',
];

/** Routes that stay fully static, so a visitor without the runtime still has something real. */
export const PUBLIC_ALTERNATIVES: readonly { hash: string; label: string; note: string }[] = [
  { hash: '#playground', label: 'Live Playground', note: 'five-stage walkthrough with sample data' },
  { hash: '#playground/architecture', label: 'Architecture checker', note: 'paste or load a pipeline spec' },
  { hash: '#replay', label: 'Recorded replay', note: 'one verified recorded run' },
];

/** Named as repository documents, not links: a static host has no /docs route to serve. */
export const RUNTIME_DOCS: readonly string[] = ['docs/STATIC_DEPLOY.md', 'docs/LOCAL_RUN_CONTRACT.md'];
