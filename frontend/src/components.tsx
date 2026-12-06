import React from 'react';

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

export function Panel({ title, aside, children, id }: { title?: string; aside?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section className="panel" id={id} aria-label={title}>
      {(title || aside) && <div className="panel-head">{title && <h2>{title}</h2>}<span className="spacer" />{aside}</div>}
      {children}
    </section>
  );
}

export function Kv({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="kv"><span className="muted">{label}</span><span>{children}</span></div>;
}

export function State({ kind, children }: { kind: 'loading' | 'error' | 'empty'; children: React.ReactNode; retry?: () => void }) {
  return <p className={`state-note ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>;
}

export type Bar = { label: string; value: number };

/** Single-series column chart: labelled axes, gridlines, no other decoration. */
export function ColumnChart({ bars, unit, height = 220 }: { bars: Bar[]; unit: string; height?: number }) {
  const width = 820;
  const pad = { top: 12, right: 16, bottom: 34, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...bars.map(b => b.value));
  const step = Math.max(1, Math.ceil(max / 4));
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const top = ticks[ticks.length - 1] || step;
  const slot = plotW / Math.max(1, bars.length);
  const barW = Math.max(2, Math.min(28, slot * 0.62));
  const labelEvery = Math.ceil(bars.length / 8);
  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Event-time counts per window, ${unit}`} preserveAspectRatio="none">
      {ticks.map(t => {
        const y = pad.top + plotH - (t / top) * plotH;
        return <g key={t}><line className="gridline" x1={pad.left} x2={width - pad.right} y1={y} y2={y} /><text className="axis-text" x={pad.left - 8} y={y + 4} textAnchor="end">{t}</text></g>;
      })}
      {bars.map((bar, index) => {
        const h = (bar.value / top) * plotH;
        const x = pad.left + index * slot + (slot - barW) / 2;
        return <g key={bar.label}>
          <rect className="bar" x={x} y={pad.top + plotH - h} width={barW} height={h} rx={3}><title>{`${bar.label}: ${bar.value}`}</title></rect>
          {index % labelEvery === 0 && <text className="axis-text" x={x + barW / 2} y={height - 12} textAnchor="middle">{bar.label}</text>}
        </g>;
      })}
      <text className="axis-title" x={pad.left} y={height - 1} textAnchor="start">Event minute (UTC)</text>
    </svg>
  );
}

/** Accessible data table that mirrors any chart, so no value is chart-only. */
export function ChartTable({ caption, bars }: { caption: string; bars: Bar[] }) {
  return (
    <details className="chart-table">
      <summary>Data table: {caption}</summary>
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr><th scope="col">Window</th><th scope="col">Count</th></tr></thead>
        <tbody>{bars.map(bar => <tr key={bar.label}><td>{bar.label}</td><td className="num">{bar.value}</td></tr>)}</tbody>
      </table>
    </details>
  );
}
