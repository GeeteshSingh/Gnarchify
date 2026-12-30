import { useEffect, useRef, useState } from 'react';
import { PebbleScene } from './pebble-scene.ts';
import { pebbleLook } from './pebble-state.ts';
import type { PebbleState } from './pebble-state.ts';
import { useDarkTheme } from './hooks.ts';

export type PebbleProps = {
  state: PebbleState;
  /** Box size in CSS px. Pebble is drawn square and centred in the box. */
  size?: number;
  className?: string;
};

/** Pebble — Lumen's companion. Renders the frozen art-direction shader on WebGL and an
 * equivalent Canvas 2D portrait when WebGL is unavailable, forced off, or lost. */
export function Pebble({ state, size = 64, className }: PebbleProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PebbleScene | null>(null);
  const dark = useDarkTheme();
  const [backend, setBackend] = useState<string>('canvas2d');
  const look = pebbleLook(state);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const scene = new PebbleScene(host, info => setBackend(info.backend));
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    const host = hostRef.current;
    if (!scene || !host) return;
    const rect = host.getBoundingClientRect();
    scene.draw({
      cssWidth: Math.round(rect.width) || size,
      cssHeight: Math.round(rect.height) || size,
      dark,
      time: 0,
      state,
    });
  }, [state, dark, size]);

  return (
    <div
      ref={hostRef}
      className={`fl-pebble${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      data-pebble={state}
      data-pebble-tone={look.tone}
      data-pebble-backend={backend}
      role="img"
      aria-label={`Pebble, the Lumen companion: ${look.word.toLowerCase()} — ${look.meaning}`}
    >
      <span className="fl-sr-only">{look.word}: {look.meaning}</span>
    </div>
  );
}
