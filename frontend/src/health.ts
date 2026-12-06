import { readBounded } from './projection.ts';

export type HealthStatus = 'green' | 'amber' | 'red' | 'grey';
export type Component = {
  id: string;
  kind: string;
  status: HealthStatus;
  basis: 'probe' | 'recorded';
  observedAt: string | null;
  freshnessDeadline: string | null;
  check: { result: string; reason: string | null };
  impact: { affected: string[]; reason: string | null };
  metrics: [string, string][];
  evidenceRef: string | null;
};
export type Edge = { from: string; to: string; kind: 'data' | 'control'; label: string | null };
export type Snapshot = {
  schema: 'livelens.health/1';
  mode: string;
  generatedAt: string;
  overall: { status: HealthStatus; counts: Record<HealthStatus, number> };
  components: Component[];
  nodes: { id: string; kind: string; status: HealthStatus }[];
  edges: Edge[];
  limits: Record<string, string>;
};

const KIND_LABELS: Record<string, string> = {
  broker: 'Message broker', topic: 'Kafka topic', projection: 'Stored projection',
  dependency: 'Shared dependency', service: 'Service', client: 'Client', source: 'Data source',
};

/** Human wording for a technical component kind; the raw kind stays available in diagnostics. */
export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replaceAll('_', ' ');
}

const STATUSES: HealthStatus[] = ['green', 'amber', 'red', 'grey'];
const MAX_COMPONENTS = 64;

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid snapshot object');
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 160): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('Invalid snapshot text');
  return value;
}
function instant(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = text(value, 40);
  if (!Number.isFinite(Date.parse(s))) throw new Error('Invalid snapshot timestamp');
  return s;
}
function status(value: unknown): HealthStatus {
  if (typeof value !== 'string' || !STATUSES.includes(value as HealthStatus)) throw new Error('Invalid snapshot status');
  return value as HealthStatus;
}

export function parseSnapshot(value: unknown): Snapshot {
  const root = obj(value);
  if (root.schema !== 'livelens.health/1') throw new Error('Unexpected snapshot schema');
  const overall = obj(root.overall);
  const counts = obj(overall.counts);
  const count = (key: HealthStatus) => {
    const n = counts[key];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new Error('Invalid counts');
    return n;
  };
  if (!Array.isArray(root.components) || root.components.length > MAX_COMPONENTS) throw new Error('Invalid component list');
  const components: Component[] = root.components.map((raw: unknown) => {
    const c = obj(raw);
    const check = obj(c.check);
    const impact = obj(c.dependency_impact ?? { affected: [], reason: null });
    const metrics = obj(c.metrics ?? {});
    if (!Array.isArray(impact.affected) || impact.affected.length > MAX_COMPONENTS) throw new Error('Invalid impact');
    if (Object.keys(metrics).length > 24) throw new Error('Invalid metrics');
    return {
      id: text(c.id, 80),
      kind: text(c.kind, 40),
      status: status(c.status),
      basis: c.basis === 'recorded' ? 'recorded' : 'probe',
      observedAt: instant(c.observed_at),
      freshnessDeadline: instant(c.freshness_deadline),
      check: { result: text(check.result, 20), reason: check.reason === null || check.reason === undefined ? null : text(check.reason, 160) },
      impact: { affected: impact.affected.map((a: unknown) => text(a, 80)), reason: impact.reason === null || impact.reason === undefined ? null : text(impact.reason, 160) },
      metrics: Object.entries(metrics).map(([k, v]) => [k, String(v).slice(0, 60)] as [string, string]),
      evidenceRef: c.evidence_ref === null || c.evidence_ref === undefined ? null : text(c.evidence_ref, 120),
    };
  });
  const topology = root.topology === undefined ? {} : obj(root.topology);
  if (!Array.isArray(topology.edges) || topology.edges.length > MAX_COMPONENTS * 4) throw new Error('Invalid edge list');
  const edges: Edge[] = topology.edges.map((raw: unknown) => {
    const e = obj(raw);
    if (e.kind !== 'data' && e.kind !== 'control') throw new Error('Invalid edge kind');
    return { from: text(e.from, 80), to: text(e.to, 80), kind: e.kind, label: e.label === null || e.label === undefined ? null : text(e.label, 80) };
  });
  if (!Array.isArray(topology.nodes) || topology.nodes.length > MAX_COMPONENTS) throw new Error('Invalid node list');
  const nodes = topology.nodes.map((raw: unknown) => {
    const n = obj(raw);
    return { id: text(n.id, 80), kind: text(n.kind, 40), status: status(n.status) };
  });
  const known = new Set(components.map(c => c.id));
  if (edges.some(e => !known.has(e.from) || !known.has(e.to))) throw new Error('Edge references an unknown component');
  const limitsRaw = obj(root.limits ?? {});
  const limits = Object.fromEntries(Object.entries(limitsRaw).slice(0, 10).map(([k, v]) => [k, String(v).slice(0, 400)]));
  return {
    schema: 'livelens.health/1',
    mode: text(root.mode, 20),
    generatedAt: instant(root.generated_at) ?? '',
    overall: { status: status(overall.status), counts: { green: count('green'), amber: count('amber'), red: count('red'), grey: count('grey') } },
    components,
    nodes,
    edges,
    limits,
  };
}

export async function loadSnapshot(signal: AbortSignal): Promise<Snapshot> {
  return parseSnapshot(await readBounded('/api/health/snapshot', signal));
}
