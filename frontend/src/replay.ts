import { readBoundedBytes, RequestError } from './projection.ts';
import { parseAnomalies } from './observations.ts';

type Window = { minute: string; count: number };
export type Replay = { recordedAt: string; windows: Window[]; anomalies: ReturnType<typeof parseAnomalies>; attribution: string; runHash: string };
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid replay object');
  return value as Record<string, unknown>;
}
function parse(bytes: Uint8Array): Record<string, unknown> {
  return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
}
async function sha(bytes: Uint8Array): Promise<string> {
  const copy = Uint8Array.from(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
export async function verifyReplay(manifestBytes: Uint8Array, demoBytes: Uint8Array, runBytes: Uint8Array): Promise<Replay> {
  const m = parse(manifestBytes), d = parse(demoBytes), r = parse(runBytes);
  const runHash = await sha(runBytes), demoHash = await sha(demoBytes);
  if (m.schema !== 'livelens.demo-manifest/1' || m.mode !== 'DEMO_REPLAY' || m.integrity !== 'hashes do not authenticate source origin' || m.demo_sha256 !== demoHash || m.pipeline_run_sha256 !== runHash || d.pipeline_run_sha256 !== runHash) throw new Error('Replay integrity mismatch');
  if (d.schema !== 'livelens.demo-replay/1' || d.mode !== 'DEMO_REPLAY' || d.source !== 'usgs.earthquake.summary' || d.source_status !== 'historical_not_live' || d.freshness_basis !== 'recording time; not current live freshness' || r.schema !== 'livelens.pipeline-run/1' || r.mode !== 'PIPELINE_REPLAY' || typeof d.recorded_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(d.recorded_at) || !Number.isFinite(Date.parse(d.recorded_at)) || d.recorded_at !== m.recorded_at || d.recorded_at !== r.recorded_at || typeof d.attribution !== 'string' || d.attribution.length > 200) throw new Error('Invalid replay metadata');
  if (!Array.isArray(d.windows) || d.windows.length > 1440 || JSON.stringify(d.windows) !== JSON.stringify(r.windows) || JSON.stringify(d.anomalies) !== JSON.stringify(r.anomalies) || JSON.stringify(d.analysis) !== JSON.stringify(r.analysis)) throw new Error('Replay data mismatch');
  const windows = d.windows.map((value: unknown) => {
    const w = object(value);
    if (typeof w.minute !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/.test(w.minute) || !Number.isFinite(Date.parse(w.minute)) || typeof w.count !== 'number' || !Number.isSafeInteger(w.count) || w.count < 0) throw new Error('Invalid replay window');
    return { minute: w.minute, count: w.count };
  });
  const a = object(d.analysis);
  if (a.calibration !== 'uncalibrated heuristic; not a probability') throw new Error('Invalid replay calibration');
  const anomalies = parseAnomalies({ source: d.source, method: a.method, calibration: 'uncalibrated heuristic, not a probability', threshold: a.threshold, baseline_min: a.baseline_min, baseline_limit: a.baseline_limit, windows: d.anomalies }, 'usgs.earthquake.summary');
  if (anomalies.windows.length !== windows.length || anomalies.windows.some((row, i) => row.minute !== windows[i].minute || row.count !== windows[i].count)) throw new Error('Replay observations mismatch');
  return { recordedAt: d.recorded_at, windows, anomalies, attribution: d.attribution, runHash };
}
export type ReplayFailure = 'unavailable' | 'missing' | 'integrity' | 'timeout';

/** What the UI says for each cause. Kept here so the four states can be asserted distinct
 * without rendering, and so a timeout can never borrow the integrity wording. */
export const REPLAY_FAILURES: Record<ReplayFailure, { title: string; message: string }> = {
  unavailable: {
    title: 'Artifact server unavailable',
    message: 'The local replay artifact server did not answer. Start the stack with scripts/local_up.py, or check that LIVELENS_REPLAY_PORT is free. No replay data is shown.',
  },
  missing: {
    title: 'Artifacts not published',
    message: 'The replay origin answered, but the verified artifacts are missing. Publish them with scripts/export_demo_replay.py (see docs/LOCAL_RUN_CONTRACT.md), then Retry. No replay data is shown.',
  },
  integrity: {
    title: 'Integrity verification failed',
    message: 'The artifacts were served, but their SHA-256 links or manifest metadata do not match. The files may be altered or from a different run. Nothing is rendered as verified.',
  },
  timeout: {
    title: 'Replay request timed out',
    message: 'The replay artifacts did not answer within 10 seconds, so nothing was loaded or verified. This is a timeout, not an integrity failure: no file is being reported as altered or from another run. Check that the artifact server is responding, then Retry. No replay data is shown.',
  },
};

/** Why the replay artifacts could not be shown, kept distinct so the UI can name the real cause. */
export class ReplayError extends Error {
  kind: ReplayFailure;
  constructor(kind: ReplayFailure, message: string) { super(message); this.kind = kind; this.name = 'ReplayError'; }
}

function aborted(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'AbortError';
}

function failureOf(error: unknown): ReplayFailure {
  if (error instanceof ReplayError) return error.kind;
  // The 10s watchdog aborts the request. That is a timeout, never evidence that the
  // artifacts' hashes fail to match, so it must not be classified as an integrity failure.
  if (aborted(error)) return 'timeout';
  if (error instanceof RequestError) return error.status === 404 || error.status === 410 ? 'missing' : error.status >= 200 && error.status < 300 ? 'integrity' : 'unavailable';
  return 'integrity';
}

export async function loadReplay(signal: AbortSignal): Promise<Replay> {
  const paths = ['/manifest.json', '/demo.json', '/pipeline_run.json'];
  const settled = await Promise.allSettled(paths.map(path => readBoundedBytes(path, signal, 1024 * 1024)));
  const rejected = settled.filter(item => item.status === 'rejected') as PromiseRejectedResult[];
  const failures = rejected.map(item => failureOf(item.reason));
  const message = String(rejected[0]?.reason?.message ?? 'artifact request failed');
  if (signal.aborted || failures.includes('timeout')) throw new ReplayError('timeout', 'the replay request did not answer within the 10 second limit');
  if (failures.includes('unavailable')) throw new ReplayError('unavailable', message);
  if (failures.includes('missing')) throw new ReplayError('missing', message);
  if (failures.length) throw new ReplayError('integrity', message);
  const [manifest, demo, run] = settled.map(item => (item as PromiseFulfilledResult<Uint8Array>).value);
  try {
    return await verifyReplay(manifest, demo, run);
  } catch {
    throw new ReplayError('integrity', 'integrity verification failed');
  }
}
