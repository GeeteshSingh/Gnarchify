const MAX_RESPONSE_BYTES = 400_000;

export type TierId = 'bronze' | 'silver' | 'gold';
export type Column = { name: string; type: string; description: string };
export type TierSummary = {
  id: TierId; label: string; semantics: string; rowCount: number; searchable: boolean;
  sources: { source: string; rowCount: number }[];
};
export type Page = {
  tier: TierId; label: string; semantics: string; source: string | null;
  from: string; to: string; q: string | null; limit: number;
  columns: string[]; rows: Record<string, string | number | null>[];
  total: number; nextCursor: string | null; measuredMs: number;
};
export const DISPLAY_LABELS: Record<string, string> = {
  page_title: 'Page title', namespace: 'Namespace', change_type: 'Change type',
  bot: 'Bot', minor: 'Minor edit', comment: 'Comment',
  place: 'Place', magnitude: 'Magnitude', magnitude_type: 'Magnitude type',
  depth_km: 'Depth (km)', alert: 'Alert level', csv_columns: 'Columns',
};
export type RecordDetail = {
  tier: TierId; source: string; eventId: string | null; entityId: string | null;
  eventTime: string; ingestTime: string;
  fields: { name: string; label: string; type: string; value: string | number | null }[];
};
export type ExploreQuery = {
  tier: TierId; source: string; from: string; to: string; q: string; cursor: string | null;
  limit?: number;
};

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid API object');
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 500): string {
  if (typeof value !== 'string' || value.length > max) throw new Error('Invalid text');
  return value;
}
function integer(value: unknown, max = 1_000_000_000): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Invalid count');
  return value;
}
function tierId(value: unknown): TierId {
  if (value !== 'bronze' && value !== 'silver' && value !== 'gold') throw new Error('Invalid tier');
  return value;
}

async function readBounded(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  const body = await response.text();
  if (body.length > MAX_RESPONSE_BYTES) throw new Error('Response too large');
  return JSON.parse(body);
}

export function parseTiers(value: unknown): TierSummary[] {
  const x = obj(value);
  if (!Array.isArray(x.tiers) || x.tiers.length !== 3) throw new Error('Invalid tiers');
  return x.tiers.map((entry: unknown) => {
    const t = obj(entry);
    if (!Array.isArray(t.sources) || typeof t.searchable !== 'boolean') throw new Error('Invalid tier');
    return {
      id: tierId(t.id), label: text(t.label, 40), semantics: text(t.semantics, 400),
      rowCount: integer(t.row_count), searchable: t.searchable,
      sources: t.sources.map((s: unknown) => {
        const source = obj(s);
        return { source: text(source.source, 80), rowCount: integer(source.row_count) };
      }),
    };
  });
}

export function parsePage(value: unknown): Page {
  const x = obj(value);
  if (!Array.isArray(x.columns) || !Array.isArray(x.rows) || x.columns.length === 0) throw new Error('Invalid page');
  const columns = x.columns.map((name: unknown) => text(name, 60));
  const limit = integer(x.limit, 100);
  if (limit < 1 || x.rows.length > limit || x.rows.length > 100) throw new Error('Invalid page size');
  const rows = x.rows.map((entry: unknown) => {
    const row = obj(entry);
    const out: Record<string, string | number | null> = {};
    for (const column of columns) {
      const cell = row[column];
      if (cell !== null && typeof cell !== 'string' && !(typeof cell === 'number' && Number.isFinite(cell))) throw new Error('Invalid cell');
      out[column] = cell as string | number | null;
    }
    return out;
  });
  if (x.next_cursor !== null && (typeof x.next_cursor !== 'string' || x.next_cursor.length > 512)) throw new Error('Invalid cursor');
  return {
    tier: tierId(x.tier), label: text(x.label, 40), semantics: text(x.semantics, 400),
    source: x.source === null ? null : text(x.source, 80), from: text(x.from, 40), to: text(x.to, 40),
    q: x.q === null ? null : text(x.q, 100), limit, columns, rows,
    total: integer(x.total), nextCursor: x.next_cursor as string | null,
    measuredMs: typeof x.measured_ms === 'number' && Number.isFinite(x.measured_ms) ? x.measured_ms : 0,
  };
}

export function parseSchema(value: unknown): { tier: TierId; columns: Column[]; searchable: boolean } {
  const x = obj(value);
  if (!Array.isArray(x.columns) || typeof x.searchable !== 'boolean') throw new Error('Invalid schema');
  return {
    tier: tierId(x.tier), searchable: x.searchable,
    columns: x.columns.map((entry: unknown) => {
      const c = obj(entry);
      return { name: text(c.name, 60), type: text(c.type, 20), description: text(c.description, 240) };
    }),
  };
}

export function buildExploreQuery(query: ExploreQuery): string {
  const params = new URLSearchParams();
  if (query.source) params.set('source', query.source);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.q) params.set('q', query.q);
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.limit) params.set('limit', String(query.limit));
  const suffix = params.toString();
  return `/api/explore/${encodeURIComponent(query.tier)}${suffix ? '?' + suffix : ''}`;
}

export function shownRange(page: Page, offset: number): { start: number; end: number } {
  const start = page.rows.length === 0 ? 0 : offset + 1;
  return { start, end: offset + page.rows.length };
}

export async function loadTiers(signal: AbortSignal): Promise<TierSummary[]> {
  return parseTiers(await readBounded('/api/explore/tiers', signal));
}

export async function loadPage(query: ExploreQuery, signal: AbortSignal): Promise<Page> {
  return parsePage(await readBounded(buildExploreQuery(query), signal));
}

export async function loadSchema(tier: TierId, signal: AbortSignal): Promise<{ tier: TierId; columns: Column[]; searchable: boolean }> {
  return parseSchema(await readBounded(`/api/explore/${encodeURIComponent(tier)}/schema`, signal));
}

export async function downloadExport(query: ExploreQuery): Promise<{ rows: number; truncated: boolean }> {
  const url = buildExploreQuery({ ...query, cursor: null, limit: 5000 })
    .replace(`/api/explore/${encodeURIComponent(query.tier)}`,
      `/api/explore/${encodeURIComponent(query.tier)}/export.csv`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Export failed: ${response.status}`);
  const rows = Number(response.headers.get('X-Livelens-Rows'));
  const truncated = response.headers.get('X-Livelens-Truncated') === 'true';
  const blob = await response.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `livelens-${query.tier}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  return { rows: Number.isSafeInteger(rows) ? rows : 0, truncated };
}

export function parseDetail(value: unknown): RecordDetail {
  const x = obj(value);
  if (!Array.isArray(x.fields) || x.fields.length > 16) throw new Error('Invalid detail');
  const fields = x.fields.map((entry: unknown) => {
    const field = obj(entry);
    const cell = field.value;
    if (cell !== null && typeof cell !== 'string' && !(typeof cell === 'number' && Number.isFinite(cell))) throw new Error('Invalid field value');
    return { name: text(field.name, 40), label: text(field.label, 60), type: text(field.type, 20),
      value: cell as string | number | null };
  });
  return {
    tier: tierId(x.tier), source: text(x.source, 80),
    eventId: x.event_id === null ? null : text(x.event_id, 80),
    entityId: x.entity_id === null ? null : text(x.entity_id, 80),
    eventTime: text(x.event_time, 40), ingestTime: text(x.ingest_time, 40), fields,
  };
}

export async function loadDetail(tier: TierId, key: string, signal: AbortSignal): Promise<RecordDetail> {
  return parseDetail(await readBounded(`/api/explore/${encodeURIComponent(tier)}/record/${encodeURIComponent(key)}`, signal));
}
