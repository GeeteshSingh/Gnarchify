import { PIPELINE_STAGES } from './stages';

/**
 * The five-stage architecture as a real, reusable component: rendered on the landing page
 * and in the playground from one source of truth. No decorative chart — each stage pairs
 * the plain verb with the technology that actually implements it.
 */
export function PipelineStages({ active }: { active?: string }) {
  return (
    <ol className="stages" aria-label="Five processing stages, Collect to Deliver">
      {PIPELINE_STAGES.map((stage, index) => (
        <li key={stage.id} className={`stage${active === stage.id ? ' stage-active' : ''}`} data-stage={stage.id}>
          <span className="stage-index" aria-hidden="true">{index + 1}</span>
          <span className="stage-name">{stage.name}</span>
          <span className="stage-tech">{stage.tech}</span>
          <span className="stage-detail">{stage.detail}</span>
        </li>
      ))}
    </ol>
  );
}
