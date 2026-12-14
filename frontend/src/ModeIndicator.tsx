import { useId } from 'react';
import { MODE_LABEL, modeDescription } from './mode';
import type { DataMode } from './mode';

/**
 * One explicit mode chip, shared by the public pages and the workspace. The mode is a
 * required prop from a real data source; the explanation is revealed on hover and on
 * keyboard focus and is what assistive tech reads via aria-describedby.
 */
export function ModeIndicator({ mode, basis }: { mode: DataMode; basis?: string }) {
  const id = useId();
  return (
    <span className={`mode mode-${mode}`} tabIndex={0} aria-describedby={id} data-mode={mode}>
      <span className="mode-dot" aria-hidden="true" />
      <span className="mode-label">{MODE_LABEL[mode]}</span>
      {basis && <span className="mode-basis" aria-hidden="true">· {basis}</span>}
      <span className="mode-explain" role="tooltip" id={id}>{modeDescription(mode, basis)}</span>
    </span>
  );
}
