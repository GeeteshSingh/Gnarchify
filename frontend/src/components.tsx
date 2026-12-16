import React, { useEffect, useId, useState } from 'react';
import { barHeight, columnScale, thresholdLabel } from './chart.ts';

export type Status = 'healthy' | 'failed' | 'degraded' | 'unknown';

const WORDS: Record<Status, string> = { healthy: 'Healthy', failed: 'Failed', degraded: 'Degraded', unknown: 'Unknown' };
const ICONS: Record<Status, string> = { healthy: '●', failed: '✕', degraded: '▲', unknown: '?' };

export function statusFromProbe(status: string): Status {
  if (['ok', 'readable', 'reachable', 'recent_ack', 'progressing', 'quiet'].includes(status)) return 'healthy';
  if (['failed', 'unavailable'].includes(status)) return 'failed';
  if (['degraded', 'retrying', 'rejected', 'stale', 'warning'].includes(status)) return 'degraded';
  return 'unknown';
}

export function StatusTag({ status, word }: { status: Status; word?: string }) {
  return (
    <span className={`tag ${status}`}>
      <span aria-hidden="true" className="tag-icon">{ICONS[status]}</span>
      {word ?? WORDS[status]}
    </span>
  );
}

export function Panel({ title, aside, children, id, className }: { title?: string; aside?: React.ReactNode; children: React.ReactNode; id?: string; className?: string }) {
  return (
    <section className={className ? `panel ${className}` : 'panel'} id={id} aria-label={title}>
      {(title || aside) && <div className="panel-head">{title && <h2>{title}</h2>}<span className="spacer" />{aside}</div>}
      {children}
    </section>
  );
}

/** Skeleton primitives for asynchronous data panels. Shaped like the content they replace
 * (a title line plus aligned rows) so arriving content does not shift the layout. Only render
 * these on first load after the deferral window; a background refresh keeps real content. */
export function Skeleton({ className }: { className?: string }) {
  return <span className={`skeleton ${className ?? ''}`.trim()} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 4, label }: { rows?: number; label?: string }) {
  return <div className="skeleton-rows" role="status" aria-label={label ?? 'Loading data'}>
    <span className="visually-hidden">{label ?? 'Loading data'}</span>
    {Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index}>
      <Skeleton className="skeleton-cell skeleton-cell-wide" />
      <Skeleton className="skeleton-cell" />
      <Skeleton className="skeleton-cell skeleton-cell-narrow" />
    </div>)}
  </div>;
}

export function Kv({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="kv"><span className="muted">{label}</span><span>{children}</span></div>;
}

export function State({ kind, children }: { kind: 'loading' | 'error' | 'empty'; children: React.ReactNode; retry?: () => void }) {
  return <p className={`state-note ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>;
}

export type Bar = { label: string; value: number };

const CHART_WIDTH = 820;
const PAD = { top: 12, right: 16, bottom: 44, left: 56 };
const PLOT_W = CHART_WIDTH - PAD.left - PAD.right;
const DENSE_QUERY = '(min-width: 1280px)';

/** Shorter plot on wide desktop while type keeps its 11px viewBox size (width-driven). */
function useChartHeight(regular: number, dense: number): number {
  const [height, setHeight] = useState(regular);
  useEffect(() => {
    const query = window.matchMedia(DENSE_QUERY);
    const sync = () => setHeight(query.matches ? dense : regular);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [regular, dense]);
  return height;
}

function usePlotClip(height: number) {
  const raw = useId();
  const id = `plot-${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return { id, rect: <clipPath id={id}><rect x={PAD.left} y={PAD.top} width={PLOT_W} height={height - PAD.top - PAD.bottom} /></clipPath> };
}

/** Single-series column chart: labelled axes, gridlines, no other decoration. */
export function ColumnChart({ bars, unit, height: regular = 220, axisTitle }: { bars: Bar[]; unit: string; height?: number; axisTitle?: string }) {
  const height = useChartHeight(regular, 160);
  const plotH = height - PAD.top - PAD.bottom;
  const { top, ticks } = columnScale(Math.max(1, ...bars.map(b => b.value)));
  const slot = PLOT_W / Math.max(1, bars.length);
  const barW = Math.max(2, Math.min(28, slot * 0.62));
  const labelEvery = Math.max(1, Math.ceil(bars.length / 8));
  const clip = usePlotClip(height);
  return (
    <div className="chart-scroll" role="group" aria-label="Scrollable chart" tabIndex={0}>
    <svg className="chart" viewBox={`0 0 ${CHART_WIDTH} ${height}`} role="img" aria-label={`Event-time counts per window, ${unit}`} preserveAspectRatio="xMidYMid meet">
      <defs>{clip.rect}</defs>
      {ticks.map(t => {
        const y = PAD.top + plotH - (t / top) * plotH;
        return <g key={t}><line className="gridline" x1={PAD.left} x2={CHART_WIDTH - PAD.right} y1={y} y2={y} /><text className="axis-text" x={PAD.left - 8} y={y + 4} textAnchor="end">{t.toLocaleString()}</text></g>;
      })}
      <g clipPath={`url(#${clip.id})`}>
        {bars.map((bar, index) => {
          const h = barHeight(bar.value, top, plotH);
          const x = PAD.left + index * slot + (slot - barW) / 2;
          return <g key={bar.label}>
            <rect className="bar" x={x} y={PAD.top + plotH - h} width={barW} height={h} rx={3}><title>{`${bar.label}: ${bar.value.toLocaleString()}`}</title></rect>
          </g>;
        })}
      </g>
      {bars.map((bar, index) => index % labelEvery === 0 && (
        <text key={`l-${bar.label}`} className="axis-text" x={PAD.left + index * slot + slot / 2} y={height - 26} textAnchor="middle">{bar.label}</text>
      ))}
      <text className="axis-title" x={PAD.left} y={height - 4} textAnchor="start">{axisTitle ?? 'Event minute (UTC)'}</text>
    </svg>
    </div>
  );
}

export type ScorePoint = { label: string; score: number; flagged: boolean; count: number };

/** Anomaly-score bars against a threshold line; flagged windows are marked in the failure colour. */
export function AnomalyChart({ points, threshold, height: regular = 200 }: { points: ScorePoint[]; threshold: number; height?: number }) {
  const height = useChartHeight(regular, 150);
  const plotH = height - PAD.top - PAD.bottom;
  const { top, ticks } = columnScale(Math.max(threshold, ...points.map(p => Math.abs(p.score))));
  const slot = PLOT_W / Math.max(1, points.length);
  const barW = Math.max(2, Math.min(22, slot * 0.6));
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  const thresholdY = PAD.top + plotH - (threshold / top) * plotH;
  const clip = usePlotClip(height);
  return (
    <div className="chart-scroll" role="group" aria-label="Scrollable chart" tabIndex={0}>
    <svg className="chart" viewBox={`0 0 ${CHART_WIDTH} ${height}`} role="img" aria-label={`Anomaly score per scored window against a threshold of ${threshold}`} preserveAspectRatio="xMidYMid meet">
      <defs>{clip.rect}</defs>
      {ticks.map(t => {
        const y = PAD.top + plotH - (t / top) * plotH;
        return <g key={t}><line className="gridline" x1={PAD.left} x2={CHART_WIDTH - PAD.right} y1={y} y2={y} /><text className="axis-text" x={PAD.left - 8} y={y + 4} textAnchor="end">{t.toLocaleString()}</text></g>;
      })}
      <g clipPath={`url(#${clip.id})`}>
        {points.map((point, index) => {
          const h = barHeight(Math.abs(point.score), top, plotH);
          const x = PAD.left + index * slot + (slot - barW) / 2;
          return <rect key={point.label} className={`bar ${point.flagged ? 'bar-flagged' : ''}`} x={x} y={PAD.top + plotH - h} width={barW} height={h} rx={3}>
            <title>{`${point.label}: score ${point.score.toFixed(2)}${point.flagged ? ' · flagged' : ''} · ${point.count.toLocaleString()} events`}</title>
          </rect>;
        })}
        <line className="threshold-line" x1={PAD.left} x2={CHART_WIDTH - PAD.right} y1={thresholdY} y2={thresholdY} />
      </g>
      {(() => { const place = thresholdLabel(thresholdY, PAD.top, PAD.top + plotH); return <text className="threshold-label" x={CHART_WIDTH - PAD.right} y={place.y} textAnchor="end">{`threshold ${threshold}`}</text>; })()}
      {points.map((point, index) => index % labelEvery === 0 && (
        <text key={`l-${point.label}`} className="axis-text" x={PAD.left + index * slot + slot / 2} y={height - 26} textAnchor="middle">{point.label}</text>
      ))}
      <text className="axis-title" x={PAD.left} y={height - 4} textAnchor="start">Event minute (UTC) · anomaly score</text>
    </svg>
    </div>
  );
}

/** Accessible data table that mirrors any chart, so no value is chart-only. */
export function ChartTable({ caption, bars }: { caption: string; bars: Bar[] }) {
  return (
    <details className="chart-table">
      <summary>Data table: {caption}</summary>
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr><th scope="col">Window</th><th scope="col">Value</th></tr></thead>
        <tbody>{bars.map(bar => <tr key={bar.label}><td>{bar.label}</td><td className="num">{bar.value}</td></tr>)}</tbody>
      </table>
    </details>
  );
}

/** A server-reported error tail: one honest line, with the full multi-line tail on demand. */
export function LastError({ text }: { text: string }) {
  const lines = text.split('\n');
  const oneLine = lines.map(l => l.trim()).filter(Boolean).join(' ');
  if (lines.length <= 1) return <span className="error-tail hash">{oneLine}</span>;
  return <details className="error-tail">
    <summary><span className="hash">{oneLine}</span></summary>
    <pre className="error-tail-full">{text}</pre>
  </details>;
}
