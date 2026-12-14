/** Stage names and the real technology behind each one, shared by the landing page and
 * the playground so the architecture is described identically in both. */
export type PipelineStage = { id: string; name: string; tech: string; detail: string };

export const PIPELINE_STAGES: PipelineStage[] = [
  { id: 'collect', name: 'Collect', tech: 'Source adapters', detail: 'SSE push, HTTP poll, CSV or file' },
  { id: 'store', name: 'Store', tech: 'Kafka and Bronze', detail: 'Broker delivery, immutable raw payloads' },
  { id: 'clean', name: 'Clean', tech: 'Silver', detail: 'Parse, validate, deduplicate' },
  { id: 'analyse', name: 'Analyse', tech: 'Gold', detail: 'Windowed aggregates, anomaly checks' },
  { id: 'deliver', name: 'Deliver', tech: 'API and dashboard', detail: 'Read-only projection and evidence' },
];
