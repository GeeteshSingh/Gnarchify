/** How the numbers on screen are produced. Always passed in by a real data source,
 * never inferred from copy: the mode indicator must never guess. */
export type DataMode = 'live' | 'recorded' | 'simulation';

export const MODE_LABEL: Record<DataMode, string> = {
  live: 'LIVE',
  recorded: 'RECORDED',
  simulation: 'SIMULATION',
};

/** Plain-language explanation shown on hover/focus, so the label is never a bare word. */
export const MODE_EXPLANATION: Record<DataMode, string> = {
  live: 'comes from a running pipeline right now.',
  recorded: 'is a recorded run replayed from verified stored artifacts. Freshness is measured against the recording, not your clock.',
  simulation: 'is a static, illustrative example. Nothing here is a live measurement or a production claim.',
};

/** The API reports live/idle/replay; idle is still a live source, just quiet. */
export type IngestDataMode = 'live' | 'idle' | 'replay';

export function modeFromIngest(dataMode: IngestDataMode): DataMode {
  return dataMode === 'replay' ? 'recorded' : 'live';
}

/** Full sentence for aria-describedby: "<labelled source> <explanation>". */
export function modeDescription(mode: DataMode, basis?: string): string {
  const source = basis ? `${MODE_LABEL[mode]} · ${basis}` : MODE_LABEL[mode];
  return `${source} ${MODE_EXPLANATION[mode]}`;
}
