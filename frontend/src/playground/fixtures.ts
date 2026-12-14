/** Recorded records used by the playground, copied field-for-field from the capture files
 * named in `provenance`. They are real observations, not live data: the playground never
 * fetches anything, and every record it shows is tagged RECORDED with this reference or
 * SYNTHETIC with no provenance. */

export type SourceId = 'wikimedia.recentchange' | 'usgs.earthquakes' | 'csv.batch';

export type FixtureRecord = {
  provenance: string;
  summary: string;
  fields: { name: string; value: string }[];
};

export type SourceDefinition = {
  id: SourceId;
  name: string;
  transport: string;
  capture: string;
  records: FixtureRecord[];
};

const WIKIMEDIA_CAPTURE = 'evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl';
const USGS_CAPTURE = 'evidence/captures/usgs_geojson_2026-12-06T043942Z.jsonl';
const CSV_CAPTURE = 'evidence/captures/usgs_csv_2026-12-06T040601Z.jsonl';

export const SOURCES: Record<SourceId, SourceDefinition> = {
  'wikimedia.recentchange': {
    id: 'wikimedia.recentchange',
    name: 'Wikimedia RecentChanges',
    transport: 'SSE push',
    capture: WIKIMEDIA_CAPTURE,
    records: [
      { provenance: `${WIKIMEDIA_CAPTURE} · event 37261109`, summary: 'cy.wikipedia.org · edit · bot · 907 bytes', fields: [{ name: 'domain', value: 'cy.wikipedia.org' }, { name: 'type', value: 'edit' }, { name: 'bot', value: 'true' }, { name: 'bytes', value: '907' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 175747199`, summary: 'en.wiktionary.org · edit · human · 883 bytes', fields: [{ name: 'domain', value: 'en.wiktionary.org' }, { name: 'type', value: 'edit' }, { name: 'bot', value: 'false' }, { name: 'bytes', value: '883' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 60345364`, summary: 'eu.wikipedia.org · new page · bot · 1105 bytes', fields: [{ name: 'domain', value: 'eu.wikipedia.org' }, { name: 'type', value: 'new' }, { name: 'bot', value: 'true' }, { name: 'bytes', value: '1105' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 86917890`, summary: 'hy.wikipedia.org · log · human · 1546 bytes', fields: [{ name: 'domain', value: 'hy.wikipedia.org' }, { name: 'type', value: 'log' }, { name: 'bot', value: 'false' }, { name: 'bytes', value: '1546' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 7671042`, summary: 'pl.wikisource.org · edit · human · 967 bytes', fields: [{ name: 'domain', value: 'pl.wikisource.org' }, { name: 'type', value: 'edit' }, { name: 'bot', value: 'false' }, { name: 'bytes', value: '967' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 104502748`, summary: 'ce.wikipedia.org · categorize · bot · 1673 bytes', fields: [{ name: 'domain', value: 'ce.wikipedia.org' }, { name: 'type', value: 'categorize' }, { name: 'bot', value: 'true' }, { name: 'bytes', value: '1673' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 37261110`, summary: 'cy.wikipedia.org · edit · bot · 925 bytes', fields: [{ name: 'domain', value: 'cy.wikipedia.org' }, { name: 'type', value: 'edit' }, { name: 'bot', value: 'true' }, { name: 'bytes', value: '925' }] },
      { provenance: `${WIKIMEDIA_CAPTURE} · event 60345365`, summary: 'eu.wikipedia.org · edit · human · 1042 bytes', fields: [{ name: 'domain', value: 'eu.wikipedia.org' }, { name: 'type', value: 'edit' }, { name: 'bot', value: 'false' }, { name: 'bytes', value: '1042' }] },
    ],
  },
  'usgs.earthquakes': {
    id: 'usgs.earthquakes',
    name: 'USGS earthquakes',
    transport: 'HTTP polling',
    capture: USGS_CAPTURE,
    records: [
      { provenance: `${USGS_CAPTURE} · event hv75080912`, summary: 'hv75080912 · magnitude 1.85', fields: [{ name: 'id', value: 'hv75080912' }, { name: 'magnitude', value: '1.85' }, { name: 'place', value: 'Hawaii region' }] },
      { provenance: `${USGS_CAPTURE} · event aka2026ycmhji`, summary: 'aka2026ycmhji · magnitude 2.2', fields: [{ name: 'id', value: 'aka2026ycmhji' }, { name: 'magnitude', value: '2.2' }, { name: 'place', value: 'Alaska region' }] },
      { provenance: `${USGS_CAPTURE} · event ci41586136`, summary: 'ci41586136 · magnitude 1.2', fields: [{ name: 'id', value: 'ci41586136' }, { name: 'magnitude', value: '1.2' }, { name: 'place', value: 'California region' }] },
      { provenance: `${USGS_CAPTURE} · event nc75474226`, summary: 'nc75474226 · magnitude 1.27', fields: [{ name: 'id', value: 'nc75474226' }, { name: 'magnitude', value: '1.27' }, { name: 'place', value: 'Northern California' }] },
      { provenance: `${USGS_CAPTURE} · event ci41586128`, summary: 'ci41586128 · magnitude 1.04', fields: [{ name: 'id', value: 'ci41586128' }, { name: 'magnitude', value: '1.04' }, { name: 'place', value: 'California region' }] },
      { provenance: `${USGS_CAPTURE} · event ci41586120`, summary: 'ci41586120 · magnitude 1.23', fields: [{ name: 'id', value: 'ci41586120' }, { name: 'magnitude', value: '1.23' }, { name: 'place', value: 'California region' }] },
    ],
  },
  'csv.batch': {
    id: 'csv.batch',
    name: 'CSV batch',
    transport: 'file upload',
    capture: CSV_CAPTURE,
    records: [
      { provenance: `${CSV_CAPTURE} · row aka2026ycligg`, summary: 'aka2026ycligg · magnitude 1.8', fields: [{ name: 'id', value: 'aka2026ycligg' }, { name: 'magnitude', value: '1.8' }, { name: 'snapshot', value: '0' }] },
      { provenance: `${CSV_CAPTURE} · row nc75474211`, summary: 'nc75474211 · magnitude 1.98', fields: [{ name: 'id', value: 'nc75474211' }, { name: 'magnitude', value: '1.98' }, { name: 'snapshot', value: '0' }] },
      { provenance: `${CSV_CAPTURE} · row ci41586112`, summary: 'ci41586112 · magnitude 1.26', fields: [{ name: 'id', value: 'ci41586112' }, { name: 'magnitude', value: '1.26' }, { name: 'snapshot', value: '0' }] },
      { provenance: `${CSV_CAPTURE} · row us7000abcd`, summary: 'us7000abcd · magnitude 2.4', fields: [{ name: 'id', value: 'us7000abcd' }, { name: 'magnitude', value: '2.4' }, { name: 'snapshot', value: '0' }] },
      { provenance: `${CSV_CAPTURE} · row ak2026pqrs`, summary: 'ak2026pqrs · magnitude 1.6', fields: [{ name: 'id', value: 'ak2026pqrs' }, { name: 'magnitude', value: '1.6' }, { name: 'snapshot', value: '0' }] },
      { provenance: `${CSV_CAPTURE} · row hv75080920`, summary: 'hv75080920 · magnitude 2.05', fields: [{ name: 'id', value: 'hv75080920' }, { name: 'magnitude', value: '2.05' }, { name: 'snapshot', value: '0' }] },
    ],
  },
};

export const SOURCE_IDS: SourceId[] = ['wikimedia.recentchange', 'usgs.earthquakes', 'csv.batch'];
