import { readBounded, RequestError } from './projection.ts';

/** Operational tone for a component or source. Healthy is separate from the four problem tones. */
export type Tone = 'healthy' | 'degraded' | 'failed' | 'inactive' | 'unknown';

export const TONE_WORD: Record<Tone, string> = {
  healthy: 'Healthy', degraded: 'Degraded', failed: 'Failed', inactive: 'Inactive', unknown: 'Unknown',
};
export const TONE_GLYPH: Record<Tone, string> = {
  healthy: '●', degraded: '▲', failed: '✕', inactive: '⏸', unknown: '?',
};

export type SourceOperation = {
  id: string;
  kind: string;
  label: string;
  state: string;
  tone: Tone;
  word: string;
  enabled: boolean;
  records: number;
  lastError: string | null;
  lastEventAt: string | null;
  stateUpdatedAt: string | null;
  lagMeasured: boolean;
  lagSeconds: number | null;
  configSummary: [string, string][];
  publish: PublishBatch | null;
};

export type PublishBatch = { digest: string; stage: string; startedAt: string | null; stuckSeconds: number | null; stalled: boolean; acknowledged: number; total: number; reason: string | null };
export type BatchListing = PublishBatch & { sourceId: string | null };

export type ProjectionLag = { measured: boolean; messages: number | null; reason: string | null; observedAt: string | null };

export type ComponentOperation = {
  id: string;
  label: string;
  tone: Tone;
  word: string;
  reason: string | null;
  checkedAt: string | null;
};

export type Diagnostic = { component: string; tone: Tone; reason: string; error: string | null };

export type Operations = {
  schema: 'livelens.ingest-control/1';
  generatedAt: string;
  dataMode: 'live' | 'replay' | 'idle';
  modeSource: 'explicit' | 'derived';
  sources: SourceOperation[];
  projection: ProjectionLag;
  batches: BatchListing[];
  components: ComponentOperation[];
  diagnostics: Diagnostic[];
  counts: Record<Tone, number>;
};

/** Lifecycle state to (tone, word). Connecting is degraded; paused and inactive are inactive. */
export function sourceState(state: string): { tone: Tone; word: string } {
  switch (state) {
    case 'running': return { tone: 'healthy', word: 'Running' };
    case 'connecting': return { tone: 'degraded', word: 'Connecting' };
    case 'failed': return { tone: 'failed', word: 'Failed' };
    case 'paused': return { tone: 'inactive', word: 'Paused' };
    case 'inactive': return { tone: 'inactive', word: 'Inactive' };
    default: return { tone: 'unknown', word: 'Unknown' };
  }
}

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid operations object');
  return value as Record<string, unknown>;
}
function str(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('Invalid operations text');
  return value;
}
function optionalText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  return str(value, max);
}
function instant(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = str(value, 40);
  if (!Number.isFinite(Date.parse(s))) throw new Error('Invalid operations timestamp');
  return s;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) throw new Error('Invalid operations count');
  return value;
}
function flag(value: unknown, what: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'boolean') throw new Error(`Invalid ${what} flag`);
  return value;
}

function sourceTone(lastError: string | null, state: string): { tone: Tone; word: string } {
  const mapped = sourceState(state);
  if (mapped.tone === 'healthy' && lastError) return { tone: 'degraded', word: 'Running with error' };
  return mapped;
}

function sortSummary(value: unknown): [string, string][] {
  const summary = value === undefined || value === null ? {} : obj(value);
  return Object.entries(summary).slice(0, 12).map(([k, v]) => [k, String(v).slice(0, 80)] as [string, string]);
}

export function parseOperations(ingestRaw: unknown, sourcesRaw: unknown): Operations {
  const ingest = obj(ingestRaw);
  const sourcesRoot = obj(sourcesRaw);
  if (ingest.schema !== 'livelens.ingest-control/1' || sourcesRoot.schema !== 'livelens.ingest-control/1') {
    throw new Error('Unexpected operations schema');
  }
  const dataMode = ingest.data_mode;
  if (dataMode !== 'live' && dataMode !== 'replay' && dataMode !== 'idle') throw new Error('Invalid data mode');
  const modeSource = ingest.data_mode_source === 'explicit' || ingest.data_mode_source === 'derived' ? ingest.data_mode_source : 'derived';
  const broker = obj(ingest.broker ?? {});
  const topic = obj(ingest.topic ?? {});
  const registry = obj(ingest.registry ?? {});
  const consumer = obj(ingest.consumer ?? {});
  const provisioning = obj(ingest.provisioning ?? {});
  const topicName = str(topic.name ?? 'livelens.bronze.raw.v1', 120);
  const topicPresent = flag(topic.present, 'topic') === true;

  const brokerReachable = flag(broker.reachable, 'broker');
  const brokerCheckedAt = instant(broker.checked_at);
  let brokerOp: ComponentOperation;
  if (brokerReachable === null) {
    brokerOp = { id: 'broker', label: 'Broker', tone: 'unknown', word: 'Not configured', reason: optionalText(broker.scope, 120), checkedAt: brokerCheckedAt };
  } else if (!brokerReachable) {
    brokerOp = { id: 'broker', label: 'Broker', tone: 'failed', word: 'Unreachable', reason: optionalText(broker.scope, 120), checkedAt: brokerCheckedAt };
  } else if (!topicPresent) {
    brokerOp = { id: 'broker', label: 'Broker', tone: 'degraded', word: 'Up, topic missing', reason: optionalText(broker.scope, 120), checkedAt: brokerCheckedAt };
  } else {
    brokerOp = { id: 'broker', label: 'Broker', tone: 'healthy', word: 'Reachable', reason: optionalText(broker.scope, 120), checkedAt: brokerCheckedAt };
  }

  const topicOp: ComponentOperation = topicPresent
    ? { id: 'topic', label: `Topic ${topicName}`, tone: 'healthy', word: 'Present', reason: null, checkedAt: brokerCheckedAt }
    : { id: 'topic', label: `Topic ${topicName}`, tone: brokerReachable === false ? 'unknown' : 'failed', word: brokerReachable === false ? 'Not checked' : 'Missing', reason: brokerReachable === false ? 'Broker unreachable' : null, checkedAt: brokerCheckedAt };

  const registryReachable = flag(registry.reachable, 'registry');
  const registryOp: ComponentOperation = registryReachable === null
    ? { id: 'registry', label: 'Schema registry', tone: 'unknown', word: 'Not configured', reason: 'LIVELENS_APICURIO_URL unset', checkedAt: instant(registry.checked_at) }
    : { id: 'registry', label: 'Schema registry', tone: registryReachable ? 'healthy' : 'failed', word: registryReachable ? 'Reachable' : 'Unreachable', reason: null, checkedAt: instant(registry.checked_at) };

  const consumerRunning = flag(consumer.running, 'consumer');
  const consumerOp: ComponentOperation = consumerRunning === null
    ? { id: 'consumer', label: 'Consumer', tone: 'unknown', word: 'Not measured', reason: optionalText(consumer.reason, 160), checkedAt: instant(consumer.last_heartbeat_at) }
    : { id: 'consumer', label: 'Consumer', tone: consumerRunning ? 'healthy' : 'failed', word: consumerRunning ? 'Running' : 'Not running', reason: optionalText(consumer.reason, 160), checkedAt: instant(consumer.last_heartbeat_at) };

  const apiOp: ComponentOperation = { id: 'api', label: 'API', tone: 'healthy', word: 'Answering', reason: 'GET /ingest/state answered this poll', checkedAt: instant(ingest.generated_at) };

  const registryReady = flag(provisioning.registry_ready, 'provisioning registry') === true;
  const topicReady = flag(provisioning.topic_ready, 'provisioning topic') === true;
  const provisionDetail = optionalText(provisioning.detail, 200);
  const provisioningOp: ComponentOperation = registryReady && topicReady
    ? { id: 'provisioning', label: 'Provisioning', tone: 'healthy', word: 'Ready', reason: provisionDetail, checkedAt: instant(ingest.generated_at) }
    : { id: 'provisioning', label: 'Provisioning', tone: 'degraded', word: 'Incomplete', reason: provisionDetail, checkedAt: instant(ingest.generated_at) };

  const components = [brokerOp, topicOp, registryOp, consumerOp, apiOp, provisioningOp];

  const projectionRaw = obj(ingest.projection ?? {});
  const projectionMeasured = flag(projectionRaw.measured, 'projection lag') === true;
  const projectionMessages = projectionMeasured && typeof projectionRaw.messages === 'number'
    && Number.isSafeInteger(projectionRaw.messages) && projectionRaw.messages >= 0
    ? projectionRaw.messages : null;
  const projection: ProjectionLag = {
    measured: projectionMeasured && projectionMessages !== null,
    messages: projectionMessages,
    reason: optionalText(projectionRaw.reason, 160),
    observedAt: instant(projectionRaw.observed_at),
  };

  const batches: BatchListing[] = Array.isArray(ingest.batches) ? ingest.batches.slice(0, 64).map((raw: unknown) => {
    const b = obj(raw);
    return {
      digest: typeof b.digest === 'string' ? b.digest.slice(0, 64) : '',
      sourceId: typeof b.source_id === 'string' ? b.source_id : null,
      stage: typeof b.stage === 'string' ? b.stage : 'unknown',
      startedAt: instant(b.started_at),
      stuckSeconds: typeof b.age_seconds === 'number' && Number.isFinite(b.age_seconds) ? b.age_seconds : null,
      stalled: b.stalled === true,
      acknowledged: typeof b.acknowledged === 'number' ? b.acknowledged : 0,
      total: typeof b.total === 'number' ? b.total : 0,
      reason: optionalText(b.reason, 200),
    };
  }) : [];

  if (!Array.isArray(sourcesRoot.sources) || sourcesRoot.sources.length > 64) throw new Error('Invalid source list');
  const lagById = new Map<string, number | null>();
  const publishById = new Map<string, unknown>();
  if (Array.isArray(ingest.sources)) {
    for (const raw of ingest.sources.slice(0, 64)) {
      const item = obj(raw);
      const id = str(item.id, 80);
      const lag = item.lag === null || item.lag === undefined ? null : (typeof item.lag === 'number' && Number.isFinite(item.lag) && item.lag >= 0 ? item.lag : null);
      lagById.set(id, lag);
      if (item.publish !== undefined && item.publish !== null) publishById.set(id, item.publish);
    }
  }
  const sources: SourceOperation[] = sourcesRoot.sources.map((raw: unknown) => {
    const item = obj(raw);
    const id = str(item.id, 80);
    const kind = str(item.kind, 60);
    const state = str(item.state, 20);
    const lastError = optionalText(item.last_error, 500);
    const mapped = sourceTone(lastError, state);
    const lag = lagById.get(id) ?? null;
    let publish: PublishBatch | null = null;
    const publishRaw = publishById.get(id);
    if (publishRaw && typeof publishRaw === 'object') {
      const p = publishRaw as Record<string, unknown>;
      publish = {
        digest: typeof p.digest === 'string' ? p.digest.slice(0, 64) : '',
        stage: typeof p.stage === 'string' ? p.stage : 'unknown',
        startedAt: instant(p.started_at),
        stuckSeconds: typeof p.stuck_seconds === 'number' && Number.isFinite(p.stuck_seconds) ? p.stuck_seconds : null,
        stalled: p.stalled === true,
        acknowledged: typeof p.acknowledged === 'number' ? p.acknowledged : 0,
        total: typeof p.total === 'number' ? p.total : 0,
        reason: optionalText(p.reason, 200),
      };
    }
    return {
      id,
      kind,
      label: kind.replaceAll('_', ' ').replaceAll('.', ' · '),
      state,
      tone: mapped.tone,
      word: mapped.word,
      enabled: flag(item.enabled, 'enabled') !== false,
      records: count(item.records_ingested ?? 0),
      lastError,
      lastEventAt: instant(item.last_event_at),
      stateUpdatedAt: instant(item.updated_at),
      lagMeasured: lag !== null,
      lagSeconds: lag,
      configSummary: sortSummary(item.config_summary),
      publish,
    };
  });

  const diagnostics: Diagnostic[] = [];
  for (const component of components) {
    if (component.tone === 'failed' || component.tone === 'degraded') {
      diagnostics.push({ component: component.label, tone: component.tone, reason: [component.word, component.reason].filter(Boolean).join(' · '), error: null });
    }
  }
  for (const source of sources) {
    if (source.lastError) {
      diagnostics.push({ component: source.label, tone: source.tone === 'healthy' ? 'degraded' : source.tone, reason: `${source.word} · last error recorded by the server`, error: source.lastError });
    }
  }

  const counts: Record<Tone, number> = { healthy: 0, degraded: 0, failed: 0, inactive: 0, unknown: 0 };
  for (const source of sources) counts[source.tone] += 1;

  return {
    schema: 'livelens.ingest-control/1',
    generatedAt: instant(ingest.generated_at) ?? '',
    dataMode,
    modeSource,
    sources,
    projection,
    batches,
    components,
    diagnostics,
    counts,
  };
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Reconnect is the authorised control-plane cycle: disconnect (stop) then start (spawn). */
export async function reconnectSource(id: string, signal?: AbortSignal): Promise<void> {
  if (!SAFE_ID.test(id)) throw new Error('Refusing an unsafe source id');
  for (const action of ['disconnect', 'start'] as const) {
    const response = await fetch(`/api/sources/${encodeURIComponent(id)}/${action}`, { method: 'POST', signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new RequestError(response.status, `Source ${action} failed (${response.status})`);
  }
}

export async function loadOperations(signal: AbortSignal): Promise<Operations> {
  const [ingest, sources] = await Promise.all([readBounded('/api/ingest/state', signal), readBounded('/api/sources', signal)]);
  return parseOperations(ingest, sources);
}

/** Abandon a legacy publish batch that has no owning source by its digest. */
export async function abandonBatch(digest: string, signal?: AbortSignal): Promise<void> {
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('Refusing an unsafe batch digest');
  const response = await fetch(`/api/publish/${digest}/abandon`, { method: 'POST', signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new RequestError(response.status, `Abandon failed (${response.status})`);
}
