/** Pure state for the landing hero's stepping pipeline demonstration. Deterministic: the
 * same action sequence always yields the same state, mirroring the playground's playback
 * reducer so the two public surfaces behave consistently. No value here is a measurement. */

import { PIPELINE_STAGES } from './stages.ts';

export const HERO_STAGE_COUNT = PIPELINE_STAGES.length;

/** The one stage the hero can degrade, so the demonstration shows a single failure
 * propagating downstream instead of an all-red board. */
export const DEGRADABLE_STAGE = 'clean';

export const HERO_TICK_MS = 1400;

export type HeroDemoState = {
  index: number;
  playing: boolean;
  degraded: boolean;
};

export type HeroDemoAction =
  | { type: 'PLAY' }
  | { type: 'PAUSE' }
  | { type: 'STEP' }
  | { type: 'TICK' }
  | { type: 'TOGGLE_DEGRADE' }
  | { type: 'RESET' };

export function createHeroDemo(): HeroDemoState {
  return { index: 0, playing: false, degraded: false };
}

function advance(index: number): number {
  return (index + 1) % HERO_STAGE_COUNT;
}

export function heroDemoReducer(state: HeroDemoState, action: HeroDemoAction): HeroDemoState {
  switch (action.type) {
    case 'PLAY':
      return { ...state, playing: true };
    case 'PAUSE':
      return { ...state, playing: false };
    case 'STEP':
      return { ...state, index: advance(state.index), playing: false };
    case 'TICK':
      return state.playing ? { ...state, index: advance(state.index) } : state;
    case 'TOGGLE_DEGRADE':
      return { ...state, degraded: !state.degraded };
    case 'RESET':
      return createHeroDemo();
    default:
      return state;
  }
}

/** The id of the stage the event currently sits at. */
export function activeStageId(state: HeroDemoState): string {
  return PIPELINE_STAGES[state.index].id;
}
