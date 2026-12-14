/**
 * Deterministic architecture feasibility checker.
 *
 * Pure: no React, no DOM, no network. The rule set is data (JSON). Each rule states
 * when it applies and what relationship makes it fire; this module evaluates that
 * relationship against a design and a small set of derived values, and never invents
 * a number an input did not provide.
 */

export type Workload = 'streaming' | 'micro_batch' | 'bounded_batch' | 'unspecified';
export type SourceType = 'push_stream' | 'polling_api' | 'static_file' | 'database_cdc' | 'unspecified';
export type Latency = 'realtime' | 'near_realtime' | 'batch' | 'unspecified';
export type Engine = 'python_consumer' | 'spark' | 'none' | 'unspecified';
export type Buffering = 'kafka' | 'file' | 'in_memory' | 'none' | 'unspecified';
export type ErrorHandling = 'quarantine' | 'fail_fast' | 'drop' | 'unspecified';
export type Storage = 'parquet' | 'sqlite' | 'object_store' | 'none' | 'unspecified';
export type TimeSemantics = 'event_time' | 'processing_time' | 'unspecified';
export type LateEventPolicy = 'drop' | 'reprocess' | 'side_output' | 'none' | 'unspecified';
export type IdentityStrategy = 'deterministic_key' | 'none' | 'unspecified';
export type Delivery = 'at_most_once' | 'at_least_once' | 'exactly_once' | 'unspecified';

export type Design = {
  name: string;
  sourceType: SourceType;
  workload: Workload;
  eventRate: number | null;
  eventBytes: number | null;
  latency: Latency;
  retentionDays: number | null;
  engine: Engine;
  buffering: Buffering;
  schemaValidation: boolean | null;
  deduplication: boolean | null;
  checkpointing: boolean | null;
  errorHandling: ErrorHandling;
  storage: Storage;
  timeSemantics: TimeSemantics;
  lateEventPolicy: LateEventPolicy;
  identityStrategy: IdentityStrategy;
  deliveryGuarantee: Delivery;
  processingIdempotent: boolean | null;
  sinkTransactional: boolean | null;
  brokerRetentionGb: number | null;
};

export type Severity = 'error' | 'warning' | 'recommendation' | 'info';
export type Status = Severity | 'passed' | 'insufficient_information' | 'not_applicable';

export type Condition =
  | { field: string; op: string; value?: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export type Rule = {
  id: string;
  title: string;
  severity: Severity;
  appliesWhen: Condition;
  trigger: Condition;
  finding: string;
  explanation: string;
  assumptions: string[];
  correction: string;
  reference: string;
  uses: string[];
};

export type RuleDoc = { version: string; title: string; updated: string; thresholds: Record<string, number>; rules: Rule[] };

export type UsedValue = { key: string; label: string; display: string };

export type RuleHit = {
  id: string;
  title: string;
  severity: Severity;
  status: Status;
  finding: string;
  explanation: string;
  assumptions: string[];
  correction: string;
  reference: string;
  used: UsedValue[];
};

export type Estimate = { label: string; value: string; arithmetic: string };
export type Report = {
  version: string;
  findings: RuleHit[];
  counts: Record<Status, number>;
  suitable: string[];
  needsAttention: string[];
  couldFail: string[];
  improvements: string[];
  backendAssumptions: string[];
  estimates: Estimate[];
  limitations: string[];
};

const UNKNOWN = 'unspecified';

function known(value: unknown): boolean {
  return value !== null && value !== undefined && value !== UNKNOWN;
}

export function humanize(key: string): string {
  const labels: Record<string, string> = {
    sourceType: 'Source type', workload: 'Workload', eventRate: 'Event rate (events/s)',
    eventBytes: 'Average event size (bytes)', latency: 'Latency requirement',
    retentionDays: 'Retention requirement (days)', engine: 'Processing engine',
    buffering: 'Buffering strategy', schemaValidation: 'Schema validation',
    deduplication: 'Deduplication', checkpointing: 'Checkpointing',
    errorHandling: 'Error handling', storage: 'Storage and serving',
    timeSemantics: 'Time semantics', lateEventPolicy: 'Late-event policy',
    identityStrategy: 'Identity strategy', deliveryGuarantee: 'Delivery guarantee',
    processingIdempotent: 'Processing idempotent (evidence)', sinkTransactional: 'Sink transactional (evidence)',
    brokerRetentionGb: 'Broker retention capacity (GB)',
    'derived.bytesPerSecond': 'Derived throughput (bytes/s)',
    'derived.bytesPerDay': 'Derived volume (bytes/day)',
    'derived.retainedBytes': 'Derived retained volume (bytes)',
    'derived.brokerCapacityBytes': 'Broker capacity (bytes)',
    'derived.retainedOverCapacityRatio': 'Retained / capacity ratio',
    'derived.sparkJustified': 'Spark justified by volume',
    'derived.highRate': 'High rate (≥ threshold)',
    'derived.sourceVolatile': 'Source can change shape',
  };
  if (labels[key]) return labels[key];
  return key.replace(/^derived\./, '').replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(2)} ${units[unit]}`;
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return 'not provided';
  if (value === UNKNOWN) return 'not specified';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value);
}

/** Derived values the rules can reference. Null means "not computable from inputs". */
export type Context = Record<string, unknown> & { derived: Record<string, unknown> };

export function derive(design: Design, thresholds: Record<string, number>): Context {
  const highRateThreshold = thresholds.highRateEventsPerSecond ?? 500;
  const sparkBytes = thresholds.sparkMinBytesPerSecond ?? 5_000_000;
  const sparkEvents = thresholds.sparkMinEventsPerSecond ?? 2000;

  const rateKnown = typeof design.eventRate === 'number' && Number.isFinite(design.eventRate);
  const sizeKnown = typeof design.eventBytes === 'number' && Number.isFinite(design.eventBytes);
  const retentionKnown = typeof design.retentionDays === 'number' && Number.isFinite(design.retentionDays);
  const capacityKnown = typeof design.brokerRetentionGb === 'number' && Number.isFinite(design.brokerRetentionGb);

  const bytesPerSecond = rateKnown && sizeKnown ? (design.eventRate as number) * (design.eventBytes as number) : null;
  const bytesPerDay = bytesPerSecond !== null ? bytesPerSecond * 86400 : null;
  const retainedBytes = bytesPerDay !== null && retentionKnown ? bytesPerDay * (design.retentionDays as number) : null;
  const brokerCapacityBytes = capacityKnown ? (design.brokerRetentionGb as number) * 1_000_000_000 : null;
  const retainedOverCapacityRatio = retainedBytes !== null && brokerCapacityBytes !== null && brokerCapacityBytes > 0
    ? retainedBytes / brokerCapacityBytes : null;

  let sparkJustified: boolean | null = null;
  if (rateKnown || bytesPerSecond !== null) {
    const byRate = rateKnown ? (design.eventRate as number) >= sparkEvents : null;
    const byBytes = bytesPerSecond !== null ? bytesPerSecond >= sparkBytes : null;
    if (byRate === true || byBytes === true) sparkJustified = true;
    else if (byRate === false && byBytes === false) sparkJustified = false;
    else if (byRate === false && byBytes === null) sparkJustified = false;
    else if (byRate === null && byBytes === false) sparkJustified = false;
  }

  return {
    ...design,
    derived: {
      bytesPerSecond,
      bytesPerDay,
      retainedBytes,
      brokerCapacityBytes,
      retainedOverCapacityRatio,
      sparkJustified,
      highRate: rateKnown ? (design.eventRate as number) >= highRateThreshold : null,
      sourceVolatile: design.sourceType === UNKNOWN
        ? null
        : ['push_stream', 'polling_api', 'database_cdc'].includes(design.sourceType),
    },
  };
}

function readField(context: Context, path: string): unknown {
  return path.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object') return (node as Record<string, unknown>)[part];
    return undefined;
  }, context);
}

type Tri = true | false | 'unknown';

function evalLeaf(cond: { field: string; op: string; value?: unknown }, context: Context): Tri {
  const field = readField(context, cond.field);
  const value = cond.value;
  switch (cond.op) {
    case 'is_true': return field === true ? true : field === false ? false : 'unknown';
    case 'is_false': return field === false ? true : field === true ? false : 'unknown';
    case 'is_null': return !known(field);
    case 'not_null': return known(field);
    case 'eq': return !known(field) ? 'unknown' : field === value;
    case 'ne': return !known(field) ? 'unknown' : field !== value;
    case 'in': return !known(field) ? 'unknown' : (value as unknown[]).includes(field);
    case 'nin': return !known(field) ? 'unknown' : !(value as unknown[]).includes(field);
    case 'gt': return typeof field !== 'number' ? 'unknown' : field > (value as number);
    case 'gte': return typeof field !== 'number' ? 'unknown' : field >= (value as number);
    case 'lt': return typeof field !== 'number' ? 'unknown' : field < (value as number);
    case 'lte': return typeof field !== 'number' ? 'unknown' : field <= (value as number);
    default: return 'unknown';
  }
}

export function evaluateCondition(cond: Condition, context: Context): Tri {
  if ('all' in cond) {
    let unknown = false;
    for (const child of cond.all) {
      const result = evaluateCondition(child, context);
      if (result === false) return false;
      if (result === 'unknown') unknown = true;
    }
    return unknown ? 'unknown' : true;
  }
  if ('any' in cond) {
    let unknown = false;
    for (const child of cond.any) {
      const result = evaluateCondition(child, context);
      if (result === true) return true;
      if (result === 'unknown') unknown = true;
    }
    return unknown ? 'unknown' : false;
  }
  if ('not' in cond) {
    const result = evaluateCondition(cond.not, context);
    return result === 'unknown' ? 'unknown' : !result;
  }
  return evalLeaf(cond as { field: string; op: string; value?: unknown }, context);
}

function statusFor(rule: Rule, context: Context): Status {
  const applies = evaluateCondition(rule.appliesWhen, context);
  if (applies === false) return 'not_applicable';
  if (applies === 'unknown') return 'insufficient_information';
  const fired = evaluateCondition(rule.trigger, context);
  if (fired === 'unknown') return 'insufficient_information';
  return fired ? rule.severity : 'passed';
}

function usedValues(rule: Rule, context: Context): UsedValue[] {
  return rule.uses.map(key => ({ key, label: humanize(key), display: displayValue(readField(context, key)) }));
}

export function evaluate(design: Design, doc: RuleDoc): Report {
  const context = derive(design, doc.thresholds ?? {});
  const findings = doc.rules.map(rule => ({
    id: rule.id,
    title: rule.title,
    severity: rule.severity,
    status: statusFor(rule, context),
    finding: rule.finding,
    explanation: rule.explanation,
    assumptions: rule.assumptions,
    correction: rule.correction,
    reference: rule.reference,
    used: usedValues(rule, context),
  }));

  const counts: Record<Status, number> = {
    error: 0, warning: 0, recommendation: 0, info: 0,
    passed: 0, insufficient_information: 0, not_applicable: 0,
  };
  for (const f of findings) counts[f.status]++;

  const triggered = findings.filter(f => ['error', 'warning', 'recommendation', 'info'].includes(f.status));
  const suitable = findings.filter(f => f.status === 'passed').map(f => f.title);
  const needsAttention = triggered.filter(f => f.status === 'error' || f.status === 'warning').map(f => f.finding);
  const couldFail = triggered.filter(f => f.status === 'error').map(f => f.explanation);
  const improvements = triggered.map(f => f.correction);
  const unresolved = findings.filter(f => f.status === 'insufficient_information').map(f => f.title);

  const estimates = buildEstimates(design, context, doc.thresholds ?? {});

  const backendAssumptions = [
    'This is a conceptual check against published engineering guidance, not a deployment plan and not a guarantee that an architecture will meet its goals.',
    'Every threshold (high rate, Spark justification, near-capacity headroom) is a stated heuristic, not a measured limit of your hardware.',
    'Volume arithmetic assumes steady-state traffic and ignores replication, compression and index overhead unless stated.',
  ];

  const limitations = [
    'Rules read the relationships among the inputs you supply; they cannot see code, configuration, or the actual source contract.',
    'A passing design has no rule violation but is not verified for correctness, capacity in production, or fitness for your data.',
    ...unresolved.map(title => `Not evaluated — needs more input: ${title}.`),
    'Not covered: security, cost, multi-region failover, backpressure tuning, and sink write-amplification.',
  ];

  return {
    version: doc.version,
    findings,
    counts,
    suitable,
    needsAttention,
    couldFail,
    improvements: Array.from(new Set(improvements)),
    backendAssumptions,
    estimates,
    limitations: Array.from(new Set(limitations)),
  };
}

function buildEstimates(design: Design, context: Context, thresholds: Record<string, number>): Estimate[] {
  const d = context.derived as Record<string, number | null | boolean>;
  const estimates: Estimate[] = [];
  const rateKnown = typeof design.eventRate === 'number';
  const sizeKnown = typeof design.eventBytes === 'number';
  if (typeof d.bytesPerSecond === 'number') {
    estimates.push({
      label: 'Throughput',
      value: `${formatBytes(d.bytesPerSecond)}/s`,
      arithmetic: `${design.eventRate} events/s × ${design.eventBytes} bytes = ${formatBytes(d.bytesPerSecond)}/s`,
    });
  } else if (rateKnown !== sizeKnown) {
    estimates.push({ label: 'Throughput', value: 'not computable', arithmetic: 'needs both event rate and average event size' });
  }
  if (typeof d.bytesPerDay === 'number') {
    estimates.push({
      label: 'Daily volume',
      value: `${formatBytes(d.bytesPerDay)}/day`,
      arithmetic: `${formatBytes(d.bytesPerSecond as number)}/s × 86,400 s/day = ${formatBytes(d.bytesPerDay)}/day`,
    });
  }
  if (typeof d.retainedBytes === 'number') {
    estimates.push({
      label: 'Retained volume',
      value: formatBytes(d.retainedBytes),
      arithmetic: `${formatBytes(d.bytesPerDay as number)}/day × ${design.retentionDays} days = ${formatBytes(d.retainedBytes)}`,
    });
  }
  if (typeof d.retainedOverCapacityRatio === 'number') {
    estimates.push({
      label: 'Retained vs broker capacity',
      value: `${(d.retainedOverCapacityRatio * 100).toFixed(0)}%`,
      arithmetic: `${formatBytes(d.retainedBytes as number)} ÷ ${formatBytes(d.brokerCapacityBytes as number)} = ${(d.retainedOverCapacityRatio * 100).toFixed(1)}%`,
    });
  }
  if (estimates.length === 0) {
    estimates.push({ label: 'Resource estimates', value: 'not computable', arithmetic: 'add an event rate and average event size to see volume arithmetic' });
  }
  void thresholds;
  return estimates;
}
