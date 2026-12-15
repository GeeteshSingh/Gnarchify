/** Playback state for the playground. Pure reducer so the same action sequence always
 * yields the same state; the React route only schedules TICK while playing. */

import { SCENARIOS } from './scenarios.ts';
import type { ScenarioId } from './scenarios.ts';

export type Speed = 0.5 | 1 | 2;
export const SPEEDS: Speed[] = [0.5, 1, 2];

export type PlaybackState = {
  scenario: ScenarioId;
  index: number;
  total: number;
  playing: boolean;
  speed: Speed;
  completed: boolean;
};

export type PlaybackAction =
  | { type: 'PLAY' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'RESET' }
  | { type: 'STEP' }
  | { type: 'TICK' }
  | { type: 'SEEK'; index: number }
  | { type: 'SET_SPEED'; speed: Speed }
  | { type: 'SELECT_SCENARIO'; scenario: ScenarioId };

export function stepCount(scenario: ScenarioId): number {
  return SCENARIOS[scenario].steps.length;
}

export function createPlayback(scenario: ScenarioId = 'normal'): PlaybackState {
  return { scenario, index: 0, total: stepCount(scenario), playing: false, speed: 1, completed: false };
}

function atLast(state: PlaybackState): boolean {
  return state.index >= state.total - 1;
}

function forward(state: PlaybackState): PlaybackState {
  if (atLast(state)) return { ...state, playing: false, completed: true };
  return { ...state, index: state.index + 1, completed: state.index + 1 >= state.total - 1 };
}

export function playbackReducer(state: PlaybackState, action: PlaybackAction): PlaybackState {
  switch (action.type) {
    case 'PLAY':
      return { ...state, index: state.completed || atLast(state) ? 0 : state.index, completed: false, playing: true };
    case 'PAUSE':
      return { ...state, playing: false };
    case 'RESUME':
      return { ...state, playing: !state.completed, completed: false };
    case 'RESET':
      return { ...state, index: 0, playing: false, completed: false };
    case 'STEP':
      return { ...forward(state), playing: false };
    case 'TICK':
      return state.playing ? forward(state) : state;
    case 'SEEK': {
      const index = Math.max(0, Math.min(Math.round(action.index), state.total - 1));
      const completed = index >= state.total - 1;
      return { ...state, index, completed, playing: completed ? false : state.playing };
    }
    case 'SET_SPEED':
      return { ...state, speed: action.speed };
    case 'SELECT_SCENARIO':
      return { ...createPlayback(action.scenario), speed: state.speed };
    default:
      return state;
  }
}

/** Interval between automatic steps; faster speeds tick sooner. */
export function tickInterval(speed: Speed): number {
  return Math.round(1600 / speed);
}
