/** Deterministic playground engine: four authored scenarios over recorded sources.
 * Same scenario id and same step sequence always produce identical records, counts and
 * states. Pseudo-randomness is seeded here (mulberry32) and Math.random is never used. */

import { SOURCES } from './fixtures.ts';
import type { SourceId } from './fixtures.ts';
import { PIPELINE_STAGES } from '../stages.ts';

export type StageId = 'collect' | 'store' | 'clean' | 'analyse' | 'deliver';
export const STAGE_IDS: StageId[] = ['collect', 'store', 'clean', 'analyse', 'deliver'];

export type StageState = 'working' | 'degraded' | 'failed' | 'unknown' | 'inactive';
export const STAGE_STATES: StageState[] = ['working', 'degraded', 'failed', 'unknown', 'inactive'];

export const STATE_WORD: Record<StageState, string> = {
  working: 'Working',
  degraded: 'Degraded',
  failed: 'Failed',
  unknown: 'Unknown',
  inactive: 'Inactive',
};

/** Design-system tag class per semantic state: green / amber / red / grey / neutral. */
export const STATE_TONE: Record<StageState, string> = {
  working: 'green',
  degraded: 'amber',
  failed: 'red',
  unknown: 'grey',
  inactive: 'inactive',
};

export type ScenarioId = 'normal' | 'source-failure' | 'quarantine' | 'backlog';
export const SCENARIO_IDS: ScenarioId[] = ['normal', 'source-failure', 'quarantine', 'backlog'];

export type RecordLabel = 'RECORDED' | 'SYNTHETIC';

export type PlaygroundRecord = {
  key: string;
  /** Zero-based arrival order across the whole scenario: arrival 0 is the first record the
   * source delivered. Used with the cumulative counters to say where a record is now. */
  arrivalIndex: number;
  label: RecordLabel;
  provenance: string | null;
  summary: string;
  fields: { name: string; value: string }[];
  /** The eventual outcome decided at the validation boundary. Whether the record has reached
   * that boundary yet is a separate question answered by the step's counters. */
  outcome: 'accepted' | 'quarantined' | 'duplicate';
  reason: string | null;
};

export type StageView = {
  id: StageId;
  name: string;
  tech: string;
  purpose: string;
  state: StageState;
  stateWord: string;
  tone: string;
  metricLabel: string;
  metricValue: string;
  evidenceSummary: string;
  evidencePath: string;
  dependency: string;
};

export type StepNotes = {
  whatHappened: string;
  why: string;
  affected: string;
  othersWorking: string;
  newRecords: string;
  existingRecords: string;
  recovery: string;
  evidence: string;
};

export type PlaygroundStep = {
  index: number;
  total: number;
  scenario: ScenarioId;
  title: string;
  source: SourceId;
  arriving: number;
  records: PlaygroundRecord[];
  counts: Record<StageId, number>;
  /** Cumulative validation arithmetic for this step, so a reader can check the counts.
   * `received` records reached validation; `accepted` were kept, `quarantined` were rejected,
   * and `pending` are still waiting at Clean. received = accepted + quarantined + pending. */
  reconciliation: {
    received: number;
    accepted: number;
    quarantined: number;
    pending: number;
    /** Records that have passed through validation so far (accepted + quarantined). */
    validated: number;
    /** True once validation has actually run at least once; false before then. */
    processed: boolean;
  };
  stages: StageView[];
  notes: StepNotes;
};

type SyntheticRecord = {
  summary: string;
  fields: { name: string; value: string }[];
  outcome: 'quarantined' | 'duplicate';
  reason: string;
};

type StepSpec = {
  title: string;
  arriving: number;
  /** Simulated records the harness fabricates for this step; never shown as recorded. */
  synthetic?: SyntheticRecord[];
  counts: Record<StageId, number>;
  states: Record<StageId, StageState>;
  /** Cumulative records Clean has actually rejected by this step. Omitted means zero. */
  quarantined?: number;
  notes: StepNotes;
};

export type Scenario = {
  id: ScenarioId;
  name: string;
  source: SourceId;
  sourceName: string;
  transport: string;
  seed: number;
  summary: string;
  whatToWatch: string;
  evidence: string;
  steps: StepSpec[];
};

export const STAGE_PURPOSE: Record<StageId, string> = {
  collect: 'Pull events from a source and pass every one on, including the bad ones.',
  store: 'Keep each raw payload unchanged on the broker and in Bronze.',
  clean: 'Parse, validate and deduplicate; quarantine bad rows with a reason instead of dropping them.',
  analyse: 'Aggregate accepted records into time windows and score them against a threshold.',
  deliver: 'Serve read-only aggregates and the evidence behind each state.',
};

const STAGE_METRIC_LABEL: Record<StageId, string> = {
  collect: 'Records received',
  store: 'Records stored',
  clean: 'Records accepted',
  analyse: 'Records aggregated',
  deliver: 'Records served',
};

type EvidenceRef = { summary: string; path: string };

const STAGE_EVIDENCE: Record<ScenarioId, Record<StageId, EvidenceRef>> = {
  normal: {
    collect: { summary: 'The Wikimedia capture held 33,922 frames with zero parse errors.', path: 'evidence/captures/wikimedia_sse_2026-12-06T050243Z.manifest.json' },
    store: { summary: 'A round-trip run showed producer-to-consumer delivery of a raw payload.', path: 'evidence/admission_roundtrip_2026-12-06.md' },
    clean: { summary: 'Event ids are deterministic and the quarantine codes are fixed in the Bronze contract.', path: 'docs/contracts' },
    analyse: { summary: 'Window scoring is defined and evaluated in the anomaly notes.', path: 'docs/anomaly_evaluation_2026-12-06.md' },
    deliver: { summary: 'The explorer contract caps rows and export for the read-only tiers.', path: 'docs/DATA_EXPLORER_CONTRACT.md' },
  },
  'source-failure': {
    collect: { summary: 'The USGS poll capture records the HTTP status the source returned.', path: 'evidence/captures/usgs_geojson_2026-12-06T043942Z.manifest.json' },
    store: { summary: 'Broker and consumer probes from the health snapshot show delivery stopping.', path: 'evidence/health_snapshot_2026-12-06.log' },
    clean: { summary: 'The last committed offset is retained when a source fails.', path: 'docs/DELIVERY_SEMANTICS.md' },
    analyse: { summary: 'Stale windows are reported as stale, never re-invented.', path: 'docs/HEALTH_CONTRACT.md' },
    deliver: { summary: 'The API keeps serving the last readable projection during the outage.', path: 'docs/HEALTH_CONTRACT.md' },
  },
  quarantine: {
    collect: { summary: 'The CSV capture records the batch of rows as it was uploaded.', path: 'evidence/captures/usgs_csv_2026-12-06T040601Z.manifest.json' },
    store: { summary: 'The raw payload is kept before validation, so rejected rows stay inspectable.', path: 'evidence/admission_roundtrip_2026-12-06.md' },
    clean: { summary: 'Quarantine codes E_SCHEMA_* and E_DUPLICATE_EVENT_ID are defined in the contract.', path: 'docs/contracts' },
    analyse: { summary: 'Only accepted records enter the aggregation.', path: 'docs/ANOMALY_ESTIMATOR.md' },
    deliver: { summary: 'Quarantined rows remain inspectable through the read-only explorer.', path: 'docs/DATA_EXPLORER_CONTRACT.md' },
  },
  backlog: {
    collect: { summary: 'The Wikimedia capture preserves the burst of arrivals that caused the backlog.', path: 'evidence/captures/wikimedia_sse_2026-12-06T050243Z.manifest.json' },
    store: { summary: 'The queue is bounded and a dropped event is counted, never silent.', path: 'docs/DELIVERY_SEMANTICS.md' },
    clean: { summary: 'Pause and resume keep record order intact.', path: 'docs/INGESTION_CONTROL_CONTRACT.md' },
    analyse: { summary: 'Freshness is measured per stage, so a backlog stays visible.', path: 'docs/HEALTH_CONTRACT.md' },
    deliver: { summary: 'Stale reads are labelled stale rather than shown as fresh.', path: 'docs/HEALTH_CONTRACT.md' },
  },
};

const USGS = SOURCES['usgs.earthquakes'];
const WIKIMEDIA = SOURCES['wikimedia.recentchange'];
const CSV = SOURCES['csv.batch'];

const notes = (whatHappened: string, why: string, affected: string, othersWorking: string, newRecords: string, existingRecords: string, recovery: string, evidence: string): StepNotes => ({ whatHappened, why, affected, othersWorking, newRecords, existingRecords, recovery, evidence });

const steps = (overrides: Partial<Record<StageId, StageState>> = {}): Record<StageId, StageState> => ({ collect: 'working', store: 'working', clean: 'working', analyse: 'working', deliver: 'working', ...overrides });

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  normal: {
    id: 'normal',
    name: 'Normal processing',
    source: 'wikimedia.recentchange',
    sourceName: WIKIMEDIA.name,
    transport: WIKIMEDIA.transport,
    seed: 0x5eed0001,
    summary: 'A steady Wikimedia stream moves through all five stages without a failure.',
    whatToWatch: 'Every stage turns green in order and the counts keep rising.',
    evidence: 'Recorded Wikimedia SSE capture; the timing and stage states are simulated.',
    steps: [
      {
        title: 'First frames arrive',
        arriving: 12,
        counts: { collect: 12, store: 0, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ store: 'inactive', clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'The SSE adapter receives its first twelve recent-change frames.',
          'The source is push-based, so records appear as the connection delivers them.',
          'Collect',
          'Nothing downstream has received a record yet, so those stages are neutral, not broken.',
          'New records are buffered in the adapter and handed to the broker next.',
          'No existing records to read yet.',
          'Nothing to recover; keep the connection open.',
          'Wikimedia capture: 33,922 frames over 420 s with zero parse errors.',
        ),
      },
      {
        title: 'Broker accepts the first records',
        arriving: 18,
        counts: { collect: 30, store: 12, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'The broker acknowledges the first twelve records and Bronze keeps them raw.',
          'Delivery is acknowledged before any cleaning, so a bad row cannot be lost.',
          'Store',
          'Collect and Store are working; Clean has not started.',
          'New records join the queue in arrival order.',
          'The first twelve raw payloads are now readable in Bronze.',
          'Nothing to recover.',
          'Admission round-trip evidence shows producer to consumer delivery.',
        ),
      },
      {
        title: 'Silver validates and deduplicates',
        arriving: 15,
        counts: { collect: 45, store: 30, clean: 12, analyse: 0, deliver: 0 },
        states: steps({ analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'Silver parses the first twelve records and accepts all of them.',
          'The deterministic event id matches no earlier record, so none are duplicates.',
          'Clean',
          'Collect and Store continue; Analyse waits for accepted rows.',
          'New rows are validated as they land.',
          'Existing Bronze payloads stay untouched; cleaning writes a separate tier.',
          'Nothing to recover.',
          'Quarantine codes and event-id rules are documented in docs/contracts.',
        ),
      },
      {
        title: 'Gold windows close',
        arriving: 21,
        counts: { collect: 66, store: 45, clean: 30, analyse: 12, deliver: 0 },
        states: steps({ deliver: 'inactive' }),
        notes: notes(
          'The first event-time window closes over twelve accepted records.',
          'Windows fill on event time, so late arrivals land in the correct minute.',
          'Analyse',
          'Collect, Store and Clean are working; Deliver has not been asked yet.',
          'New records extend the open window.',
          'Earlier accepted rows are already aggregated and unchanged.',
          'Nothing to recover.',
          'Recorded anomaly windows show event-time aggregation and scoring.',
        ),
      },
      {
        title: 'API serves the first windows',
        arriving: 16,
        counts: { collect: 82, store: 66, clean: 45, analyse: 30, deliver: 12 },
        states: steps({}),
        notes: notes(
          'The read-only API returns the first completed window to a dashboard request.',
          'The projection reads committed aggregates, so a slow UI never blocks ingestion.',
          'Deliver',
          'All four upstream stages remain green and unaffected.',
          'New records keep flowing while the API reads a snapshot.',
          'The served window is immutable once closed.',
          'Nothing to recover.',
          'The data explorer contract covers pagination and capped CSV export.',
        ),
      },
      {
        title: 'Steady state',
        arriving: 19,
        counts: { collect: 101, store: 82, clean: 66, analyse: 45, deliver: 30 },
        states: steps({}),
        notes: notes(
          'All five stages are processing at the same rate.',
          'Arrival rate and processing capacity are matched in this scenario.',
          'None',
          'Every stage is functioning.',
          'New records join the same open window.',
          'Delivered windows stay available and immutable.',
          'No recovery is needed in the normal scenario.',
          'This is the healthy baseline the other three scenarios are compared against.',
        ),
      },
      {
        title: 'Steady state continues',
        arriving: 14,
        counts: { collect: 115, store: 101, clean: 82, analyse: 66, deliver: 45 },
        states: steps({}),
        notes: notes(
          'The run ends with every stage green and counts still rising.',
          'No failure was injected in this scenario.',
          'None',
          'All five stages are functioning at the final step.',
          'The last fourteen records are accepted like the rest.',
          'All earlier windows remain readable.',
          'Reset replays the identical sequence from step one.',
          'Determinism is covered by a unit test over the built scenario.',
        ),
      },
    ],
  },
  'source-failure': {
    id: 'source-failure',
    name: 'Source connection failure',
    source: 'usgs.earthquakes',
    sourceName: USGS.name,
    transport: USGS.transport,
    seed: 0x5eed0002,
    summary: 'A poll times out; Collect fails directly while every dependant turns amber, never red.',
    whatToWatch: 'One red stage, four amber dependants, and the last good data still readable.',
    evidence: 'Recorded USGS poll capture; the timeout and retry timing are simulated.',
    steps: [
      {
        title: 'First poll returns',
        arriving: 8,
        counts: { collect: 8, store: 0, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ store: 'inactive', clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'The polling adapter fetches eight earthquake records.',
          'USGS is pull-based, so the adapter controls when records arrive.',
          'Collect',
          'Downstream stages have nothing to do yet.',
          'New records are queued for the broker.',
          'No existing data yet.',
          'Nothing to recover.',
          'USGS capture records the poll and HTTP status.',
        ),
      },
      {
        title: 'Second poll returns',
        arriving: 9,
        counts: { collect: 17, store: 8, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'A second poll succeeds and the broker stores the first batch.',
          'The adapter polls on an interval and each response is a full snapshot.',
          'Store',
          'Collect and Store are working.',
          'New records are appended in poll order.',
          'The first eight records are stored and readable.',
          'Nothing to recover.',
          'Recorded snapshots carry stable earthquake ids.',
        ),
      },
      {
        title: 'Pipeline is current',
        arriving: 7,
        counts: { collect: 24, store: 17, clean: 8, analyse: 0, deliver: 0 },
        states: steps({ analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'The third poll succeeds and Silver accepts the first batch.',
          'No duplicates were introduced by repeated snapshots.',
          'Clean',
          'Collect, Store and Clean are working.',
          'New records are validated normally.',
          'Existing stored snapshots are not rewritten.',
          'Nothing to recover.',
          'Deduplication on the stable event id is documented.',
        ),
      },
      {
        title: 'The poll times out',
        arriving: 0,
        counts: { collect: 24, store: 24, clean: 17, analyse: 8, deliver: 0 },
        states: steps({ collect: 'failed', store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'The USGS request exceeds its timeout and no records arrive.',
          'The connection failed at Collect; nothing upstream of it exists to blame.',
          'Collect is the direct failure. Store, Clean, Analyse and Deliver are affected, not failed.',
          'All other stages are still functioning on data already delivered; none is red.',
          'New records cannot enter until a poll succeeds. Nothing is silently dropped.',
          'Existing records stay stored and readable; no consumer offset is reset.',
          'Keep retrying with backoff and show the last successful poll time. Do not reset broker offsets.',
          'Health probes name the failing component and keep dependants amber.',
        ),
      },
      {
        title: 'Retry is still failing',
        arriving: 0,
        counts: { collect: 24, store: 24, clean: 17, analyse: 8, deliver: 0 },
        states: steps({ collect: 'failed', store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'The retry also fails; the outage is longer than one interval.',
          'The source is unreachable, so this is not a downstream processing problem.',
          'Collect remains the only direct failure.',
          'Every dependant still serves what it has; they are amber because their input is stale.',
          'New records are held back at the source; there is nothing new to lose.',
          'Existing records remain intact and readable.',
          'Surface the repeated failure and the retry count; recover the connection before forcing a catch-up.',
          'The health snapshot keeps dependants degraded while Collect is failed.',
        ),
      },
      {
        title: 'The source answers again',
        arriving: 11,
        counts: { collect: 35, store: 35, clean: 28, analyse: 19, deliver: 11 },
        states: steps({ store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'A poll succeeds and eleven records arrive after the outage.',
          'Collect recovered, but the backlog has to travel through the remaining stages.',
          'Collect is working again; the dependants are still catching up.',
          'All stages are functioning, with downstream progress delayed.',
          'New records resume entering the pipeline in order.',
          'Existing records were never lost; the backlog is processed alongside them.',
          'Let the backlog drain. Do not skip records to make the dashboard green.',
          'Recovery is measured by data caught up, not by a cleared error message.',
        ),
      },
      {
        title: 'Catch-up finishes',
        arriving: 12,
        counts: { collect: 47, store: 47, clean: 40, analyse: 31, deliver: 23 },
        states: steps({}),
        notes: notes(
          'The backlog has drained and every stage is processing current data.',
          'The pipeline caught up without resetting an offset or dropping a record.',
          'None',
          'All five stages are functioning.',
          'New records are processed at the normal rate.',
          'Every record from before and during the outage is still accounted for.',
          'No further action; keep the last-failure evidence available.',
          'The recovery evidence includes counts before, during and after the outage.',
        ),
      },
      {
        title: 'Fully recovered',
        arriving: 10,
        counts: { collect: 57, store: 57, clean: 52, analyse: 43, deliver: 35 },
        states: steps({}),
        notes: notes(
          'The scenario ends in the healthy state.',
          'The failure was transient and the pipeline recovered on its own with retries.',
          'None',
          'All five stages are functioning.',
          'The final poll is processed normally.',
          'All existing records remain readable.',
          'Reset replays the same outage at the same step.',
          'The scenario asserts that no step is all-red.',
        ),
      },
    ],
  },
  quarantine: {
    id: 'quarantine',
    name: 'Invalid and duplicate records',
    source: 'csv.batch',
    sourceName: CSV.name,
    transport: CSV.transport,
    seed: 0x5eed0003,
    summary: 'A CSV batch carries invalid and duplicate rows; Clean quarantines them with reason codes.',
    whatToWatch: 'Clean turns amber while bad rows are counted and labelled, then recovers.',
    evidence: 'Recorded CSV capture for the valid rows; malformed rows are labelled SYNTHETIC.',
    steps: [
      {
        title: 'A batch of 20 rows lands',
        arriving: 20,
        counts: { collect: 20, store: 0, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ store: 'inactive', clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        synthetic: [
          { summary: 'Row without an event time', fields: [{ name: 'id', value: 'csv-row-7' }, { name: 'magnitude', value: '1.4' }], outcome: 'quarantined', reason: 'E_SCHEMA_MISSING_TIME' },
          { summary: 'Row without an id', fields: [{ name: 'magnitude', value: '2.1' }, { name: 'time', value: '2026-12-06T03:58:44Z' }], outcome: 'quarantined', reason: 'E_SCHEMA_MISSING_ID' },
          { summary: 'Magnitude is not numeric', fields: [{ name: 'id', value: 'csv-row-11' }, { name: 'magnitude', value: 'strong' }], outcome: 'quarantined', reason: 'E_VALUE_NOT_NUMERIC' },
          { summary: 'Row with an unparseable timestamp', fields: [{ name: 'id', value: 'csv-row-14' }, { name: 'time', value: 'yesterday' }], outcome: 'quarantined', reason: 'E_SCHEMA_BAD_TIME' },
          { summary: 'Duplicate of aka2026ycligg', fields: [{ name: 'id', value: 'aka2026ycligg' }, { name: 'magnitude', value: '1.8' }], outcome: 'duplicate', reason: 'E_DUPLICATE_EVENT_ID' },
          { summary: 'Duplicate of ci41586112', fields: [{ name: 'id', value: 'ci41586112' }, { name: 'magnitude', value: '1.26' }], outcome: 'duplicate', reason: 'E_DUPLICATE_EVENT_ID' },
        ],
        notes: notes(
          'Twenty rows are uploaded and read as raw payloads.',
          'A file batch is pulled as one unit; validation comes after the raw copy is stored.',
          'Collect',
          'No stage has processed the batch yet.',
          'New rows include four malformed and two duplicate entries.',
          'No existing records are touched by the upload.',
          'Nothing to recover; the raw batch is preserved.',
          'The CSV capture is a recorded USGS export with stable ids.',
        ),
      },
      {
        title: 'Silver quarantines six rows',
        arriving: 0,
        counts: { collect: 20, store: 20, clean: 14, analyse: 0, deliver: 0 },
        quarantined: 6,
        states: steps({ clean: 'degraded', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'Silver validates the twenty rows: it accepts fourteen and quarantines six with reason codes.',
          'Four rows fail schema checks and two duplicate an event id already seen.',
          'Clean is degraded because it rejected records, not because it stopped working.',
          'Collect and Store are green; Analyse has not received accepted rows yet.',
          'The six rejected rows are counted and stored in quarantine, never dropped silently; none are left pending.',
          'Existing accepted rows are deduplicated against the same deterministic id.',
          'Inspect the quarantined rows and fix the producer, then re-ingest only the corrected rows.',
          'Quarantine reason codes are part of the Bronze contract.',
        ),
      },
      {
        title: 'A second batch arrives',
        arriving: 18,
        counts: { collect: 38, store: 38, clean: 14, analyse: 14, deliver: 0 },
        quarantined: 6,
        states: steps({ clean: 'degraded', deliver: 'inactive' }),
        synthetic: [
          { summary: 'Row with a missing magnitude', fields: [{ name: 'id', value: 'csv-row-31' }, { name: 'time', value: '2026-12-06T04:01:12Z' }], outcome: 'quarantined', reason: 'E_SCHEMA_MISSING_MAGNITUDE' },
          { summary: 'Duplicate of nc75474211', fields: [{ name: 'id', value: 'nc75474211' }, { name: 'magnitude', value: '1.98' }], outcome: 'duplicate', reason: 'E_DUPLICATE_EVENT_ID' },
          { summary: 'Negative magnitude value', fields: [{ name: 'id', value: 'csv-row-36' }, { name: 'magnitude', value: '-1' }], outcome: 'quarantined', reason: 'E_VALUE_OUT_OF_RANGE' },
        ],
        notes: notes(
          'Eighteen more rows are stored and join the validation queue behind the batch being reviewed.',
          'The producer is still emitting malformed rows, so the queue grows before Clean reaches it.',
          'Clean is still degraded; the new rows are pending, not yet accepted or rejected.',
          'Collect, Store and Analyse are functioning; Deliver is waiting for a closed window.',
          'The three bad rows are waiting at Clean; they are pending, not yet quarantined.',
          'Existing accepted data continues to be aggregated without duplication.',
          'Fix the producer at the source; do not relax validation to clear the amber state.',
          'Quarantined rows remain inspectable through the read-only explorer.',
        ),
      },
      {
        title: 'Quarantine reviewed and drained',
        arriving: 0,
        counts: { collect: 38, store: 38, clean: 29, analyse: 29, deliver: 14 },
        quarantined: 9,
        states: steps({}),
        notes: notes(
          'Clean validates the queued second batch: fifteen accepted and three quarantined, and the queue drains.',
          'No new invalid rows arrive, so Clean returns to green.',
          'None',
          'All five stages are functioning again.',
          'The three bad rows from the second batch are now quarantined with reason codes; nothing is left pending.',
          'The quarantined rows stay recorded as evidence of what failed and why.',
          'Resume ingestion after the producer fix and watch the quarantine count stop rising.',
          'The rejected count is part of the observable state, not a hidden log line.',
        ),
      },
      {
        title: 'Third batch is clean',
        arriving: 16,
        counts: { collect: 54, store: 54, clean: 45, analyse: 45, deliver: 41 },
        quarantined: 9,
        states: steps({}),
        notes: notes(
          'A clean sixteen-row batch passes validation; all sixteen are accepted.',
          'The producer fix removed the malformed values and duplicate ids.',
          'None',
          'Every stage is green.',
          'All new rows are accepted on the first attempt; none are pending or quarantined.',
          'The earlier quarantine remains readable but no longer grows.',
          'No recovery needed; keep the quarantine history for the audit trail.',
          'Reason-code coverage is documented in docs/contracts.',
        ),
      },
      {
        title: 'Steady state',
        arriving: 0,
        counts: { collect: 54, store: 54, clean: 45, analyse: 45, deliver: 45 },
        quarantined: 9,
        states: steps({}),
        notes: notes(
          'The pipeline drains and every accepted record is served.',
          'Accepted counts are stable and no row was dropped.',
          'None',
          'All five stages are functioning.',
          'No new records in the final step.',
          'Every accepted record is accounted for; quarantined rows are still counted separately.',
          'Reset replays the same six first-batch and three second-batch rejects.',
          'Fifty-four records arrived: 45 accepted, 9 quarantined, 0 pending in this scenario.',
        ),
      },
    ],
  },
  backlog: {
    id: 'backlog',
    name: 'Processing backlog',
    source: 'wikimedia.recentchange',
    sourceName: WIKIMEDIA.name,
    transport: WIKIMEDIA.transport,
    seed: 0x5eed0004,
    summary: 'Arrivals outpace processing; Store and Clean queue work while Deliver serves stale data.',
    whatToWatch: 'Counts spread apart across stages, then close again as the queue drains.',
    evidence: 'Recorded Wikimedia burst arrivals; the queue depth is simulated.',
    steps: [
      {
        title: 'A quiet start',
        arriving: 6,
        counts: { collect: 6, store: 0, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ store: 'inactive', clean: 'inactive', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'Six records arrive at a rate the pipeline can handle.',
          'This baseline shows what a current pipeline looks like before the burst.',
          'Collect',
          'Downstream stages are neutral until the first records land.',
          'New records are queued in order.',
          'No existing records yet.',
          'Nothing to recover.',
          'The capture contains bursts much larger than this baseline.',
        ),
      },
      {
        title: 'Arrival rate doubles',
        arriving: 40,
        counts: { collect: 46, store: 6, clean: 0, analyse: 0, deliver: 0 },
        states: steps({ store: 'degraded', clean: 'degraded', analyse: 'inactive', deliver: 'inactive' }),
        notes: notes(
          'Forty records arrive in the next interval while the broker is still committing the first six.',
          'Arrival rate is now higher than the processing rate, so a queue forms.',
          'Store is the first stage to fall behind; Clean is affected by the same input burst.',
          'Collect keeps working and no data is lost; the bottleneck is processing capacity.',
          'New records accumulate in a bounded queue and are still counted.',
          'Existing records stay in order and are committed one by one.',
          'Let the queue drain before adding capacity; do not drop records to catch up.',
          'Delivery semantics documentation covers bounded queues and counted drops.',
        ),
      },
      {
        title: 'Backlog grows',
        arriving: 55,
        counts: { collect: 101, store: 46, clean: 6, analyse: 0, deliver: 0 },
        states: steps({ store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'inactive' }),
        notes: notes(
          'Fifty-five more records arrive and the queue depth keeps rising.',
          'The producer is still faster than the consumer chain.',
          'Store and Clean are degraded; Analyse is starting to wait on Clean.',
          'Collect is green and every stage is still functioning, just behind.',
          'New records are queued; none are dropped silently while the queue is below its bound.',
          'Existing records are processed in arrival order.',
          'Pause the source or add consumer capacity; keep the offset unchanged.',
          'Consumer lag is an observable metric, not a hidden failure.',
        ),
      },
      {
        title: 'Broker queue is deep',
        arriving: 48,
        counts: { collect: 149, store: 101, clean: 46, analyse: 6, deliver: 0 },
        states: steps({ store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'The backlog reaches the dashboard: Deliver has no fresh window to serve.',
          'Every downstream stage is waiting on the one before it, with no direct failure anywhere.',
          'Every stage from Store to Deliver is affected; Collect is still working.',
          'All five stages are functioning; only freshness is degraded.',
          'New records make the queue deeper until the source slows or capacity is added.',
          'Existing data remains readable and is labelled stale rather than shown as current.',
          'Reduce arrival rate or scale the consumer; Drain in order, never reset the offset.',
          'Freshness is reported per stage so the oldest lagging stage is visible.',
        ),
      },
      {
        title: 'Source pauses, drain begins',
        arriving: 0,
        counts: { collect: 149, store: 149, clean: 101, analyse: 46, deliver: 6 },
        states: steps({ store: 'degraded', clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'No new records arrive for one interval, so the queue starts to shrink.',
          'The source pause gives the consumers a chance to catch up.',
          'Store through Deliver remain amber while the backlog drains.',
          'All stages are functioning and no record is lost.',
          'No new records this step; the existing queue is the only work.',
          'Existing records continue in order and are eventually served.',
          'Do not restart the source until the lag stops growing.',
          'The drain is verifiable from per-stage counts closing the gap.',
        ),
      },
      {
        title: 'Store catches up',
        arriving: 0,
        counts: { collect: 149, store: 149, clean: 149, analyse: 101, deliver: 46 },
        states: steps({ clean: 'degraded', analyse: 'degraded', deliver: 'degraded' }),
        notes: notes(
          'Store has committed every received record and Clean has finished its queue.',
          'The backlog is moving downstream one stage at a time.',
          'Clean, Analyse and Deliver are still behind; Store is green.',
          'All stages are functioning; recovery is in progress.',
          'No new records; the queue continues to drain.',
          'Existing records are now all in Silver and older windows are being served.',
          'Keep the source paused until Analyse and Deliver are current.',
          'Per-stage counts show the recovery order without guessing.',
        ),
      },
      {
        title: 'Analysis works through the queue',
        arriving: 0,
        counts: { collect: 149, store: 149, clean: 149, analyse: 149, deliver: 101 },
        states: steps({ deliver: 'degraded' }),
        notes: notes(
          'Analysis has aggregated every accepted record; only the final read is behind.',
          'The read-only projection catches up last because it serves closed windows.',
          'Deliver is the only remaining degraded stage.',
          'Store, Clean and Analyse are green; Collect is green.',
          'No new records in this step.',
          'Existing windows are served as soon as they are committed.',
          'Wait for the projection to catch up; the source can resume once Deliver is current.',
          'The API keeps the previous projection readable throughout.',
        ),
      },
      {
        title: 'Deliver is current again',
        arriving: 0,
        counts: { collect: 149, store: 149, clean: 149, analyse: 149, deliver: 149 },
        states: steps({}),
        notes: notes(
          'Every stage count matches and the pipeline is current.',
          'The backlog fully drained without dropping or reordering a record.',
          'None',
          'All five stages are functioning.',
          'No new records in the final step.',
          'Every one of the 149 records is now served.',
          'Resume the source and watch the lag metric, not just the colour.',
          'This recovery path is what the deterministic scenario reproduces.',
        ),
      },
    ],
  },
};

/** mulberry32, seeded per scenario. Returns numbers in [0, 1). No Math.random anywhere. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dependencyFor(state: StageState): string {
  if (state === 'failed') return 'Direct failure here; stages downstream are affected, not failed.';
  if (state === 'degraded') return 'Affected through its input; still functioning on existing records.';
  if (state === 'inactive') return 'No records have reached it yet.';
  if (state === 'unknown') return 'Not monitored, so its contribution is unknown.';
  return 'Path clear; no downstream impact in this step.';
}

export function buildScenario(id: ScenarioId): PlaygroundStep[] {
  const scenario = SCENARIOS[id];
  if (!scenario) throw new Error(`Unknown playground scenario: ${id}`);
  const source = SOURCES[scenario.source];
  const random = seededRandom(scenario.seed);
  const total = scenario.steps.length;
  let arrivedSoFar = 0;

  return scenario.steps.map((spec, index) => {
    const synthetic = spec.synthetic ?? [];
    const quarantined = spec.quarantined ?? 0;
    const recordedCount = Math.max(0, spec.arriving - synthetic.length);
    const records: PlaygroundRecord[] = [];
    synthetic.forEach((item, i) => {
      records.push({
        key: `${index}-synthetic-${i}`,
        arrivalIndex: arrivedSoFar + records.length,
        label: 'SYNTHETIC',
        provenance: null,
        summary: item.summary,
        fields: item.fields,
        outcome: item.outcome,
        reason: item.reason,
      });
    });
    for (let i = 0; i < recordedCount; i += 1) {
      const fixture = source.records[Math.floor(random() * source.records.length)];
      records.push({
        key: `${index}-recorded-${i}`,
        arrivalIndex: arrivedSoFar + records.length,
        label: 'RECORDED',
        provenance: fixture.provenance,
        summary: fixture.summary,
        fields: fixture.fields,
        outcome: 'accepted',
        reason: null,
      });
    }

    const stages: StageView[] = STAGE_IDS.map(stageId => {
      const state = spec.states[stageId];
      return {
        id: stageId,
        name: stageId.charAt(0).toUpperCase() + stageId.slice(1),
        tech: PIPELINE_STAGES.find(item => item.id === stageId)?.tech ?? stageId,
        purpose: STAGE_PURPOSE[stageId],
        state,
        stateWord: STATE_WORD[state],
        tone: STATE_TONE[state],
        metricLabel: STAGE_METRIC_LABEL[stageId],
        metricValue: `${spec.counts[stageId].toLocaleString('en-US')} records · simulated`,
        evidenceSummary: STAGE_EVIDENCE[id][stageId].summary,
        evidencePath: STAGE_EVIDENCE[id][stageId].path,
        dependency: dependencyFor(state),
      };
    });

    arrivedSoFar += records.length;

    return {
      index,
      total,
      scenario: id,
      title: spec.title,
      source: scenario.source,
      arriving: spec.arriving,
      records,
      counts: spec.counts,
      reconciliation: {
        received: spec.counts.store,
        accepted: spec.counts.clean,
        quarantined,
        pending: Math.max(0, spec.counts.store - spec.counts.clean - quarantined),
        validated: spec.counts.clean + quarantined,
        processed: spec.counts.clean + quarantined > 0,
      },
      stages,
      notes: spec.notes,
    };
  });
}

export { SOURCES };
