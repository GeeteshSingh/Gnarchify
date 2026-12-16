import React, { useEffect, useState } from 'react';
import { Panel, SkeletonRows, State } from '../components';
import { Spinner } from '../ui';
import { useDeferredFlag } from '../motion';
import type { Page, TierId, TierSummary, Column, RecordDetail } from '../explore';
import { DISPLAY_LABELS, downloadExport, loadDetail, loadPage, loadSchema, loadTiers, shownRange } from '../explore';

const EMPTY_FILTERS = { source: '', from: '', to: '', q: '' };

const toIso = (local: string): string => (local ? new Date(local).toISOString() : '');

export function Explore({ initialSource }: { initialSource?: string | null } = {}) {
  const [tiers, setTiers] = useState<TierSummary[] | null>(null);
  const [tier, setTier] = useState<TierId>('bronze');
  const [columns, setColumns] = useState<Column[]>([]);
  const [filters, setFilters] = useState(() => ({ ...EMPTY_FILTERS, source: initialSource ?? '' }));
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState<Page | null>(null);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const showTiersLoading = useDeferredFlag(!tiers && !error);
  const showRecordsLoading = useDeferredFlag(loading && !page);

  useEffect(() => {
    const controller = new AbortController();
    loadTiers(controller.signal).then(setTiers).catch(() => setError('Tier summary unavailable.'));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    loadSchema(tier, controller.signal).then(s => setColumns(s.columns)).catch(() => setColumns([]));
    return () => controller.abort();
  }, [tier]);

  const cursor = cursorStack[cursorStack.length - 1];
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    loadPage({
      tier, source: filters.source, from: toIso(filters.from), to: toIso(filters.to),
      q: filters.q, cursor, limit: 50,
    }, controller.signal)
      .then(result => { setPage(result); setLoading(false); })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error && err.message.includes('422') ? 'This filter is not accepted for the selected tier.' : 'The explorer could not read the API.');
        setPage(null);
        setLoading(false);
      });
    return () => controller.abort();
  }, [tier, filters, cursor]);

  const applied = (event: React.FormEvent) => {
    event.preventDefault();
    setCursorStack([null]);
    setFilters({ ...draft });
  };
  const changeTier = (next: TierId) => { setTier(next); setCursorStack([null]); setExportNote(null); setDetail(null); setDetailError(null); };
  const openDetail = (key: string) => {
    const controller = new AbortController();
    setDetailError(null);
    loadDetail(tier, key, controller.signal).then(setDetail).catch(() => setDetailError('The record detail could not be read.'));
  };
  const cellText = (column: string, value: string | number | null): string =>
    value === null ? (column in DISPLAY_LABELS ? 'not provided' : '') : String(value);
  const current = tiers?.find(t => t.id === tier);
  const sourceOptions = current?.sources ?? [];
  const range = page ? shownRange(page, page.rows.length ? (cursorStack.length - 1) * page.limit : 0) : { start: 0, end: 0 };

  const runExport = async () => {
    setExporting(true);
    setExportNote(null);
    try {
      const result = await downloadExport({
        tier, source: filters.source, from: toIso(filters.from), to: toIso(filters.to),
        q: filters.q, cursor: null, limit: 5000,
      });
      setExportNote(`Downloaded ${result.rows.toLocaleString()} rows${result.truncated ? ' (truncated at the 5,000-row cap)' : ''}.`);
    } catch {
      setExportNote('Export failed. The API did not return a CSV.');
    } finally {
      setExporting(false);
    }
  };

  return <div className="content">
    <Panel title="Representation" aside={tiers ? <span className="small muted">{tiers.reduce((sum, t) => sum + t.rowCount, 0).toLocaleString()} rows across tiers</span> : null}>
      {!tiers && !error && (showTiersLoading ? <SkeletonRows rows={1} label="Loading tiers" /> : null)}
      {error && !tiers && <State kind="error">{error}</State>}
      {tiers && <>
        <div className="seg" role="tablist" aria-label="Data tier">
          {tiers.map(t => <button key={t.id} role="tab" aria-selected={t.id === tier} className={t.id === tier ? 'active' : ''} onClick={() => changeTier(t.id)}>
            {t.label} <span className="small muted num">{t.rowCount.toLocaleString()}</span>
          </button>)}
        </div>
        {current && <p className="small muted tier-semantics" data-testid="tier-summary">{current.semantics.split('. ')[0]}.</p>}
        {current && current.semantics.split('. ').length > 1 && <details className="secondary tier-detail">
          <summary>What this tier means</summary>
          <p className="small muted">{current.semantics}</p>
        </details>}
      </>}
    </Panel>

    <Panel title="Filters">
      <form className="explore-filters" onSubmit={applied}>
        <label className="control"><span>Source</span>
          <select value={draft.source} onChange={e => setDraft({ ...draft, source: e.target.value })}>
            <option value="">All sources</option>
            {sourceOptions.map(s => <option key={s.source} value={s.source}>{s.source} ({s.rowCount.toLocaleString()})</option>)}
          </select>
        </label>
        <label className="control"><span>From</span>
          <input className="field" type="datetime-local" value={draft.from} onChange={e => setDraft({ ...draft, from: e.target.value })} />
        </label>
        <label className="control"><span>To</span>
          <input className="field" type="datetime-local" value={draft.to} onChange={e => setDraft({ ...draft, to: e.target.value })} />
        </label>
        <label className="control"><span>Search {current && !current.searchable ? '(not supported here)' : ''}</span>
          <input className="field" type="search" value={draft.q} maxLength={100} disabled={!current?.searchable}
            title={current?.searchable ? undefined : 'This tier has no text column to search'}
            aria-label={current?.searchable ? undefined : `Search (disabled: ${current?.label ?? 'this tier'} has no text column)`}
            placeholder={current?.searchable ? 'entity or event id contains…' : 'No text column in this tier'}
            onChange={e => setDraft({ ...draft, q: e.target.value })} />
        </label>
        <button className="action" type="submit">Apply filters</button>
        <button className="action" type="button" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setCursorStack([null]); }}>Reset</button>
      </form>
      <p className="small muted">Time range filters on event time. Empty dates use a bounded 30-day window. Limits are server-enforced; the client cannot request more than 100 rows per page.</p>
    </Panel>

    {(detail || detailError) && <Panel title="Record detail" aside={detail ? <span className="small muted">{detail.source}</span> : null}>
      {detailError && <State kind="error">{detailError}</State>}
      {detail && <>
        <p className="small muted">One bounded record. Only the sanitised display fields below are retained; the raw payload is not shown.</p>
        <dl className="record-detail">
          {detail.fields.map(field => <React.Fragment key={field.name}>
            <dt>{field.label}</dt><dd className={field.value === null ? 'muted' : 'mono-cell'}>{field.value === null ? 'not provided' : String(field.value)}</dd>
          </React.Fragment>)}
          <dt>Event time</dt><dd className="mono-cell">{detail.eventTime}</dd>
          <dt>Ingest time</dt><dd className="mono-cell">{detail.ingestTime}</dd>
        </dl>
        <button className="action small" type="button" onClick={() => setDetail(null)}>Close detail</button>
      </>}
    </Panel>}

    <Panel title="Records" aside={(page || (loading && showRecordsLoading)) ? <span className="small muted num">{loading && page ? <><Spinner label="Refreshing records" /> </> : null}{page ? <>{page.total.toLocaleString()} matching · {page.measuredMs} ms</> : 'Loading records…'}</span> : null}>
      <div className="explore-toolbar">
        <button className="action" onClick={runExport} disabled={exporting || !page || page.total === 0}
          title={exporting ? 'An export is already running' : !page ? 'Wait for the first page of records' : page.total === 0 ? 'No matching records to export' : undefined}
          aria-label={exporting ? 'Export CSV (an export is already running)' : !page ? 'Export CSV (waiting for records)' : page.total === 0 ? 'Export CSV (no matching records)' : undefined}
        >{exporting ? <><Spinner label="Exporting CSV" /> Exporting…</> : 'Export CSV (max 5,000)'}</button>
        {exportNote && <span className="small" role="status">{exportNote}</span>}
      </div>
      {loading && !page && showRecordsLoading && <SkeletonRows rows={6} label="Loading records" />}
      {error && <State kind="error">{error}</State>}
      {!loading && page && page.rows.length === 0 && <State kind="empty">No records match these filters. Widen the time range, clear search, or pick another tier.</State>}
      {page && page.rows.length > 0 && <>
        <div className="table-scroll" role="group" aria-label="Scrollable records table" tabIndex={0}>
          <table className="data-table explore-table">
            <caption className="visually-hidden">{page.label} records, {range.start} to {range.end} of {page.total}</caption>
            <thead><tr>{page.columns.map(column => <th key={column} scope="col">{column}</th>)}{tier !== 'gold' && <th scope="col">Detail</th>}</tr></thead>
            <tbody>{page.rows.map((row, index) => <tr key={String(row[page.columns[0]] ?? index)}>
              {page.columns.map((column, cell) => cell === 0
                ? <th key={column} scope="row" className="mono-cell">{cellText(column, row[column])}</th>
                : <td key={column} className={row[column] === null && column in DISPLAY_LABELS ? 'small muted' : 'mono-cell'}>{cellText(column, row[column])}</td>)}
              {tier !== 'gold' && <td>
                <button className="action small" type="button"
                  aria-label={`View detail for ${String(row[tier === 'bronze' ? 'event_id' : 'entity_id'] ?? '')}`}
                  onClick={() => openDetail(String(row[tier === 'bronze' ? 'event_id' : 'entity_id'] ?? ''))}>View</button>
              </td>}
            </tr>)}</tbody>
          </table>
        </div>
        <div className="pager">
          <button className="action" disabled={cursorStack.length <= 1} title={cursorStack.length <= 1 ? 'This is the first page' : undefined} aria-label={cursorStack.length <= 1 ? 'Previous (already on the first page)' : undefined} onClick={() => setCursorStack(stack => stack.slice(0, -1))}>Previous</button>
          <span className="small muted num" role="status">Showing {range.start.toLocaleString()}–{range.end.toLocaleString()} of {page.total.toLocaleString()}{page.nextCursor ? ' · more pages' : ' · last page'}</span>
          <button className="action" disabled={!page.nextCursor} title={!page.nextCursor ? 'This is the last page' : undefined} aria-label={!page.nextCursor ? 'Next (already on the last page)' : undefined} onClick={() => page.nextCursor && setCursorStack(stack => [...stack, page.nextCursor])}>Next</button>
        </div>
      </>}
    </Panel>

    <details className="secondary schema-detail">
      <summary>Schema · {columns.length} column{columns.length === 1 ? '' : 's'}</summary>
      <div className="secondary-body">
        {columns.length === 0 ? <State kind="empty">No schema recorded for this tier.</State> :
          <table className="data-table schema-table">
            <caption className="visually-hidden">Columns in the {tier} tier</caption>
            <thead><tr><th scope="col">Column</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
            <tbody>{columns.map(column => <tr key={column.name}>
              <th scope="row">{column.name}</th><td className="small">{column.type}</td><td className="small muted">{column.description}</td>
            </tr>)}</tbody>
          </table>}
      </div>
    </details>
  </div>;
}
