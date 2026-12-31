import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluate, derive, formatBytes, parseNumberInput } from '../src/playground/checker.ts';
import { STARTERS } from '../src/playground/starters.ts';

const doc = JSON.parse(await readFile(new URL('../src/playground/architecture-rules.v1.json', import.meta.url), 'utf8'));

const base = {
  name: 'test', sourceType: 'push_stream', workload: 'streaming',
  eventRate: 100, eventBytes: 100, latency: 'realtime', retentionDays: 1,
  engine: 'python_consumer', buffering: 'kafka', schemaValidation: true,
  deduplication: false, checkpointing: true, errorHandling: 'quarantine', storage: 'parquet',
  timeSemantics: 'processing_time', lateEventPolicy: 'none', identityStrategy: 'deterministic_key',
  deliveryGuarantee: 'at_least_once', processingIdempotent: null, sinkTransactional: null,
  brokerRetentionGb: 1000,
  batchDurationSeconds: null, batchTotalEvents: null,
};

const design = (over = {}) => ({ ...base, ...over });
const statusOf = (over, id) => {
  const report = evaluate(design(over), doc);
  const hit = report.findings.find(f => f.id === id);
  assert.ok(hit, `rule ${id} present`);
  return hit.status;
};

test('document has 10 versioned rules and every rule carries the required fields', () => {
  assert.equal(doc.version, 'v1');
  assert.equal(doc.rules.length, 10);
  const ids = new Set();
  for (const rule of doc.rules) {
    assert.ok(!ids.has(rule.id), `unique ${rule.id}`);
    ids.add(rule.id);
    for (const key of ['id', 'title', 'severity', 'appliesWhen', 'trigger', 'finding', 'explanation', 'assumptions', 'correction', 'reference', 'uses']) {
      assert.ok(rule[key] !== undefined, `${rule.id} has ${key}`);
    }
    assert.ok(['error', 'warning', 'recommendation', 'info'].includes(rule.severity), `${rule.id} severity`);
    assert.ok(Array.isArray(rule.assumptions) && rule.assumptions.length, `${rule.id} assumptions`);
    assert.ok(Array.isArray(rule.uses) && rule.uses.length, `${rule.id} uses`);
  }
});

test('ARCH-001 continuous stateful processing without recovery', () => {
  assert.equal(statusOf({ workload: 'streaming', engine: 'python_consumer', checkpointing: false }, 'ARCH-001'), 'error', 'positive');
  assert.equal(statusOf({ workload: 'streaming', engine: 'python_consumer', checkpointing: true }, 'ARCH-001'), 'passed', 'negative');
  assert.equal(statusOf({ workload: 'micro_batch', engine: 'spark', checkpointing: null }, 'ARCH-001'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ workload: 'bounded_batch', engine: 'python_consumer', checkpointing: false }, 'ARCH-001'), 'not_applicable', 'not applicable');
});

test('ARCH-002 event-time analytics without a late-event policy', () => {
  assert.equal(statusOf({ timeSemantics: 'event_time', lateEventPolicy: 'none' }, 'ARCH-002'), 'warning', 'positive');
  assert.equal(statusOf({ timeSemantics: 'event_time', lateEventPolicy: 'side_output' }, 'ARCH-002'), 'passed', 'negative');
  assert.equal(statusOf({ timeSemantics: 'event_time', lateEventPolicy: 'unspecified' }, 'ARCH-002'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ timeSemantics: 'processing_time', lateEventPolicy: 'none' }, 'ARCH-002'), 'not_applicable', 'not applicable');
});

test('ARCH-003 broker retention capacity smaller than required', () => {
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 1000, eventBytes: 1000, retentionDays: 100, brokerRetentionGb: 100 }, 'ARCH-003'), 'error', 'positive');
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 10, eventBytes: 100, retentionDays: 1, brokerRetentionGb: 1000 }, 'ARCH-003'), 'passed', 'negative');
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 1000, eventBytes: 1000, retentionDays: null, brokerRetentionGb: 100 }, 'ARCH-003'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ buffering: 'file' }, 'ARCH-003'), 'not_applicable', 'not applicable');
});

test('ARCH-004 near broker capacity headroom', () => {
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 100, eventBytes: 1000, retentionDays: 10, brokerRetentionGb: 100 }, 'ARCH-004'), 'warning', 'positive (86.4%)');
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 100, eventBytes: 1000, retentionDays: 4, brokerRetentionGb: 100 }, 'ARCH-004'), 'passed', 'negative (35%)');
  assert.equal(statusOf({ buffering: 'kafka', brokerRetentionGb: null }, 'ARCH-004'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ buffering: 'none' }, 'ARCH-004'), 'not_applicable', 'not applicable');
});

test('ARCH-005 deduplication without an identity strategy', () => {
  assert.equal(statusOf({ deduplication: true, engine: 'python_consumer', identityStrategy: 'none' }, 'ARCH-005'), 'warning', 'positive');
  assert.equal(statusOf({ deduplication: true, engine: 'spark', identityStrategy: 'deterministic_key' }, 'ARCH-005'), 'passed', 'negative');
  assert.equal(statusOf({ deduplication: true, engine: 'python_consumer', identityStrategy: 'unspecified' }, 'ARCH-005'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ deduplication: false, identityStrategy: 'none' }, 'ARCH-005'), 'not_applicable', 'not applicable');
});

test('ARCH-006 exactly-once without evidence across boundaries', () => {
  assert.equal(statusOf({ deliveryGuarantee: 'exactly_once', processingIdempotent: false, sinkTransactional: true }, 'ARCH-006'), 'error', 'positive');
  assert.equal(statusOf({ deliveryGuarantee: 'exactly_once', processingIdempotent: true, sinkTransactional: true }, 'ARCH-006'), 'passed', 'negative');
  assert.equal(statusOf({ deliveryGuarantee: 'exactly_once', processingIdempotent: null, sinkTransactional: null }, 'ARCH-006'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ deliveryGuarantee: 'at_least_once', processingIdempotent: false, sinkTransactional: false }, 'ARCH-006'), 'not_applicable', 'not applicable');
});

test('ARCH-007 Kafka for a bounded batch', () => {
  assert.equal(statusOf({ workload: 'bounded_batch', buffering: 'kafka' }, 'ARCH-007'), 'warning', 'positive');
  assert.equal(statusOf({ workload: 'bounded_batch', buffering: 'file' }, 'ARCH-007'), 'passed', 'negative');
  assert.equal(statusOf({ workload: 'unspecified', buffering: 'kafka' }, 'ARCH-007'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ workload: 'streaming', buffering: 'kafka' }, 'ARCH-007'), 'not_applicable', 'not applicable');
});

test('ARCH-008 Spark where the workload does not justify it', () => {
  assert.equal(statusOf({ engine: 'spark', eventRate: 10, eventBytes: 100 }, 'ARCH-008'), 'recommendation', 'positive');
  assert.equal(statusOf({ engine: 'spark', eventRate: 3000, eventBytes: 100 }, 'ARCH-008'), 'passed', 'negative');
  assert.equal(statusOf({ engine: 'spark', eventRate: null, eventBytes: null }, 'ARCH-008'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ engine: 'python_consumer', eventRate: 10, eventBytes: 100 }, 'ARCH-008'), 'not_applicable', 'not applicable');
});

test('ARCH-009 unbounded in-memory buffering at high rate', () => {
  assert.equal(statusOf({ buffering: 'in_memory', eventRate: 1000 }, 'ARCH-009'), 'error', 'positive');
  assert.equal(statusOf({ buffering: 'in_memory', eventRate: 10 }, 'ARCH-009'), 'passed', 'negative');
  assert.equal(statusOf({ buffering: 'in_memory', eventRate: null }, 'ARCH-009'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ buffering: 'kafka', eventRate: 1000 }, 'ARCH-009'), 'not_applicable', 'not applicable');
});

test('ARCH-010 schema validation disabled for a volatile source', () => {
  assert.equal(statusOf({ sourceType: 'polling_api', schemaValidation: false }, 'ARCH-010'), 'warning', 'positive');
  assert.equal(statusOf({ sourceType: 'push_stream', schemaValidation: true }, 'ARCH-010'), 'passed', 'negative');
  assert.equal(statusOf({ sourceType: 'push_stream', schemaValidation: null }, 'ARCH-010'), 'insufficient_information', 'ambiguous');
  assert.equal(statusOf({ sourceType: 'static_file', schemaValidation: false }, 'ARCH-010'), 'not_applicable', 'not applicable');
});

test('derive computes volume arithmetic and leaves it null when inputs are missing', () => {
  const ctx = derive(design({ eventRate: 2500, eventBytes: 2048, retentionDays: 2, brokerRetentionGb: 1200 }), doc.thresholds);
  assert.equal(ctx.derived.bytesPerSecond, 5_120_000);
  assert.equal(ctx.derived.bytesPerDay, 5_120_000 * 86400);
  assert.equal(ctx.derived.retainedOverCapacityRatio, (5_120_000 * 86400 * 2) / 1_200_000_000_000);
  assert.equal(ctx.derived.sparkJustified, true);
  const missing = derive(design({ eventRate: null, eventBytes: null }), doc.thresholds);
  assert.equal(missing.derived.bytesPerSecond, null);
  assert.equal(missing.derived.retainedOverCapacityRatio, null);
  assert.equal(missing.derived.sparkJustified, null);
});

test('formatBytes uses decimal units', () => {
  assert.equal(formatBytes(1_000_000_000), '1.00 GB');
  assert.equal(formatBytes(500), '500 B');
});

test('report counts add up to the rule count and statuses are mutually exclusive', () => {
  for (const starter of STARTERS) {
    const report = evaluate(starter.design, doc);
    const total = Object.values(report.counts).reduce((a, b) => a + b, 0);
    assert.equal(total, doc.rules.length, starter.id);
    assert.equal(report.findings.length, doc.rules.length, starter.id);
  }
});

test('the Kafka+Spark starter is clean (no errors or warnings) and the in-memory starter fails', () => {
  const clean = evaluate(STARTERS.find(s => s.id === 'sse-kafka-spark').design, doc);
  assert.equal(clean.counts.error, 0);
  assert.equal(clean.counts.warning, 0);
  assert.ok(clean.counts.passed >= 6);
  const failing = evaluate(STARTERS.find(s => s.id === 'memory-stream').design, doc);
  assert.ok(failing.counts.error >= 2);
  assert.ok(failing.needsAttention.length > 0);
  assert.ok(failing.couldFail.length > 0);
});

test('every finding records the values it used, including derived arithmetic', () => {
  const report = evaluate(design({ buffering: 'kafka', eventRate: 1000, eventBytes: 1000, retentionDays: 100, brokerRetentionGb: 100 }), doc);
  const hit = report.findings.find(f => f.id === 'ARCH-003');
  assert.equal(hit.status, 'error');
  const keys = hit.used.map(u => u.key);
  assert.ok(keys.includes('derived.retainedOverCapacityRatio'));
  assert.ok(hit.used.find(u => u.key === 'derived.retainedOverCapacityRatio').display !== 'not provided');
  assert.ok(report.estimates.some(e => e.arithmetic.includes('÷')));
});

test('a passing rule states its id, ruleset version and the measured facts that satisfied it', () => {
  const report = evaluate(design({ workload: 'streaming', engine: 'python_consumer', checkpointing: true }), doc);
  const hit = report.findings.find(f => f.id === 'ARCH-001');
  assert.equal(hit.status, 'passed');
  assert.match(hit.outcome, /^ARCH-001 satisfied on ruleset v1:/);
  assert.match(hit.outcome, /Checkpointing yes/);
});

test('a passing ARCH-007 reads correctly and the verdict block carries the same text', () => {
  const report = evaluate(design({ workload: 'bounded_batch', buffering: 'file' }), doc);
  const hit = report.findings.find(f => f.id === 'ARCH-007');
  assert.equal(hit.status, 'passed');
  assert.match(hit.outcome, /^ARCH-007 satisfied on ruleset v1:/);
  assert.match(hit.outcome, /Buffering strategy file/);
  assert.ok(report.suitable.includes(hit.outcome), 'the passed verdict list carries the same outcome text, not the failure-shaped title');
  assert.ok(!report.suitable.includes(hit.title), 'the failure-shaped rule title is not shown as a pass');
});

test('every rule outcome is one formatted sentence, whatever the status', () => {
  for (const starter of STARTERS) {
    const report = evaluate(starter.design, doc);
    for (const hit of report.findings) {
      assert.match(hit.outcome, new RegExp(`^${hit.id} .+ on ruleset v1: .+\\.$`), `${hit.id} outcome is formatted`);
      assert.ok(!/null|undefined|NaN/.test(hit.outcome), `${hit.id} outcome has no placeholder text`);
    }
  }
});

test('a bounded batch without a time basis blocks volume projection instead of inventing one', () => {
  const report = evaluate(design({ workload: 'bounded_batch', eventRate: 5000, eventBytes: 512, retentionDays: 30 }), doc);
  assert.equal(report.estimates.length, 1);
  assert.equal(report.estimates[0].label, 'Volume projection blocked');
  assert.ok(report.estimates.every(e => !/\/day|\/s/.test(e.value)), 'no rate or volume value is shown');
});

test('a bounded batch with total events shows a measured volume per execution, not a projected rate', () => {
  const report = evaluate(design({ workload: 'bounded_batch', eventRate: 5000, eventBytes: 512, retentionDays: 30, batchTotalEvents: 10_000_000 }), doc);
  const labels = report.estimates.map(e => e.label);
  assert.ok(labels.includes('Volume per execution'));
  assert.ok(!labels.includes('Daily volume'));
  assert.equal(report.estimates.find(e => e.label === 'Volume per execution').value, '5.12 GB');
});

test('regression: 5,000 records/s × 60 s × 512 B is 153.6 MB per execution, and one execution retained 30 days is not multiplied by 30', () => {
  const report = evaluate(design({
    workload: 'bounded_batch', buffering: 'file', eventRate: 5000, eventBytes: 512, retentionDays: 30,
    batchDurationSeconds: 60, batchTotalEvents: 300_000,
  }), doc);
  const byLabel = Object.fromEntries(report.estimates.map(e => [e.label, e]));
  assert.equal(byLabel['Volume per execution'].value, '153.6 MB');
  assert.match(byLabel['Volume per execution'].arithmetic, /153,600,000 bytes/);
  assert.equal(byLabel['Retained volume (one execution)'].value, '153.6 MB');
  assert.ok(!report.estimates.some(e => /^Retained volume$/.test(e.label)), 'no scheduled retained figure without a schedule');
  assert.equal(byLabel['Executions per day'].value, 'not computable');
  assert.ok(!report.estimates.some(e => e.label === 'Projected daily volume'), 'daily volume waits for a schedule');
  assert.ok(!/4\.6|4\.61|4\.608/.test(byLabel['Retained volume (one execution)'].arithmetic), 'retention days do not multiply a one-off batch');
});

test('a bounded batch projects daily and retained volume only once a schedule is given', () => {
  const scheduled = evaluate(design({
    workload: 'bounded_batch', buffering: 'file', eventRate: 5000, eventBytes: 512, retentionDays: 30,
    batchDurationSeconds: 60, batchTotalEvents: 300_000, executionsPerDay: 4,
  }), doc);
  const byLabel = Object.fromEntries(scheduled.estimates.map(e => [e.label, e]));
  assert.equal(byLabel['Executions per day'].value, '4.00 / day');
  assert.equal(byLabel['Projected daily volume'].value, '614.4 MB/day');
  assert.equal(byLabel['Retained volume'].value, '18.43 GB');
  assert.match(byLabel['Retained volume'].arithmetic, /× 4\.00 executions\/day × 30 days/);
  const duty = evaluate(design({
    workload: 'bounded_batch', buffering: 'file', eventRate: 5000, eventBytes: 512, retentionDays: 30,
    batchDurationSeconds: 60, batchTotalEvents: 300_000, dutyCyclePercent: 10,
  }), doc);
  const dutyByLabel = Object.fromEntries(duty.estimates.map(e => [e.label, e]));
  assert.equal(dutyByLabel['Executions per day'].value, '144.00 / day');
  assert.match(dutyByLabel['Executions per day'].arithmetic, /% of 86,400 s/);
});

test('a continuous stream keeps its own daily arithmetic and never reports a per-execution volume', () => {
  const report = evaluate(design({ workload: 'streaming', buffering: 'kafka', eventRate: 5000, eventBytes: 512, retentionDays: 2, brokerRetentionGb: 1000 }), doc);
  const byLabel = Object.fromEntries(report.estimates.map(e => [e.label, e]));
  assert.equal(byLabel['Throughput'].value, '2.56 MB/s');
  assert.equal(byLabel['Daily volume'].value, '221.2 GB/day');
  assert.equal(byLabel['Retained volume'].value, '442.4 GB');
  assert.ok(!('Volume per execution' in byLabel));
});

test('every estimate carries its assumption labels', () => {
  const report = evaluate(design({ buffering: 'kafka', eventRate: 1000, eventBytes: 1000, retentionDays: 100, brokerRetentionGb: 100 }), doc);
  assert.ok(report.estimates.length > 0);
  for (const estimate of report.estimates) {
    assert.ok(Array.isArray(estimate.assumptions) && estimate.assumptions.length > 0, `${estimate.label} has an assumption`);
  }
});

test('numeric input is validated and never clamped', () => {
  assert.deepEqual(parseNumberInput('-5', 'eventRate'), { value: null, error: 'Enter a value of at least 1, or leave this field blank.' });
  assert.deepEqual(parseNumberInput('abc', 'eventRate'), { value: null, error: 'Enter a number, or leave this field blank.' });
  assert.deepEqual(parseNumberInput('', 'eventRate'), { value: null, error: null });
  assert.deepEqual(parseNumberInput('2500', 'eventRate'), { value: 2500, error: null });
  assert.equal(parseNumberInput('0', 'retentionDays').value, 0, 'zero retention is meaningful');
});
