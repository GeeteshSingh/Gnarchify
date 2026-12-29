/** Landing scenario model — pure and deterministic. Every number shown on the landing comes
 * from the deterministic playground engine (`buildScenario`), never from a literal in a
 * component. The landing is always a simulated scenario and says so: each reading carries the
 * engine's own "simulated" marker, its metric label, scope and the step it belongs to.
 */

import { buildScenario, SCENARIOS, STAGE_IDS } from '../playground/scenarios.ts';
import type { PlaygroundStep, ScenarioId, StageId, StageView } from '../playground/scenarios.ts';
import type { PebbleState } from './pebble-state.ts';
import { uniformFor } from './pebble-state.ts';

export type LandingScenario = ScenarioId;
export const LANDING_SCENARIOS: LandingScenario[] = ['normal', 'backlog', 'quarantine', 'source-failure'];

export const SCENARIO_CHIP: Record<LandingScenario, string> = {
  normal: 'Normal',
  backlog: 'Backpressure',
  quarantine: 'Quarantine',
  'source-failure': 'Source failure',
};

/** The step of each authored scenario that shows the scenario's defining condition. Chosen
 * from the engine's own steps: backlog peaks while the queue is deep, quarantine while Clean is
 * rejecting rows, source failure while the poll is failing, normal at steady state. */
export const SCENARIO_PEAK_STEP: Record<LandingScenario, number> = {
  normal: 6,
  backlog: 3,
  quarantine: 1,
  'source-failure': 3,
};

export type StageIndex = 0 | 1 | 2 | 3 | 4;
export const STAGE_INDEXES: StageIndex[] = [0, 1, 2, 3, 4];

export type LandingState = {
  scenario: LandingScenario;
  selected: StageIndex | null;
  recovering: boolean;
};

export type LandingAction =
  | { type: 'SELECT_SCENARIO'; scenario: LandingScenario }
  | { type: 'SELECT_STAGE'; stage: StageIndex }
  | { type: 'RECOVER' }
  | { type: 'SETTLE' };

export function initialLandingState(): LandingState {
  // No explicit stage selection: Pebble points at the stage that matters for the scenario.
  return { scenario: 'backlog', selected: null, recovering: false };
}

export function landingReducer(state: LandingState, action: LandingAction): LandingState {
  switch (action.type) {
    case 'SELECT_SCENARIO': {
      if (action.scenario === state.scenario && !state.recovering) return state;
      const recovering = state.scenario === 'source-failure' && action.scenario !== 'source-failure';
      // A scenario change re-focuses Pebble on the stage that scenario is about; it never
      // carries the previous scenario's stage focus across.
      return { ...state, scenario: action.scenario, selected: null, recovering };
    }
    case 'SELECT_STAGE':
      return state.selected === action.stage && !state.recovering ? state : { ...state, selected: action.stage, recovering: false };
    case 'RECOVER':
      if (state.scenario === 'normal' && state.recovering) return state;
      return { scenario: 'normal', selected: null, recovering: true };
    case 'SETTLE':
      return state.recovering ? { ...state, recovering: false } : state;
    default:
      return state;
  }
}

const STEP_CACHE = new Map<LandingScenario, PlaygroundStep>();
export function landingStep(scenario: LandingScenario): PlaygroundStep {
  const cached = STEP_CACHE.get(scenario);
  if (cached) return cached;
  const steps = buildScenario(scenario);
  const step = steps[Math.min(SCENARIO_PEAK_STEP[scenario], steps.length - 1)];
  STEP_CACHE.set(scenario, step);
  return step;
}

export function stepOf(scenario: LandingScenario): { index: number; total: number } {
  return { index: SCENARIO_PEAK_STEP[scenario] + 1, total: buildScenario(scenario).length };
}

/** Shader uniforms for the five mechanisms, derived from the engine's stage states. */
export function stageUniforms(step: PlaygroundStep): number[] {
  return STAGE_IDS.map(id => uniformFor(step.stages.find(stage => stage.id === id)?.state ?? 'inactive'));
}

/** The stage Pebble points at when nothing is explicitly selected: the first stage whose state
 * is not working, otherwise the stage that carries the scenario's story. */
export function focusStage(step: PlaygroundStep, selected: StageIndex | null): StageIndex {
  if (selected !== null) return selected;
  const troubled = step.stages.findIndex(stage => stage.state === 'failed');
  if (troubled >= 0) return troubled as StageIndex;
  const degraded = step.stages.findIndex(stage => stage.state === 'degraded');
  if (degraded >= 0) return degraded as StageIndex;
  return 1;
}

/** Pebble's state from the landing signals only. Deterministic: same state, same pose. */
export function pebbleStateFor(state: LandingState): PebbleState {
  if (state.recovering) return 'recovery';
  if (state.scenario === 'source-failure') return 'failure';
  if (state.scenario === 'backlog') return 'warning';
  if (state.scenario === 'quarantine') return 'waiting';
  return state.selected === null ? 'idle' : 'explaining';
}

export type LumenReading = {
  state: PebbleState;
  stage: StageIndex;
  stageId: StageId;
  stageName: string;
  title: string;
  text: string;
  /** True when the reading describes a stage the person selected rather than the default focus. */
  selected: boolean;
};

const STATE_TITLE: Record<string, string> = {
  working: 'is working',
  degraded: 'is degraded',
  failed: 'has failed',
  unknown: 'is unknown',
  inactive: 'is inactive',
};

/** Lumen explains the real scenario signals for the focused stage. It never invents a cause,
 * a recovery or a metric that the engine did not produce. */
export function lumenReading(state: LandingState): LumenReading {
  const step = landingStep(state.scenario);
  const stage = focusStage(step, state.selected);
  const view: StageView = step.stages[stage];
  const base = { stage, stageId: view.id, stageName: view.name, selected: state.selected !== null };
  const simulated = state.scenario !== 'normal' || state.recovering ? ' — simulated scenario' : ' — simulated scenario';

  if (state.recovering) {
    const normal = landingStep('normal');
    const recovered = normal.stages[stage] ?? normal.stages[1];
    return {
      ...base,
      state: 'recovery',
      title: 'The line is coming back.',
      text: `${normal.title}: ${recovered.name} ${STATE_TITLE[recovered.state] ?? 'is working'} — ${recovered.metricLabel.toLowerCase()} ${recovered.metricValue}.`,
    };
  }

  const title = `${view.name} ${STATE_TITLE[view.state] ?? view.state}.`;
  let text = `${view.metricLabel}: ${view.metricValue}. ${view.dependency}`;
  if (view.id === 'clean' && step.reconciliation.validated > 0 && step.reconciliation.quarantined > 0) {
    text += ` ${step.reconciliation.quarantined} of ${step.reconciliation.received} received records were quarantined, not dropped.`;
  }
  if (state.selected === null) text += ` (${step.title}${simulated}.)`;
  return { ...base, state: pebbleStateFor(state), title, text };
}

/** Footer status chips: real engine values with their scope and the simulated marker. */
export function landingChips(state: LandingState): { label: string; tone: 'aqua' | 'amber' | 'red' | 'off' }[] {
  const step = landingStep(state.scenario);
  const collected = step.counts.collect;
  const focus = step.stages[focusStage(step, state.selected)];
  const tone = focus.state === 'failed' ? 'red' : focus.state === 'degraded' ? 'amber' : focus.state === 'working' ? 'aqua' : 'off';
  return [
    { label: `Simulated · ${collected.toLocaleString('en-US')} events collected at step ${step.index + 1} of ${step.total}`, tone: 'aqua' },
    { label: `${focus.name} · ${focus.metricValue.replace(' · simulated', '')} (simulated)`, tone },
  ];
}

export function scenarioMeta(scenario: LandingScenario) {
  const meta = SCENARIOS[scenario];
  const { index, total } = stepOf(scenario);
  return { id: scenario, name: meta.name, summary: meta.summary, whatToWatch: meta.whatToWatch, evidence: meta.evidence, step: index, total };
}
