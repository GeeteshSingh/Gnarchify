import { PIPELINE_STAGES } from './stages';
import { STAGE_ICONS } from './stageIcons';


/**
 * The five-stage architecture as a real, reusable component: rendered on the landing page
 * and in the playground from one source of truth. No decorative chart — each stage pairs a
 * line icon, the plain verb and the technology that actually implements it.
 *
 * `active` marks where a demonstration event currently sits, `degradedStage` marks the one
 * stage a visitor has knocked over, and `showEvent` renders the moving event marker. Any of
 * their absence leaves the plain static strip the playground relies on.
 */
export function PipelineStages({
  active,
  degradedStage,
  showEvent = false,
}: {
  active?: string | null;
  degradedStage?: string | null;
  showEvent?: boolean;
}) {
  return (
    <ol className="stages pipeline-flow" aria-label="Five processing stages, Collect to Deliver">
      {PIPELINE_STAGES.map((stage, index) => {
        const isActive = active === stage.id;
        const isDegraded = degradedStage === stage.id;
        return (
          <li
            key={stage.id}
            className={`stage${isActive ? ' stage-active' : ''}${isDegraded ? ' stage-flow-degraded' : ''}`}
            data-stage={stage.id}
            data-stage-state={isDegraded ? 'degraded' : isActive ? 'active' : 'idle'}
            aria-current={isActive ? 'step' : undefined}
          >
            <span className="stage-head">
              <span className="stage-icon" aria-hidden="true"><svg viewBox="0 0 24 24">{STAGE_ICONS[stage.id]}</svg></span>
              <span className="stage-index" aria-hidden="true">{index + 1}</span>
            </span>
            <span className="stage-name">{stage.name}</span>
            <span className="stage-tech">{stage.tech}</span>
            <span className="stage-detail">{stage.detail}</span>
            <span className="stage-badge-slot" data-event-slot>
              <span className="stage-event" data-event-marker={showEvent && isActive ? 'active' : undefined} aria-hidden={!(showEvent && isActive)}>event</span>
              {isDegraded && <span className="stage-flag" data-degraded-flag>Degraded</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
