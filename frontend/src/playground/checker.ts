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
  batchDurationSeconds: number | null;
  batchTotalEvents: number | null;
};

export type NumberField =
  | 'eventRate' | 'eventBytes' | 'retentionDays' | 'brokerRetentionGb'
  | 'batchDurationSeconds' | 'batchTotalEvents';

const NUMBER_MIN: Record<NumberField, number> = {
  eventRate: 1, eventBytes: 1, retentionDays: 0, brokerRetentionGb: 1,
  batchDurationSeconds: 1, batchTotalEvents: 1,
};

/** Shared numeric validation. Invalid input is reported, never clamped to a
 * plausible-looking value that then flows into a result. */
export function parseNumberInput(raw: string, field: NumberField): { value: number | null; error: string | null } {
  const text = raw.trim();
  if (text === '') return { value: null, error: null };
  const value = Number(text);
  if (!Number.isFinite(value)) {
    return { value: null, error: 'Enter a number, or leave this field blank.' };
  }
  const min = NUMBER_MIN[field];
  if (value < min) {
    return { value: null, error: min === 0 ? 'Enter zero or a positive number, or leave this field blank.' : 'Enter a value of at least 1, or leave this field blank.' };
  }
  return { value, error: null };
}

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
  outcome: string;
  finding: string;
  explanation: string;
  assumptions: string[];
  correction: string;
  reference: string;
  used: UsedValue[];
};

export type Estimate = { label: string; value: string; arithmetic: string; assumptions: string[] };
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
    batchDurationSeconds: 'Batch duration (seconds)',
    batchTotalEvents: 'Total events in the batch',
    'derived.effectiveRate': 'Derived event rate (events/s)',
    'derived.bytesPerSecond': 'Derived throughput (bytes/s)',
    'derived.bytesPerDay': 'Derived volume (bytes/day)',
    'derived.batchVolumeBytes': 'Batch volume (bytes)',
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

  const positive = (value: number | null): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;

  const rateKnown = typeof design.eventRate === 'number' && Number.isFinite(design.eventRate);
  const sizeKnown = typeof design.eventBytes === 'number' && Number.isFinite(design.eventBytes);
  const retentionKnown = typeof design.retentionDays === 'number' && Number.isFinite(design.retentionDays);
  const capacityKnown = typeof design.brokerRetentionGb === 'number' && Number.isFinite(design.brokerRetentionGb);

  const bounded = design.workload === 'bounded_batch';
  const durationSeconds = positive(design.batchDurationSeconds ?? null);
  const totalEvents = positive(design.batchTotalEvents ?? null);

  // A bounded batch has no continuous rate until it declares a duration or a total
  // event count. Without one, every volume or retention figure would be invented.
  const effectiveRate = bounded
    ? durationSeconds !== null && totalEvents !== null
      ? totalEvents / durationSeconds
      : durationSeconds !== null && rateKnown
        ? (design.eventRate as number)
        : null
    : rateKnown ? (design.eventRate as number) : null;

  const bytesPerSecond = effectiveRate !== null && sizeKnown ? effectiveRate * (design.eventBytes as number) : null;
  const bytesPerDay = bytesPerSecond !== null ? bytesPerSecond * 86400 : null;
  const batchVolumeBytes = bounded && sizeKnown && totalEvents !== null
    ? totalEvents * (design.eventBytes as number)
    : bounded && sizeKnown && durationSeconds !== null && effectiveRate !== null
      ? effectiveRate * durationSeconds * (design.eventBytes as number)
      : null;
  const retainedBytes = bytesPerDay !== null && retentionKnown ? bytesPerDay * (design.retentionDays as number) : null;
  const brokerCapacityBytes = capacityKnown ? (design.brokerRetentionGb as number) * 1_000_000_000 : null;
  const retainedOverCapacityRatio = retainedBytes !== null && brokerCapacityBytes !== null && brokerCapacityBytes > 0
    ? retainedBytes / brokerCapacityBytes : null;

  let sparkJustified: boolean | null = null;
  if (effectiveRate !== null || bytesPerSecond !== null) {
    const byRate = effectiveRate !== null ? effectiveRate >= sparkEvents : null;
    const byBytes = bytesPerSecond !== null ? bytesPerSecond >= sparkBytes : null;
    if (byRate === true || byBytes === true) sparkJustified = true;
    else if (byRate === false && byBytes === false) sparkJustified = false;
    else if (byRate === false && byBytes === null) sparkJustified = false;
    else if (byRate === null && byBytes === false) sparkJustified = false;
  }

  return {
    ...design,
    derived: {
      effectiveRate,
      bytesPerSecond,
      bytesPerDay,
      batchVolumeBytes,
      retainedBytes,
      brokerCapacityBytes,
      retainedOverCapacityRatio,
      sparkJustified,
      highRate: effectiveRate !== null ? effectiveRate >= highRateThreshold : null,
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

const OUTCOME_VERB: Record<Status, string> = {
  error: 'raised an error',
  warning: 'raised a warning',
  recommendation: 'raised a recommendation',
  info: 'raised an info',
  passed: 'satisfied',
  insufficient_information: 'was not evaluated (needs more input)',
  not_applicable: 'did not apply',
};

/** The one formatter for a rule outcome. Every rendering path (findings list, per-rule detail,
 * passed/needs-attention verdict blocks, and any export) consumes this string so a rule's
 * outcome reads identically wherever it appears. Driven by the rule id, the ruleset version
 * and the measured facts the engine returned. */
export function formatRuleOutcome(hit: Pick<RuleHit, 'id' | 'status' | 'used'>, version: string): string {
  const facts = hit.used.map(value => `${value.label} ${value.display}`).join(', ');
  return `${hit.id} ${OUTCOME_VERB[hit.status]} on ruleset ${version}: ${facts}.`;
}

export function evaluate(design: Design, doc: RuleDoc): Report {
  const context = derive(design, doc.thresholds ?? {});
  const findings = doc.rules.map(rule => {
    const status = statusFor(rule, context);
    const used = usedValues(rule, context);
    return {
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      status,
      outcome: formatRuleOutcome({ id: rule.id, status, used }, doc.version),
      finding: rule.finding,
      explanation: rule.explanation,
      assumptions: rule.assumptions,
      correction: rule.correction,
      reference: rule.reference,
      used,
    };
  });

  const counts: Record<Status, number> = {
    error: 0, warning: 0, recommendation: 0, info: 0,
    passed: 0, insufficient_information: 0, not_applicable: 0,
  };
  for (const f of findings) counts[f.status]++;

  const triggered = findings.filter(f => ['error', 'warning', 'recommendation', 'info'].includes(f.status));
  const suitable = findings.filter(f => f.status === 'passed').map(f => f.outcome);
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
  const bounded = design.workload === 'bounded_batch';
  const duration = typeof design.batchDurationSeconds === 'number' && design.batchDurationSeconds > 0
    ? design.batchDurationSeconds : null;
  const totalEvents = typeof design.batchTotalEvents === 'number' && design.batchTotalEvents > 0
    ? design.batchTotalEvents : null;

  if (bounded && duration === null && totalEvents === null) {
    return [{
      label: 'Volume projection blocked',
      value: 'needs a time basis',
      arithmetic: 'A bounded batch has no throughput or retention figure until you enter its duration or total event count.',
      assumptions: ['Add Duration (seconds) or Total events under Advanced → Volume and retention; the projection stays blocked until then.'],
    }];
  }

  if (typeof d.batchVolumeBytes === 'number') {
    const arithmetic = totalEvents !== null
      ? `${totalEvents} events × ${design.eventBytes} bytes = ${formatBytes(d.batchVolumeBytes)} for this batch`
      : `${design.eventRate} events/s × ${duration} s × ${design.eventBytes} bytes = ${formatBytes(d.batchVolumeBytes)} for this batch`;
    estimates.push({
      label: 'Batch volume',
      value: formatBytes(d.batchVolumeBytes),
      arithmetic,
      assumptions: ['A measured total for this input, not a projected rate.'],
    });
  }
  if (typeof d.bytesPerSecond === 'number') {
    estimates.push({
      label: 'Throughput',
      value: `${formatBytes(d.bytesPerSecond)}/s`,
      arithmetic: `${d.effectiveRate} events/s × ${design.eventBytes} bytes = ${formatBytes(d.bytesPerSecond)}/s`,
      assumptions: [bounded
        ? 'Projects the batch rate across a full second; assumes the rate held for the whole batch.'
        : 'Assumes the event rate is sustained, not a peak.'],
    });
  }
  if (typeof d.bytesPerDay === 'number') {
    estimates.push({
      label: bounded ? 'Projected daily volume' : 'Daily volume',
      value: `${formatBytes(d.bytesPerDay)}/day`,
      arithmetic: `${formatBytes(d.bytesPerSecond as number)}/s × 86,400 s/day = ${formatBytes(d.bytesPerDay)}/day`,
      assumptions: [bounded
        ? 'Projects this batch running back-to-back for 24 hours; a less frequent schedule produces proportionally less.'
        : 'Assumes steady traffic across a full 24 hours.'],
    });
  }
  if (typeof d.retainedBytes === 'number') {
    estimates.push({
      label: 'Retained volume',
      value: formatBytes(d.retainedBytes),
      arithmetic: `${formatBytes(d.bytesPerDay as number)}/day × ${design.retentionDays} days = ${formatBytes(d.retainedBytes)}`,
      assumptions: ['Assumes the daily volume repeats across the whole retention period; ignores replication and compression.'],
    });
  }
  if (typeof d.retainedOverCapacityRatio === 'number') {
    estimates.push({
      label: 'Retained vs broker capacity',
      value: `${(d.retainedOverCapacityRatio * 100).toFixed(0)}%`,
      arithmetic: `${formatBytes(d.retainedBytes as number)} ÷ ${formatBytes(d.brokerCapacityBytes as number)} = ${(d.retainedOverCapacityRatio * 100).toFixed(1)}%`,
      assumptions: ['Assumes the provided capacity is usable disk, not raw disk minus replication.'],
    });
  }
  if (estimates.length === 0) {
    estimates.push({
      label: 'Resource estimates',
      value: 'not computable',
      arithmetic: 'add an event rate and average event size to see volume arithmetic',
      assumptions: [],
    });
  }
  void thresholds;
  return estimates;
}
