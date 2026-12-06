const MAX_BODY_BYTES = 200_000;
export const LABELS = ['STREAMING', 'MICRO_BATCH', 'BATCH', 'UNKNOWN'] as const;
export type Label = typeof LABELS[number];

export type OverrideEntry = {
  id: number;
  actor: string;
  reason: string;
  fromLabel: Label | null;
  toLabel: Label | null;
  recordedAt: string;
  entrySha256: string;
};
export type ActiveOverride = { label: Label; actor: string; reason: string; recordedAt: string; fromLabel: Label | null; entrySha256: string };
export type OverrideState = {
  source: string;
  current: ActiveOverride | null;
  clearedAt: string | null;
  history: OverrideEntry[];
  capacityPerSource: number;
  chainValid: boolean;
  appendOnly: boolean;
};
export type OverrideRequest = { source: string; actor: string; reason: string; fromLabel: Label | null; toLabel: Label | null };

/** A refusal from the API, kept as a status so the UI can distinguish a bad field from a broken chain. */
export class OverrideError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('Invalid text');
  return value;
}
function label(value: unknown): Label | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !(LABELS as readonly string[]).includes(value)) throw new Error('Invalid label');
  return value as Label;
}
function stamp(value: unknown): string {
  if (typeof value !== 'string' || value.length > 40 || !Number.isFinite(Date.parse(value))) throw new Error('Invalid time');
  return value;
}
function count(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Invalid count');
  return value;
}

export function parseOverrideEntry(value: unknown): OverrideEntry {
  const entry = object(value);
  const sha = text(entry.entry_sha256, 64);
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('Invalid entry digest');
  return {
    id: count(entry.id, 1_000_000),
    actor: text(entry.actor, 64),
    reason: text(entry.reason, 500),
    fromLabel: label(entry.from_label),
    toLabel: label(entry.to_label),
    recordedAt: stamp(entry.recorded_at),
    entrySha256: sha
  };
}

export function parseOverrideState(value: unknown, source: string): OverrideState {
  const x = object(value);
  if (x.source !== source) throw new Error('Override response is for another source');
  if (typeof x.append_only !== 'boolean' || !x.append_only) throw new Error('Override store is not append-only');
  if (typeof x.chain_valid !== 'boolean') throw new Error('Invalid chain verdict');
  if (!Array.isArray(x.history) || x.history.length > 200) throw new Error('Invalid history');
  const history = x.history.map(parseOverrideEntry);
  // `current` is the reduced metadata shape, not a history row: it carries `label`, not `to_label`.
  const current = x.current === null || x.current === undefined ? null : parseActiveOverride(x.current);
  if (current && history.length && current.entrySha256 !== history[history.length - 1].entrySha256) throw new Error('Current override is not the newest entry');
  return {
    source,
    current,
    clearedAt: x.cleared_at === null || x.cleared_at === undefined ? null : stamp(x.cleared_at),
    history,
    capacityPerSource: count(x.capacity_per_source, 200),
    chainValid: x.chain_valid,
    appendOnly: x.append_only
  };
}

export const OVERRIDE_BODY_FIELDS = ['source', 'actor', 'reason', 'from_label', 'to_label'] as const;

export function overrideBody(request: OverrideRequest): Record<string, unknown> {
  return {
    source: request.source,
    actor: request.actor.trim(),
    reason: request.reason.trim(),
    from_label: request.fromLabel,
    to_label: request.toLabel
  };
}

/** Validation the UI performs before it writes anything; the API still re-checks every field. */
export function validateOverride(request: OverrideRequest): string | null {
  const actor = request.actor.trim();
  const reason = request.reason.trim();
  if (!actor) return 'An author is required: the audit trail records who made the change.';
  if (actor.length > 64) return 'The author must be 64 characters or fewer.';
  if (!reason) return 'A reason is required: the audit trail records why the label changed.';
  if (reason.length > 500) return 'The reason must be 500 characters or fewer.';
  return null;
}

export function overrideErrorText(status: number, detail: string): string {
  if (status === 503 && /integrity/i.test(detail)) return `The override was refused: the stored history failed its integrity check (${detail}). Nothing was written, and detection keeps its own label until the store is repaired.`;
  if (status === 409) return `The override was refused: this source has no room left in its 200-entry log (${detail}).`;
  if (status === 422) return `The override was refused: the API rejected a field (${detail}). Nothing was written.`;
  if (status === 503) return `The override was refused: the store is not writable (${detail}). Nothing was written.`;
  return `The override did not reach the audit trail (HTTP ${status}: ${detail}). Nothing was written, so the computed label still stands.`;
}

async function readJson(response: Response): Promise<unknown> {
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_BODY_BYTES) throw new Error('Override response too large');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)) as unknown;
}

function detail(body: unknown): string {
  if (body && typeof body === 'object' && !Array.isArray(body) && typeof (body as Record<string, unknown>).detail === 'string') {
    const value = (body as Record<string, unknown>).detail as string;
    return value.slice(0, 200);
  }
  return 'no reason given';
}

export async function loadOverrideState(source: string, signal: AbortSignal): Promise<OverrideState> {
  const response = await fetch(`/api/classification/override?source=${encodeURIComponent(source)}`, { signal, cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await readJson(response).catch(() => null);
  if (!response.ok) throw new OverrideError(response.status, detail(body));
  return parseOverrideState(body, source);
}

export async function submitOverride(request: OverrideRequest, signal: AbortSignal): Promise<OverrideEntry> {
  const response = await fetch('/api/classification/override', {
    method: 'POST', signal, cache: 'no-store', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(overrideBody(request))
  });
  const body = await readJson(response).catch(() => null);
  if (!response.ok) throw new OverrideError(response.status, detail(body));
  return parseOverrideEntry(object(body).entry);
}

export type ReportedLabel = { source: string; label: Label; computedLabel: Label; overrideApplied: boolean; override: ActiveOverride | null };

/** The metadata `/classification` carries under `override`; it has a `label`, not a `to_label`. */
export function parseActiveOverride(value: unknown): ActiveOverride {
  const x = object(value);
  const sha = text(x.entry_sha256, 64);
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('Invalid entry digest');
  const reported = label(x.label);
  if (reported === null) throw new Error('Invalid override label');
  return { label: reported, actor: text(x.actor, 64), reason: text(x.reason, 500), recordedAt: stamp(x.recorded_at), fromLabel: label(x.from_label), entrySha256: sha };
}

/** The `/classification` document, reduced to what the override control needs to show. */
export function parseReported(value: unknown, source: string): ReportedLabel {
  const x = object(value);
  if (x.source !== source) throw new Error('Classification response is for another source');
  if (typeof x.override_applied !== 'boolean') throw new Error('Invalid override verdict');
  const reported = label(x.label);
  const computed = label(x.computed_label === undefined ? x.label : x.computed_label);
  if (reported === null || computed === null) throw new Error('Invalid label');
  const override = x.override_applied ? parseActiveOverride(x.override) : null;
  if (x.override_applied && computed === reported) throw new Error('An applied override must differ from the computed label');
  return { source, label: reported, computedLabel: computed, overrideApplied: x.override_applied, override };
}

/**
 * The computed label and an honest caption, from the single /classification object the panel
 * holds. A failed or pending request is "not reported", never the LABELS value UNKNOWN, so an
 * unavailable fetch is never mistaken for a real classification.
 */
export type ReportedResult =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; data: ReportedLabel };

function failureText(error: unknown): string {
  if (error instanceof OverrideError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'the API did not answer';
}

export function computedLabelView(result: ReportedResult): { value: Label | null; caption: string } {
  if (result.status === 'ready') {
    return {
      value: result.data.computedLabel,
      caption: result.data.overrideApplied
        ? 'computed label from /classification, before the active override'
        : 'computed label from /classification',
    };
  }
  if (result.status === 'error') {
    return { value: null, caption: `not reported: the /classification request failed (${failureText(result.error)})` };
  }
  return { value: null, caption: 'not reported: the /classification response has not arrived yet' };
}

export async function loadReported(source: string, signal: AbortSignal): Promise<ReportedLabel> {
  const response = await fetch(`/api/classification?source=${encodeURIComponent(source)}`, { signal, cache: 'no-store', headers: { Accept: 'application/json' } });
  const body = await readJson(response).catch(() => null);
  if (!response.ok) throw new OverrideError(response.status, detail(body));
  return parseReported(body, source);
}
