/**
 * Data-source workspace: the ingestion-control contract (livelens.ingest-control/1),
 * bounded parsers, request builders and the view model the workspace renders.
 * No DOM here, so the unit tests can exercise every control's request and every
 * rendered state.
 *
 * Endpoints (docs/INGESTION_CONTROL_CONTRACT.md, GNAR-25):
 *   GET /sources, POST /sources, PATCH /sources/{id}
 *   POST /sources/{id}/validate|preview|start|pause|resume|disconnect
 *   DELETE /sources/{id}?purge_data=false, POST /uploads/csv, GET /ingest/state
 */

export type SourceState = 'inactive' | 'connecting' | 'running' | 'paused' | 'failed' | 'unknown';
export type AdapterKind = 'wikimedia.recentchange' | 'usgs.earthquake.summary' | 'upload.csv';
export type SourceConfig = Record<string, string | number | boolean | null>;
export type Source = {
  id: string;
  adapter: AdapterKind;
  name: string;
  state: SourceState;
  lastError: string | null;
  recordsIngested: number | null;
  lastEventAt: string | null;
  config: SourceConfig;
};
export type SourcesData = { sources: Source[]; adapters: AdapterKind[] };
export type ValidateResult = { ok: boolean; detail: string; samples: SourceConfig[] };
export type PreviewResult = { ok: boolean; detail: string; records: SourceConfig[] };
export type ControlAction = 'start' | 'pause' | 'resume' | 'disconnect';

export const DEFAULT_BASE = '/api';
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_DETAIL = 240;

const STATES: SourceState[] = ['inactive', 'connecting', 'running', 'paused', 'failed', 'unknown'];
const ADAPTER_KINDS: AdapterKind[] = ['wikimedia.recentchange', 'usgs.earthquake.summary', 'upload.csv'];

export const ADAPTERS: { kind: AdapterKind; label: string; help: string }[] = [
  { kind: 'wikimedia.recentchange', label: 'Wikimedia SSE', help: 'Server-sent events from a Wikimedia recent-changes stream. A single-line User-Agent is required.' },
  { kind: 'usgs.earthquake.summary', label: 'USGS polling', help: 'Polls the USGS earthquake GeoJSON feed; one upstream request per interval, at least 60 s.' },
  { kind: 'upload.csv', label: 'CSV upload', help: 'Upload a bounded CSV file; the server spools it and creates an upload.csv source.' },
];

export const adapterLabel = (kind: AdapterKind) => ADAPTERS.find(a => a.kind === kind)?.label ?? kind;

function bounded(value: unknown, max = MAX_DETAIL): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Like bounded, but keeps line breaks so the UI can show the full adapter tail. */
function errorTail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\r\n?/g, '\n').trim();
  if (!clean) return null;
  return clean.length > 1000 ? `${clean.slice(0, 999)}…` : clean;
}

function config(value: unknown): SourceConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: SourceConfig = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(out).length >= 24) break;
    const k = bounded(key, 60);
    if (!k) continue;
    if (typeof raw === 'string') out[k] = raw.slice(0, 500);
    else if (typeof raw === 'number' && Number.isFinite(raw)) out[k] = raw;
    else if (typeof raw === 'boolean' || raw === null) out[k] = raw;
  }
  return out;
}

export function parseSource(raw: unknown): Source {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid source record');
  const item = raw as Record<string, unknown>;
  const id = bounded(item.id, 120);
  if (!id) throw new Error('Source record has no id');
  const adapter = ADAPTER_KINDS.includes(item.kind as AdapterKind) ? (item.kind as AdapterKind) : 'upload.csv';
  const rawState = item.state === 'idle' ? 'inactive' : item.state;
  const state = STATES.includes(rawState as SourceState) ? (rawState as SourceState) : 'unknown';
  const records = item.records_ingested ?? item.recordsIngested;
  const lastEvent = bounded(item.last_event_at ?? item.lastEventAt, 40);
  const cfg = config(item.config_summary ?? item.config ?? item.settings);
  const label = bounded(item.name, 120) ?? adapterLabel(adapter);
  return {
    id,
    adapter,
    name: typeof cfg.endpoint === 'string' && cfg.endpoint.length <= 120 ? `${label} · ${cfg.endpoint.replace(/^https?:\/\//, '').split('/')[0]}` : label,
    state,
    lastError: errorTail(item.last_error ?? item.lastError),
    recordsIngested: typeof records === 'number' && Number.isSafeInteger(records) && records >= 0 ? records : null,
    lastEventAt: lastEvent && Number.isFinite(Date.parse(lastEvent)) ? lastEvent : null,
    config: cfg,
  };
}

function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    for (const key of ['sources', 'items', 'records']) if (Array.isArray(item[key])) return item[key] as unknown[];
  }
  throw new Error('Response is not a source list');
}

export function parseSources(value: unknown): SourcesData {
  if (Array.isArray(value)) return { sources: value.map(parseSource), adapters: ADAPTER_KINDS };
  if (!value || typeof value !== 'object') throw new Error('Invalid /sources response');
  const root = value as Record<string, unknown>;
  const rawAdapters = Array.isArray(root.adapters) ? root.adapters : Array.isArray(root.supported_adapters) ? root.supported_adapters : null;
  const adapters = rawAdapters ? rawAdapters.filter((a): a is AdapterKind => ADAPTER_KINDS.includes(a as AdapterKind)) : ADAPTER_KINDS;
  return { sources: list(value).map(parseSource), adapters };
}

export function parseValidate(value: unknown): ValidateResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid validation response');
  const root = value as Record<string, unknown>;
  const ok = root.ok === true || root.valid === true || root.status === 'ok';
  const detail = bounded(root.detail ?? root.message ?? root.error) ?? (ok ? 'Validation succeeded.' : 'Validation failed.');
  const samples = Array.isArray(root.samples) ? root.samples.map(config) : [];
  return { ok, detail, samples };
}

export function parsePreview(value: unknown): PreviewResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid preview response');
  const root = value as Record<string, unknown>;
  const raw = Array.isArray(root.records) ? root.records : Array.isArray(root.samples) ? root.samples : Array.isArray(root.preview) ? root.preview : [];
  const ok = root.ok !== false;
  return { ok, detail: bounded(root.detail ?? root.message) ?? (ok ? '' : 'Preview failed.'), records: raw.slice(0, 5).map(config) };
}

export function parseControl(value: unknown): Source | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  const candidate = root.source && typeof root.source === 'object' ? root.source : root;
  try { return parseSource(candidate); } catch { return null; }
}

export type ProjectionLag = { messages: number | null; reason: string | null; observedAt: string | null };
export type PublishState = { digest: string; stage: string; startedAt: string | null; stuckSeconds: number | null; stalled: boolean; acknowledged: number; total: number; reason: string | null };
export type IngestStateView = { sources: Source[]; projection: ProjectionLag; publish: Record<string, PublishState> };

export function parseIngestState(value: unknown): IngestStateView {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid /ingest/state response');
  const root = value as Record<string, unknown>;
  if (!Array.isArray(root.sources)) throw new Error('Invalid /ingest/state response');
  const raw = root.projection && typeof root.projection === 'object' && !Array.isArray(root.projection)
    ? root.projection as Record<string, unknown> : {};
  const measured = raw.measured === true;
  const messages = measured && typeof raw.messages === 'number' && Number.isSafeInteger(raw.messages) && raw.messages >= 0
    ? raw.messages : null;
  const reason = typeof raw.reason === 'string' ? bounded(raw.reason) : null;
  const observedAt = typeof raw.observed_at === 'string' && Number.isFinite(Date.parse(raw.observed_at)) ? raw.observed_at : null;
  const publish: Record<string, PublishState> = {};
  for (const raw of root.sources) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : null;
    const p = item.publish;
    if (!id || !p || typeof p !== 'object') continue;
    const x = p as Record<string, unknown>;
    publish[id] = {
      digest: typeof x.digest === 'string' ? x.digest.slice(0, 64) : '',
      stage: typeof x.stage === 'string' ? x.stage : 'unknown',
      startedAt: typeof x.started_at === 'string' ? x.started_at : null,
      stuckSeconds: typeof x.stuck_seconds === 'number' && Number.isFinite(x.stuck_seconds) ? x.stuck_seconds : null,
      stalled: x.stalled === true,
      acknowledged: typeof x.acknowledged === 'number' ? x.acknowledged : 0,
      total: typeof x.total === 'number' ? x.total : 0,
      reason: typeof x.reason === 'string' ? bounded(x.reason) : null,
    };
  }
  return {
    sources: root.sources.map(parseSource),
    projection: { messages, reason, observedAt },
    publish,
  };
}

export class SourceApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'SourceApiError';
    this.status = status;
    this.detail = detail;
  }
}

export function sourcePath(id: string): string {
  return `/sources/${encodeURIComponent(id)}`;
}

export function removePath(id: string, purgeData: boolean): string {
  return `${sourcePath(id)}?purge_data=${purgeData ? 'true' : 'false'}`;
}

export function uploadForm(file: File): FormData {
  const form = new FormData();
  form.append('file', file);
  return form;
}

export function validateUpload(file: Pick<File, 'name' | 'size' | 'type'>): string | null {
  if (file.size === 0) return 'The selected file is empty. Choose a CSV file with a header row and at least one record.';
  if (file.size > MAX_UPLOAD_BYTES) return `The file is ${(file.size / 1024 / 1024).toFixed(1)} MiB; the upload limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB.`;
  if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv' && file.type !== 'application/vnd.ms-excel') {
    return 'Only .csv files are accepted. Convert the file to CSV and try again.';
  }
  return null;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type Progress = (loaded: number, total: number) => void;

async function readDetail(response: Response): Promise<string> {
  let body = '';
  try { body = (await response.text()).slice(0, 2000); } catch { /* empty */ }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const error = parsed.error && typeof parsed.error === 'object' ? parsed.error as Record<string, unknown> : null;
    return bounded(error?.detail ?? parsed.detail ?? parsed.message ?? parsed.error) ?? `HTTP ${response.status}`;
  } catch {
    return bounded(body) ?? `HTTP ${response.status}`;
  }
}

function parseCreated(value: unknown): Source | null {
  if (!value || typeof value !== 'object') return null;
  const root = value as Record<string, unknown>;
  const candidate = root.source && typeof root.source === 'object' ? root.source : root.sources && Array.isArray(root.sources) ? root.sources[0] : root;
  try { return parseSource(candidate); } catch { return null; }
}

export function createSourcesApi(fetchImpl: FetchLike = fetch, base = DEFAULT_BASE) {
  async function json<T>(path: string, init: RequestInit, parse: (value: unknown) => T): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, { ...init, cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers ?? {}) } });
    } catch {
      throw new SourceApiError(0, 'The API is unreachable. Check that the local API is running, then retry.');
    }
    if (!response.ok) throw new SourceApiError(response.status, await readDetail(response));
    const raw = await response.text();
    if (!raw.trim()) return parse(null);
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new SourceApiError(response.status, 'The API returned a response that is not JSON.'); }
    return parse(value);
  }

  return {
    list: () => json('/sources', { method: 'GET' }, parseSources),
    create: (input: { adapter: AdapterKind; config: SourceConfig }) =>
      json('/sources', { method: 'POST', body: JSON.stringify({ kind: input.adapter, config: input.config, enabled: true }) }, value => {
        const source = parseCreated(value);
        if (!source) throw new SourceApiError(201, 'The API accepted the request but returned no source record.');
        return source;
      }),
    update: (id: string, config: SourceConfig) =>
      json(sourcePath(id), { method: 'PATCH', body: JSON.stringify({ config }) }, value => parseCreated(value) ?? null),
    validate: (id: string) => json(`${sourcePath(id)}/validate`, { method: 'POST', body: '{}' }, parseValidate),
    preview: (id: string) => json(`${sourcePath(id)}/preview`, { method: 'POST', body: '{}' }, parsePreview),
    control: (id: string, action: ControlAction) => json(`${sourcePath(id)}/${action}`, { method: 'POST', body: '{}' }, parseControl),
    ingestState: () => json('/ingest/state', { method: 'GET' }, parseIngestState),
    recoverPublish: (id: string, action: 'retry' | 'abandon') => json(`${sourcePath(id)}/publish/${action}`, { method: 'POST', body: '{}' }, parseControl),
    remove: (id: string, purgeData = false) =>
      json(removePath(id, purgeData), { method: 'DELETE' }, () => true),
    uploadCsv: (file: File, onProgress?: Progress) => new Promise<Source>(async (resolve, reject) => {
      const problem = validateUpload(file);
      if (problem) { reject(new SourceApiError(0, problem)); return; }
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${base}/uploads/csv`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = event => { if (onProgress && event.lengthComputable) onProgress(event.loaded, event.total); };
      xhr.onerror = () => reject(new SourceApiError(0, 'The upload failed because the API is unreachable. Retry when the API is up.'));
      xhr.onload = () => {
        const responseText = xhr.responseText.slice(0, 4000);
        if (xhr.status < 200 || xhr.status >= 300) {
          let detail = responseText;
          try {
            const parsed = JSON.parse(responseText) as Record<string, unknown>;
            const error = parsed.error && typeof parsed.error === 'object' ? parsed.error as Record<string, unknown> : null;
            detail = bounded(error?.detail ?? parsed.detail ?? parsed.message ?? parsed.error) ?? '';
          } catch { /* empty */ }
          reject(new SourceApiError(xhr.status, bounded(detail) ?? `Upload rejected with HTTP ${xhr.status}.`));
          return;
        }
        let value: unknown;
        try { value = JSON.parse(responseText); } catch { reject(new SourceApiError(xhr.status, 'The upload response is not JSON.')); return; }
        const source = parseCreated(value);
        if (!source) reject(new SourceApiError(xhr.status, 'The upload succeeded but returned no source record.'));
        else resolve(source);
      };
      xhr.send(uploadForm(file));
    }),
  };
}

export type SourcesApi = ReturnType<typeof createSourcesApi>;

/* ---- rendering model ---- */

export type Tone = 'healthy' | 'failed' | 'degraded' | 'unknown';
export type ActionKey = 'validate' | 'preview' | 'start' | 'pause' | 'resume' | 'edit' | 'disconnect' | 'remove';
export type Action = { key: ActionKey; label: string };

const STATE_WORDS: Record<SourceState, { word: string; tone: Tone }> = {
  inactive: { word: 'Inactive', tone: 'unknown' },
  connecting: { word: 'Connecting', tone: 'degraded' },
  running: { word: 'Running', tone: 'healthy' },
  paused: { word: 'Paused', tone: 'unknown' },
  failed: { word: 'Failed', tone: 'failed' },
  unknown: { word: 'Unknown', tone: 'unknown' },
};

export function stateView(source: Source): { word: string; tone: Tone; reason: string } {
  const base = STATE_WORDS[source.state] ?? STATE_WORDS.unknown;
  const reason = source.lastError
    ?? (source.state === 'running' ? 'Streaming confirmed by the API.'
      : source.state === 'paused' ? 'Paused by the API; no records are being accepted.'
      : source.state === 'inactive' ? 'Configured; the adapter process is not running.'
      : source.state === 'connecting' ? 'Adapter started; no successful upstream cycle reported yet.'
      : 'The API has not reported a reason.');
  return { word: base.word, tone: base.tone, reason };
}

/** Only the actions valid for the current lifecycle state are returned; each does one real thing. */
export function sourceActions(source: Source): Action[] {
  const s = source.state;
  const actions: Action[] = [
    { key: 'validate', label: 'Validate' },
    { key: 'preview', label: 'Preview' },
  ];
  if (s === 'inactive' || s === 'failed' || s === 'unknown') actions.push({ key: 'start', label: 'Start' });
  if (s === 'running') actions.push({ key: 'pause', label: 'Pause' });
  if (s === 'paused') actions.push({ key: 'resume', label: 'Resume' });
  if (s === 'running' || s === 'paused' || s === 'connecting') actions.push({ key: 'disconnect', label: 'Disconnect' });
  actions.push({ key: 'edit', label: 'Edit' }, { key: 'remove', label: 'Remove configuration' });
  return actions;
}

/** The row's accessible summary: state is a word, a tone and the server's reason. */
export function sourceRowSummary(source: Source): string {
  const state = stateView(source);
  const count = source.recordsIngested === null ? 'record count unknown' : `${source.recordsIngested} records ingested`;
  const seen = source.lastEventAt === null ? 'no event time reported' : `last event ${source.lastEventAt}`;
  return `${source.name}: ${state.word}. ${state.reason} ${count}; ${seen}.`;
}

export function removalCopy(purgeData: boolean): { title: string; body: string; confirm: string } {
  if (purgeData) {
    return {
      title: 'Remove configuration and delete data',
      body: 'This removes the source configuration and permanently deletes the adapter\'s own spool/scratch data. Stored Bronze and projection records are out of scope and are not purged. This cannot be undone.',
      confirm: 'Remove and delete data',
    };
  }
  return {
    title: 'Remove configuration',
    body: 'This removes the source configuration only. Records this source already ingested stay in the pipeline. Deleting data is a separate, irreversible choice and is off by default.',
    confirm: 'Remove configuration',
  };
}

export function errorView(status: number, detail: string): { kind: 'unavailable' | 'permission' | 'validation' | 'other'; message: string; retry: boolean } {
  const text = bounded(detail) ?? 'The request failed without a detail.';
  if (status === 0) return { kind: 'unavailable', message: text, retry: true };
  if (status === 401 || status === 403) return { kind: 'permission', message: `Not permitted: ${text}`, retry: true };
  if (status === 404 || status === 405) return { kind: 'unavailable', message: `The control route or source was not found (${text}). Refresh and retry.`, retry: true };
  if (status === 400 || status === 409 || status === 413 || status === 415 || status === 422) return { kind: 'validation', message: `Rejected: ${text}`, retry: true };
  return { kind: 'other', message: text, retry: true };
}

export function formatCount(value: number | null): string {
  return value === null ? '—' : value.toLocaleString();
}

export function formatTime(value: string | null): string {
  return value === null ? '—' : value;
}
