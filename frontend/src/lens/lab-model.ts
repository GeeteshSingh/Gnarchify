/** Pipeline laboratory model — pure and deterministic.
 *
 * Every number, state and record on the lab comes from the deterministic playground engine
 * (`buildScenario`). Nothing here invents a metric: each reading carries its own label, unit,
 * window, source and scope, and the reconciliation identity is computed from the engine's own
 * counts rather than restated.
 */

import { buildScenario, SCENARIOS, STAGE_IDS } from '../playground/scenarios.ts';
import type { PlaygroundRecord, PlaygroundStep, ScenarioId, StageId, StageState } from '../playground/scenarios.ts';
import type { PebbleState } from './pebble-state.ts';
import { uniformFor } from './pebble-state.ts';
import { SCENARIO_CHIP } from './landing-model.ts';

export type LabScenario = ScenarioId;
export const LAB_SCENARIOS: LabScenario[] = ['normal', 'backlog', 'quarantine', 'source-failure'];
export const LAB_SCENARIO_CHIP: Record<LabScenario, string> = SCENARIO_CHIP;

export type LabSpeed = 0.5 | 1 | 2;
export const LAB_SPEEDS: LabSpeed[] = [0.5, 1, 2];

export type LabState = {
  scenario: LabScenario;
  step: number;
  stage: number | null;
  record: string | null;
  playing: boolean;
  speed: LabSpeed;
};

export type LabAction =
  | { type: 'SELECT_SCENARIO'; scenario: LabScenario }
  | { type: 'GO_STEP'; step: number }
  | { type: 'NEXT' }
  | { type: 'PREV' }
  | { type: 'RESET' }
  | { type: 'SELECT_STAGE'; stage: number }
  | { type: 'SELECT_RECORD'; key: string | null }
  | { type: 'TOGGLE_PLAY' }
  | { type: 'STOP_PLAY' }
  | { type: 'SET_SPEED'; speed: LabSpeed };

const STEP_CACHE = new Map<string, PlaygroundStep[]>();

export function labSteps(scenario: LabScenario): PlaygroundStep[] {
  const cached = STEP_CACHE.get(scenario);
  if (cached) return cached;
  const steps = buildScenario(scenario);
  STEP_CACHE.set(scenario, steps);
  return steps;
}

export function labStep(scenario: LabScenario, index: number): PlaygroundStep {
  const steps = labSteps(scenario);
  return steps[Math.max(0, Math.min(index, steps.length - 1))];
}

export function labStepCount(scenario: LabScenario): number {
  return labSteps(scenario).length;
}

export function labTotals(scenario: LabScenario) {
  const steps = labSteps(scenario);
  const last = steps[steps.length - 1];
  return { steps: steps.length, arriving: steps.reduce((sum, step) => sum + step.arriving, 0), collected: last.counts.collect, accepted: last.counts.clean, quarantined: last.reconciliation.quarantined };
}

/** The step a scenario opens on: the first step where a stage has failed, else the first step
 * that shows a degraded stage and lists records the person can open, else the first steady
 * step with records. Derived from the engine's own steps, never a literal. */
export function labStartStep(scenario: LabScenario): number {
  const steps = labSteps(scenario);
  const failed = steps.findIndex(step => step.stages.some(stage => stage.state === 'failed'));
  if (failed >= 0) return failed;
  const troubled = steps.findIndex(step => step.records.length > 0 && step.stages.some(stage => stage.state === 'degraded' || stage.state === 'failed'));
  if (troubled >= 0) return troubled;
  const steady = steps.findIndex(step => step.records.length > 0 && step.stages.every(stage => stage.state === 'working'));
  if (steady >= 0) return steady;
  return 0;
}

export function initialLabState(): LabState {
  // The lab opens on the condition that defines the scenario, so the first screen already
  // shows something to inspect; stepping from there walks the whole run.
  return { scenario: 'backlog', step: labStartStep('backlog'), stage: null, record: null, playing: false, speed: 1 };
}

export function labReducer(state: LabState, action: LabAction): LabState {
  const total = labStepCount(state.scenario);
  switch (action.type) {
    case 'SELECT_SCENARIO':
      if (action.scenario === state.scenario) return state;
      return { scenario: action.scenario, step: labStartStep(action.scenario), stage: null, record: null, playing: false, speed: state.speed };
    case 'GO_STEP': {
      const step = Math.max(0, Math.min(action.step, total - 1));
      if (step === state.step) return state;
      return { ...state, step, record: null };
    }
    case 'NEXT': {
      if (state.step >= total - 1) return { ...state, playing: false };
      return { ...state, step: state.step + 1, record: null };
    }
    case 'PREV': {
      if (state.step <= 0) return state;
      return { ...state, step: state.step - 1, record: null, playing: false };
    }
    case 'RESET':
      return { ...state, step: 0, record: null, playing: false };
    case 'SET_SPEED':
      return state.speed === action.speed ? state : { ...state, speed: action.speed };
    case 'SELECT_STAGE':
      return state.stage === action.stage && !state.playing ? state : { ...state, stage: action.stage, playing: false };
    case 'SELECT_RECORD':
      return { ...state, record: state.record === action.key ? null : action.key, playing: false };
    case 'TOGGLE_PLAY': {
      if (state.playing) return { ...state, playing: false };
      const from = state.step >= total - 1 ? 0 : state.step;
      return { ...state, playing: true, step: from, record: null };
    }
    case 'STOP_PLAY':
      return state.playing ? { ...state, playing: false } : state;
    default:
      return state;
  }
}

/** The stage the lab focuses when the person has not picked one: the first stage that is not
 * working, else the stage that carries this scenario's story. */
export function labFocusStage(step: PlaygroundStep, selected: number | null): number {
  if (selected !== null) return selected;
  const failed = step.stages.findIndex(stage => stage.state === 'failed');
  if (failed >= 0) return failed;
  const degraded = step.stages.findIndex(stage => stage.state === 'degraded');
  if (degraded >= 0) return degraded;
  const working = step.stages.findIndex(stage => stage.state === 'working');
  return working >= 0 ? working : 0;
}

export function labUniforms(step: PlaygroundStep): number[] {
  return STAGE_IDS.map(id => uniformFor(step.stages.find(stage => stage.id === id)?.state ?? 'inactive'));
}

/** One metric with everything a reader needs to judge it. `unit`, `window`, `source` and
 * `scope` are part of the value, not decoration: a count without them is not a reading. */
export type MetricDescriptor = {
  stageId: StageId;
  label: string;
  value: number;
  display: string;
  unit: string;
  window: string;
  source: string;
  scope: string;
  state: StageState;
  evidenceSummary: string;
  evidencePath: string;
  dependency: string;
  purpose: string;
};

export function labMetric(step: PlaygroundStep, stageIndex: number): MetricDescriptor {
  const stage = step.stages[stageIndex];
  const value = step.counts[stage.id];
  return {
    stageId: stage.id,
    label: stage.metricLabel,
    value,
    display: `${value.toLocaleString('en-US')} records`,
    unit: 'records (count)',
    window: `cumulative through step ${step.index + 1} of ${step.total}`,
    source: `${SCENARIOS[step.scenario].sourceName} · ${SCENARIOS[step.scenario].transport} — deterministic playground engine`,
    scope: `simulated scenario · ${SCENARIOS[step.scenario].name}`,
    state: stage.state,
    evidenceSummary: stage.evidenceSummary,
    evidencePath: stage.evidencePath,
    dependency: stage.dependency,
    purpose: stage.purpose,
  };
}

export type StageMetricRow = { stageId: StageId; name: string; value: number; display: string; state: StageState; label: string };

/** The five stage counts for the reconciliation table: same value, unit and window rules. */
export function labStageRows(step: PlaygroundStep): StageMetricRow[] {
  return step.stages.map((stage, i) => ({
    stageId: stage.id,
    name: stage.name,
    value: step.counts[stage.id],
    display: `${step.counts[stage.id].toLocaleString('en-US')} records`,
    state: stage.state,
    label: STAGE_LABEL[i],
  }));
}

const STAGE_LABEL: string[] = ['Collected', 'Stored raw', 'Accepted', 'Aggregated', 'Served'];

export type Reconciliation = {
  received: number;
  accepted: number;
  quarantined: number;
  pending: number;
  validated: number;
  processed: boolean;
  holds: boolean;
  identity: string;
  pendingNote: string | null;
  unit: string;
  window: string;
};

/** received = accepted + quarantined + pending, computed from the engine's own counts. */
export function labReconciliation(step: PlaygroundStep): Reconciliation {
  const { received, accepted, quarantined, pending, validated, processed } = step.reconciliation;
  const holds = received === accepted + quarantined + pending;
  return {
    received,
    accepted,
    quarantined,
    pending,
    validated,
    processed,
    holds,
    identity: `${received.toLocaleString('en-US')} received = ${accepted.toLocaleString('en-US')} accepted + ${quarantined.toLocaleString('en-US')} quarantined + ${pending.toLocaleString('en-US')} pending`,
    pendingNote: pending > 0 ? `${pending.toLocaleString('en-US')} records reached the broker and are still waiting at Clean; they are neither accepted nor quarantined.` : null,
    unit: 'records (count)',
    window: `cumulative through step ${step.index + 1} of ${step.total}`,
  };
}

export type RecordVerdict = 'passed' | 'stopped' | 'untracked';

export type RecordPathStep = { stageId: StageId; name: string; verdict: RecordVerdict; detail: string };

export type RecordExplanation = {
  key: string;
  label: 'RECORDED' | 'SYNTHETIC';
  summary: string;
  fields: { name: string; value: string }[];
  outcome: PlaygroundRecord['outcome'];
  outcomeWord: string;
  reason: string | null;
  sentence: string;
  path: RecordPathStep[];
};

const OUTCOME_WORD: Record<PlaygroundRecord['outcome'], string> = {
  accepted: 'Accepted',
  quarantined: 'Quarantined',
  duplicate: 'Duplicate',
};

/** What the engine can honestly say about one record: which stages it passed, where it
 * stopped, and — downstream of Clean — the run's aggregate state instead of a per-record claim
 * the engine does not track. */
export function explainRecord(step: PlaygroundStep, record: PlaygroundRecord): RecordExplanation {
  const scenario = SCENARIOS[step.scenario];
  const source = `${scenario.sourceName} · ${scenario.transport}`;
  const collected: RecordPathStep = { stageId: 'collect', name: 'Collect', verdict: 'passed', detail: `Received from ${source} in step ${step.index + 1}.` };
  const stored: RecordPathStep = { stageId: 'store', name: 'Store', verdict: 'passed', detail: 'Raw payload kept unchanged on the broker and in Bronze before validation.' };
  const untracked = (stageId: StageId, name: string, detail: string): RecordPathStep => ({ stageId, name, verdict: 'untracked', detail });
  const analyse = untracked('analyse', 'Analyse', `The engine does not track individual records at Analyse — it holds only the aggregate count (${step.counts.analyse.toLocaleString('en-US')} records aggregated through step ${step.index + 1}). No per-record state exists to show here.`);
  const deliver = untracked('deliver', 'Deliver', `The engine does not track individual records at Deliver — it holds only the aggregate count (${step.counts.deliver.toLocaleString('en-US')} records served through step ${step.index + 1}). No per-record state exists to show here.`);
  const notReached = (stageId: StageId, name: string, detail: string): RecordPathStep => ({ stageId, name, verdict: 'stopped', detail });

  let path: RecordPathStep[];
  let sentence: string;
  if (record.outcome === 'accepted') {
    path = [collected, stored, { stageId: 'clean', name: 'Clean', verdict: 'passed', detail: 'Parsed, validated and deduplicated: accepted.' }, analyse, deliver];
    sentence = 'Accepted at Clean. This row is counted in Records accepted and feeds the aggregation; the engine keeps only aggregate counts past Clean, so Analyse and Deliver are shown as untracked rather than traced.';
  } else if (record.outcome === 'quarantined') {
    path = [collected, stored, { stageId: 'clean', name: 'Clean', verdict: 'stopped', detail: `Rejected by validation: ${record.reason ?? 'schema rule'}. Kept in quarantine, not dropped.` }, notReached('analyse', 'Analyse', 'Rejected rows do not enter the aggregation.'), notReached('deliver', 'Deliver', 'Rejected rows are not served as aggregates; they stay inspectable in quarantine.')];
    sentence = `Stopped at Clean. ${record.reason ?? 'Validation rejected this row'} — the row is kept in quarantine with its reason and excluded from accepted counts.`;
  } else {
    path = [collected, stored, { stageId: 'clean', name: 'Clean', verdict: 'stopped', detail: `Rejected as a duplicate: ${record.reason ?? 'the event id matches an earlier record'}.` }, notReached('analyse', 'Analyse', 'Duplicates do not enter the aggregation.'), notReached('deliver', 'Deliver', 'Duplicates are not served as aggregates.')];
    sentence = `Stopped at Clean as a duplicate. ${record.reason ?? 'The event id matches an earlier record'} — nothing is dropped; the row stays inspectable.`;
  }
  return {
    key: record.key,
    label: record.label,
    summary: record.summary,
    fields: record.fields,
    outcome: record.outcome,
    outcomeWord: OUTCOME_WORD[record.outcome],
    reason: record.reason,
    sentence,
    path,
  };
}

export function labRecords(step: PlaygroundStep): RecordExplanation[] {
  return step.records.map(record => explainRecord(step, record));
}

/** Records per outcome for the step, counted from the engine's records. */
export function labRecordCounts(step: PlaygroundStep) {
  const counts = { accepted: 0, quarantined: 0, duplicate: 0 };
  for (const record of step.records) counts[record.outcome] += 1;
  return counts;
}

export type LabLumen = { state: PebbleState; title: string; text: string };

const STATE_PHRASE: Record<StageState, string> = {
  working: 'is working',
  degraded: 'is degraded',
  failed: 'has failed',
  unknown: 'is unknown',
  inactive: 'is inactive',
};

/** Pebble's reading for the lab, from the signals the engine produced and nothing else. */
export function labPebble(state: LabState, step: PlaygroundStep, stageIndex: number): PebbleState {
  if (state.playing) return 'processing';
  if (state.record) return 'explaining';
  const stage = step.stages[stageIndex];
  if (stage.state === 'failed') return 'failure';
  if (stage.state === 'degraded') return 'warning';
  if (step.scenario === 'source-failure' && step.index === step.total - 1) return 'recovery';
  if (state.stage !== null) return 'explaining';
  if (step.reconciliation.quarantined > 0) return 'waiting';
  return 'idle';
}

export function labLumen(state: LabState, step: PlaygroundStep, stageIndex: number): LabLumen {
  const stage = step.stages[stageIndex];
  const metric = labMetric(step, stageIndex);
  const title = `${stage.name} ${STATE_PHRASE[stage.state]}.`;
  if (state.record) {
    const record = step.records.find(item => item.key === state.record);
    if (record) {
      const explanation = explainRecord(step, record);
      return { state: labPebble(state, step, stageIndex), title: `${explanation.outcomeWord} record.`, text: explanation.sentence };
    }
  }
  if (state.playing) {
    return { state: 'processing', title: `Step ${step.index + 1} of ${step.total}.`, text: `${step.title} — ${step.notes.whatHappened}` };
  }
  return {
    state: labPebble(state, step, stageIndex),
    title,
    text: `${metric.label}: ${metric.display} (${metric.window}). ${stage.dependency} ${step.notes.why}`,
  };
}

/** The eight lab facts a reviewer checks after any interaction: scenario, step, stage, record,
 * reconciliation, counts, records and the engine's own markers. Deterministic for a given state. */
export function labSnapshot(state: LabState) {
  const step = labStep(state.scenario, state.step);
  const stageIndex = labFocusStage(step, state.stage);
  return {
    scenario: state.scenario,
    step: step.index + 1,
    total: step.total,
    title: step.title,
    stage: step.stages[stageIndex].id,
    stageState: step.stages[stageIndex].state,
    metric: labMetric(step, stageIndex),
    reconciliation: labReconciliation(step),
    counts: step.counts,
    records: labRecordCounts(step),
    pebble: labPebble(state, step, stageIndex),
    simulated: true,
  };
}

/** What the person can jump to from a Lumen reading. Each one lands on something that exists
 * on this screen for this step — a record the engine listed, the reconciliation, or the
 * scenario's own recovered step. */
export type LumenNavId = 'record' | 'reconciliation' | 'recovery' | 'metric';

export type LumenNav = { id: LumenNavId; label: string };

export type LumenAnswers = {
  state: PebbleState;
  title: string;
  happened: string;
  why: string;
  affected: string;
  next: string;
  nav: LumenNav[];
};

/** Lumen's four answers for the focused stage, every sentence built from the engine's own
 * step notes, counts and record reasons. It never diagnoses beyond what the engine recorded:
 * when a stage is healthy the reading says so and points at the metric that shows it. */
export function labLumenAnswers(state: LabState, step: PlaygroundStep, stageIndex: number): LumenAnswers {
  const stage = step.stages[stageIndex];
  const metric = labMetric(step, stageIndex);
  const recon = labReconciliation(step);
  const previous = step.index > 0 ? labStep(step.scenario, step.index - 1) : null;
  const before = previous ? previous.counts[stage.id] : 0;
  const delta = step.counts[stage.id] - before;
  const pebble = labPebble(state, step, stageIndex);
  const selected = state.record ? step.records.find(record => record.key === state.record) : undefined;

  const rejected = step.records.find(record => record.outcome !== 'accepted');
  const nav: LumenNav[] = [];
  if (rejected) nav.push({ id: 'record', label: `Open the ${rejected.outcome === 'duplicate' ? 'duplicate' : 'quarantined'} record` });
  if (stage.state === 'failed' || stage.state === 'degraded') nav.push({ id: 'reconciliation', label: 'Check the reconciliation' });
  else nav.push({ id: 'metric', label: 'Read the metric scope' });
  if (step.scenario === 'source-failure' && step.index < step.total - 1) nav.push({ id: 'recovery', label: 'Jump to the recovered step' });

  if (selected) {
    const explanation = explainRecord(step, selected);
    return {
      state: pebble,
      title: `${explanation.outcomeWord} record.`,
      happened: explanation.sentence,
      why: selected.reason
        ? `Validation rejected this row with reason ${selected.reason}. The rule codes are documented in docs/contracts; nothing is dropped, the row stays inspectable.`
        : step.notes.why,
      affected: `This row is counted in ${selected.outcome === 'accepted' ? 'the accepted total' : 'quarantine, not the accepted total'}. Across the run so far: ${recon.identity}.`,
      next: selected.outcome === 'accepted' ? step.notes.recovery : 'Inspect the reason above, then fix the producer or the payload; do not relax validation to clear the row.',
      nav,
    };
  }

  const happened = `${stage.name} ${STATE_PHRASE[stage.state]} at step ${step.index + 1} of ${step.total} (${step.title.toLowerCase()}). ${metric.label}: ${metric.display}, ${delta === 0 ? 'unchanged from the previous step' : delta > 0 ? `${delta.toLocaleString('en-US')} more than the previous step` : `${Math.abs(delta).toLocaleString('en-US')} fewer than the previous step`}.`;
  const why = step.notes.why;
  const affected = `${stage.dependency} In this step ${step.notes.affected} is the affected stage. ${step.notes.othersWorking}`;
  const next = step.notes.recovery;

  return {
    state: pebble,
    title: `${stage.name} ${STATE_PHRASE[stage.state]}.`,
    happened,
    why,
    affected,
    next,
    nav,
  };
}
