/** Pebble — the Lens companion's eight signal states (Flume art direction, frozen 191b43c).
 *
 * One deterministic table: the same state always produces the same pose for the shader and for
 * the Canvas 2D fallback. Signal drives state; state drives eyes, gaze, posture and accent tone.
 * Mood is never encoded in colour alone — eye shape (eye, aspect), gaze (look), body lean and
 * lift carry the state as well.
 */

export type PebbleState = 'idle' | 'explaining' | 'validating' | 'processing' | 'waiting' | 'warning' | 'failure' | 'recovery';

export const PEBBLE_STATES: PebbleState[] = ['idle', 'explaining', 'validating', 'processing', 'waiting', 'warning', 'failure', 'recovery'];

/** Signal accent per state: the only colour that changes. */
export type PebbleTone = 'aqua' | 'amber' | 'red';

export type PebbleLook = {
  /** Shader uState: 0 idle · 1 explaining · 2 validating · 3 processing · 4 waiting · 5 warning · 6 failure · 7 recovery */
  state: number;
  /** Eye radius in model units. */
  eye: number;
  /** Eye height factor: 1 round, below 0.5 narrowed or half-lidded, near 0 closed. */
  aspect: number;
  /** Gaze sweep, -1 left .. 1 right. */
  look: number;
  /** Body pitch; negative leans in, positive droops forward. */
  lean: number;
  /** Hover height of the body over its base plate. */
  lift: number;
  tone: PebbleTone;
  /** Relative signal brightness, 0..1. */
  glow: number;
  /** Word shown beside Pebble and in the live region. */
  word: string;
  /** One line: what the expression means. */
  meaning: string;
};

export const PEBBLE_LOOKS: Record<PebbleState, PebbleLook> = {
  idle: { state: 0, eye: 0.050, aspect: 1.0, look: 0, lean: 0, lift: 0, tone: 'aqua', glow: 0.55, word: 'Idle', meaning: 'resting — nothing to report' },
  explaining: { state: 1, eye: 0.082, aspect: 1.08, look: 0.28, lean: -0.05, lift: 0.02, tone: 'aqua', glow: 1.0, word: 'Explaining', meaning: 'pointing at the stage it is talking about' },
  validating: { state: 2, eye: 0.078, aspect: 0.40, look: 0.0, lean: 0.02, lift: 0, tone: 'aqua', glow: 1.0, word: 'Validating', meaning: 'checking a record against the rule set' },
  processing: { state: 3, eye: 0.068, aspect: 0.88, look: -0.42, lean: 0, lift: 0, tone: 'aqua', glow: 1.0, word: 'Processing', meaning: 'reading across the window' },
  waiting: { state: 4, eye: 0.050, aspect: 0.52, look: -0.1, lean: -0.03, lift: 0, tone: 'aqua', glow: 0.5, word: 'Waiting', meaning: 'holding a record for a person' },
  warning: { state: 5, eye: 0.086, aspect: 1.08, look: 0.34, lean: 0.04, lift: 0, tone: 'amber', glow: 1.15, word: 'Warning', meaning: 'backpressure or a held queue' },
  failure: { state: 6, eye: 0.068, aspect: 0.26, look: -0.2, lean: 0.08, lift: 0, tone: 'red', glow: 1.05, word: 'Failure', meaning: 'the source has stopped answering' },
  recovery: { state: 7, eye: 0.080, aspect: 1.12, look: 0.1, lean: -0.04, lift: 0.03, tone: 'aqua', glow: 1.15, word: 'Recovery', meaning: 'the line is coming back' },
};

export function pebbleLook(state: PebbleState): PebbleLook {
  return PEBBLE_LOOKS[state] ?? PEBBLE_LOOKS.idle;
}

/** Accent RGB (0..1) per tone and theme, using the Flume palette (dark / light). */
export function pebbleAccent(tone: PebbleTone, dark: boolean): [number, number, number] {
  if (tone === 'amber') return dark ? [1.0, 0.65, 0.28] : [0.62, 0.32, 0.03];
  if (tone === 'red') return dark ? [1.0, 0.43, 0.35] : [0.66, 0.14, 0.1];
  return dark ? [0.435, 0.906, 0.816] : [0.04, 0.5, 0.47];
}

export type ToneClass = 'working' | 'degraded' | 'failed' | 'inactive' | 'unknown';

/** Shader state per engine stage state: 0 working · 1 degraded · 2 failed · 3 inactive. */
export function uniformFor(stageState: string): number {
  if (stageState === 'working') return 0;
  if (stageState === 'degraded') return 1;
  if (stageState === 'failed') return 2;
  return 3;
}

/** The five mechanism ships with a small pose table so the 40 px tile is legible by silhouette. */
export const PEBBLE_SIZES = { tile: 40, bubble: 64, dock: 72, expanded: 148 } as const;
