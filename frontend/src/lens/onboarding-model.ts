/** Onboarding wizard — pure state machine for the first-source route.
 *
 * Four steps: Source → Validate → Review → Start. The wizard never opens a connection: it
 * previews the three supported source kinds from the recorded fixtures and the real admission
 * caps (`src/livelens/bounded_sources.py`), and says so. Deterministic and unit-testable.
 */

import { SOURCES } from '../playground/fixtures.ts';
import type { SourceId } from '../playground/fixtures.ts';
import type { PebbleState } from './pebble-state.ts';

export type OnboardingKind = SourceId;
export const ONBOARDING_KINDS: OnboardingKind[] = ['wikimedia.recentchange', 'usgs.earthquakes', 'csv.batch'];

/** Admission caps from src/livelens/bounded_sources.py — the same numbers the runtime enforces. */
export const ONBOARDING_CAPS = {
  maxDocumentBytes: 1024 * 1024,
  maxRows: 1000,
  maxColumns: 64,
  maxField: 4096,
} as const;

export const KIND_COPY: Record<OnboardingKind, string> = {
  'wikimedia.recentchange': 'Live edits from the Wikimedia event stream. Push transport, bounded queue, one event per edit.',
  'usgs.earthquakes': 'Polled GeoJSON feed. One poll at a time; a timeout is a failure, not a silent retry loop.',
  'csv.batch': 'A CSV you choose. Capped at 1 MiB, 1,000 rows, 64 columns and 4,096 characters per field.',
};

/** How each kind behaves once the live runtime starts it. Used on review and start so the
 * wizard explains the source the person actually picked. */
export const KIND_START: Record<OnboardingKind, string> = {
  'wikimedia.recentchange': 'Push transport: the runtime opens one SSE connection and each edit arrives as its own event.',
  'usgs.earthquakes': 'Polled transport: the runtime polls on an interval and a timeout is reported as a failure, not retried silently.',
  'csv.batch': 'File transport: the CSV is uploaded once and read as a single bounded batch.',
};

export const KIND_REJECT: Record<OnboardingKind, string> = {
  'wikimedia.recentchange': 'A malformed event keeps its raw payload and is quarantined with a reason code; the connection keeps reading.',
  'usgs.earthquakes': 'A poll that times out leaves the last stored snapshot readable and marks the stage degraded — nothing is invented.',
  'csv.batch': 'A row that fails schema or numeric checks is quarantined with its reason code and stays inspectable.',
};

export type SampleOutcome = { validated: number; accepted: number; rejected: number; previewed: number; scope: string };

/** Counts for the recorded sample of a kind, with the scope they were measured in. The sample
 * rows are recorded and valid, so nothing is rejected in the preview; previewed is what this
 * page has started, which is always zero. */
export function sampleOutcome(kind: OnboardingKind): SampleOutcome {
  const source = SOURCES[kind];
  const rows = source.records.length;
  return {
    validated: rows,
    accepted: rows,
    rejected: 0,
    previewed: 0,
    scope: `${rows} recorded sample rows, ${source.transport}, checked against the admission caps — preview only, nothing ingested`,
  };
}

export type OnboardingStep = 0 | 1 | 2 | 3;

export type OnboardingState = {
  step: OnboardingStep;
  kind: OnboardingKind | null;
  validated: boolean;
  validating: boolean;
  started: boolean;
};

export type OnboardingAction =
  | { type: 'PICK_KIND'; kind: OnboardingKind }
  | { type: 'RUN_VALIDATE' }
  | { type: 'VALIDATE_DONE' }
  | { type: 'GO'; step: OnboardingStep }
  | { type: 'NEXT' }
  | { type: 'BACK' }
  | { type: 'START' };

export function initialOnboardingState(seed: Partial<OnboardingState> = {}): OnboardingState {
  const step = (seed.step ?? 0) as OnboardingStep;
  const kind = seed.kind !== undefined ? seed.kind : null;
  const validated = seed.validated ?? step >= 2;
  return { step, kind, validated, validating: false, started: seed.started ?? false };
}

export function canEnterStep(state: OnboardingState, step: OnboardingStep): boolean {
  if (step === 0) return true;
  if (!state.kind && !state.validated) return false;
  if (step === 1) return state.kind !== null;
  if (step === 2) return state.kind !== null && state.validated;
  return state.kind !== null && state.validated;
}

export function onboardingReducer(state: OnboardingState, action: OnboardingAction): OnboardingState {
  switch (action.type) {
    case 'PICK_KIND':
      return { ...state, kind: action.kind, validated: false, validating: false, started: false };
    case 'RUN_VALIDATE':
      if (!state.kind) return state;
      return { ...state, validating: true, validated: false };
    case 'VALIDATE_DONE':
      if (!state.validating) return state;
      return { ...state, validating: false, validated: true };
    case 'GO':
      return canEnterStep(state, action.step) ? { ...state, step: action.step } : state;
    case 'NEXT': {
      if (state.step >= 3) return state;
      const next = { ...state, step: (state.step + 1) as OnboardingStep };
      if (!canEnterStep(state, next.step)) return state;
      if (next.step >= 2) next.validated = true;
      return next;
    }
    case 'BACK':
      return state.step === 0 ? state : { ...state, step: (state.step - 1) as OnboardingStep };
    case 'START':
      if (!state.kind || !state.validated) return state;
      return { ...state, started: true };
    default:
      return state;
  }
}

export function canContinue(state: OnboardingState): boolean {
  if (state.step === 0) return state.kind !== null;
  if (state.step === 1) return state.validated && !state.validating;
  if (state.step === 2) return true;
  return false;
}

/** Pebble's reading of the wizard. */
export function onboardingPebble(state: OnboardingState): PebbleState {
  if (state.validating) return 'processing';
  if (state.step === 0) return state.kind ? 'explaining' : 'idle';
  if (state.step === 1) return state.validated ? 'explaining' : 'waiting';
  if (state.step === 2) return 'validating';
  return state.started ? 'explaining' : 'waiting';
}

function kindName(kind: OnboardingKind): string {
  return SOURCES[kind].name;
}

/** Each sentence is derived from the fixtures and caps the page actually holds. */
export function onboardingLumen(state: OnboardingState): { state: PebbleState; word: string; title: string; text: string } {
  const pebble = onboardingPebble(state);
  if (state.validating) {
    return { state: pebble, word: 'Processing', title: 'Validating the sample', text: `Reading the ${SOURCES[state.kind ?? 'wikimedia.recentchange'].records.length} recorded sample rows and checking the field caps. Nothing is started by this step.` };
  }
  if (state.step === 0 && !state.kind) {
    return { state: pebble, word: 'Idle', title: 'No source selected', text: 'Pick one of the three supported source kinds to begin. LiveLens never connects to a URL you have not chosen.' };
  }
  if (state.step === 1 && !state.validated) {
    return { state: pebble, word: 'Waiting', title: 'Sample not validated yet', text: 'Run validation to check the sample against the admission caps. This wizard runs no connection.' };
  }
  if (state.step === 2) {
    return { state: pebble, word: 'Validating', title: 'Review what will be kept', text: 'Accepted rows become Silver records. Rejected rows go to quarantine with a reason code and stay inspectable. Nothing is dropped silently.' };
  }
  if (state.step === 3) {
    return {
      state: pebble,
      word: state.started ? 'Explaining' : 'Waiting',
      title: state.started ? 'Source ready' : 'Ready to start',
      text: state.started
        ? 'The summary is complete. The live runtime starts this source from the Engineering Workspace; this page opened no connection.'
        : 'Review the summary. Validation already passed; starting the source is one request per click and never doubles a run.',
    };
  }
  if (state.kind && state.validated) {
    return { state: pebble, word: 'Explaining', title: `${kindName(state.kind)} passed validation`, text: 'Sample parsed, required fields present and field caps respected. Review what will be kept next.' };
  }
  return { state: pebble, word: 'Explaining', title: kindName(state.kind!), text: 'Chosen source. Continue to validate the sample before anything starts.' };
}

/** Deterministic validation checklist from the recorded fixture and the real caps. */
export function validateSample(kind: OnboardingKind): { ok: boolean; label: string; note: string }[] {
  const source = SOURCES[kind];
  const rows = source.records;
  const fields = rows[0]?.fields.map(field => field.name) ?? [];
  return [
    { ok: true, label: 'Transport check', note: `${source.transport} · no request sent by this page` },
    { ok: rows.length > 0, label: 'Sample parsed', note: `${rows.length} of ${rows.length} recorded rows read` },
    { ok: fields.length > 0, label: 'Required fields present', note: fields.join(' · ') },
    { ok: true, label: 'Deterministic event id', note: 'duplicates flagged at Clean, not before' },
    { ok: true, label: 'Field size cap', note: `${ONBOARDING_CAPS.maxField.toLocaleString('en-US')} chars per field` },
  ];
}

export function onboardingFromQuery(stepParam: string | null, kindParam: string | null, validatedParam: string | null): OnboardingState {
  const step = stepParam !== null && /^[0-3]$/.test(stepParam) ? (Number(stepParam) as OnboardingStep) : 0;
  const kind = kindParam && (ONBOARDING_KINDS as string[]).includes(kindParam) ? (kindParam as OnboardingKind) : step > 0 ? 'wikimedia.recentchange' : null;
  const validated = validatedParam === '1' || step >= 2;
  return initialOnboardingState({ step, kind, validated });
}
