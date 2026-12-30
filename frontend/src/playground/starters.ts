import type { Design } from './checker.ts';

export type Starter = { id: string; label: string; blurb: string; design: Design };

/** Starter architectures a reader can load and then modify. Values are illustrative,
 * chosen so each one exercises a different path through the rule set. */
export const STARTERS: Starter[] = [
  {
    id: 'csv-batch',
    label: 'Bounded CSV batch with file buffer',
    blurb: 'A one-shot batch over an uploaded file: no broker, no consumer loop, a file acts as the staging area.',
    design: {
      name: 'Bounded CSV batch with file buffer',
      sourceType: 'static_file', workload: 'bounded_batch',
      eventRate: 5000, eventBytes: 512, latency: 'batch', retentionDays: 30,
      engine: 'none', buffering: 'file', schemaValidation: true,
      deduplication: false, checkpointing: false, errorHandling: 'quarantine', storage: 'parquet',
      timeSemantics: 'processing_time', lateEventPolicy: 'none', identityStrategy: 'unspecified',
      deliveryGuarantee: 'at_least_once', processingIdempotent: null, sinkTransactional: null,
      brokerRetentionGb: null, batchDurationSeconds: null, batchTotalEvents: null, executionsPerDay: null, dutyCyclePercent: null,
    },
  },
  {
    id: 'sse-kafka-spark',
    label: 'Continuous SSE with Kafka and Spark',
    blurb: 'A live push feed buffered on Kafka and processed by a checkpointed Spark stream with exactly-once claims backed by evidence.',
    design: {
      name: 'Continuous SSE with Kafka and Spark',
      sourceType: 'push_stream', workload: 'streaming',
      eventRate: 2500, eventBytes: 2048, latency: 'realtime', retentionDays: 2,
      engine: 'spark', buffering: 'kafka', schemaValidation: true,
      deduplication: true, checkpointing: true, errorHandling: 'quarantine', storage: 'parquet',
      timeSemantics: 'event_time', lateEventPolicy: 'side_output', identityStrategy: 'deterministic_key',
      deliveryGuarantee: 'exactly_once', processingIdempotent: true, sinkTransactional: true,
      brokerRetentionGb: 1200, batchDurationSeconds: null, batchTotalEvents: null, executionsPerDay: null, dutyCyclePercent: null,
    },
  },
  {
    id: 'polling-python',
    label: 'Polling API with a Python consumer',
    blurb: 'A polled API processed in micro-batches by a single Python consumer. Deliberately under-specified to show what the checker flags.',
    design: {
      name: 'Polling API with a Python consumer',
      sourceType: 'polling_api', workload: 'micro_batch',
      eventRate: 300, eventBytes: 3000, latency: 'near_realtime', retentionDays: 1,
      engine: 'python_consumer', buffering: 'file', schemaValidation: false,
      deduplication: true, checkpointing: false, errorHandling: 'drop', storage: 'sqlite',
      timeSemantics: 'event_time', lateEventPolicy: 'none', identityStrategy: 'none',
      deliveryGuarantee: 'at_least_once', processingIdempotent: null, sinkTransactional: null,
      brokerRetentionGb: null, batchDurationSeconds: null, batchTotalEvents: null, executionsPerDay: null, dutyCyclePercent: null,
    },
  },
  {
    id: 'memory-stream',
    label: 'High-rate stream with in-memory buffering',
    blurb: 'A fast push feed held only in process memory. The failing reference design for a high rate with no recovery or late-event handling.',
    design: {
      name: 'High-rate stream with in-memory buffering',
      sourceType: 'push_stream', workload: 'streaming',
      eventRate: 6000, eventBytes: 300, latency: 'realtime', retentionDays: 0,
      engine: 'python_consumer', buffering: 'in_memory', schemaValidation: false,
      deduplication: true, checkpointing: false, errorHandling: 'drop', storage: 'none',
      timeSemantics: 'event_time', lateEventPolicy: 'none', identityStrategy: 'none',
      deliveryGuarantee: 'at_least_once', processingIdempotent: null, sinkTransactional: null,
      brokerRetentionGb: null, batchDurationSeconds: null, batchTotalEvents: null, executionsPerDay: null, dutyCyclePercent: null,
    },
  },
];

export const DEFAULT_DESIGN: Design = STARTERS[0].design;

export const EMPTY_VOLUME = { rate: '' as string, bytes: '' as string, retention: '' as string, capacity: '' as string };
