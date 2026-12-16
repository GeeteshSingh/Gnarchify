import React, { useLayoutEffect, useRef } from 'react';
import { usePrefersReducedMotion } from './motion';

/**
 * Wraps a route's content so every navigation replays the shared entrance (opacity + a 6px
 * rise over 180ms) on the SAME node — children are never remounted, so state and focus carry
 * across the animation, and interaction is never blocked: the keyframe only paints.
 */
export function RouteEntrance({ routeKey, children, className }: { routeKey: string; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove('route-enter');
    if (reduced) return;
    void el.offsetWidth;
    el.classList.add('route-enter');
  }, [routeKey, reduced]);
  return <div ref={ref} className={className ? `route-content ${className}` : 'route-content'}>{children}</div>;
}

/**
 * A single highlight that slides between the active item of a nav, instead of the active
 * styling blinking on/off. It measures the active element and moves a fixed bar there; the
 * CSS transition carries the motion and collapses under reduced-motion.
 */
export function SlidingIndicator({ containerRef, activeSelector, activeKey, vertical, className }: {
  containerRef: React.RefObject<HTMLElement | null>;
  activeSelector: string;
  activeKey: string;
  vertical?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const container = containerRef.current;
    const el = ref.current;
    if (!container || !el) return;
    const measure = () => {
      const item = container.querySelector<HTMLElement>(activeSelector);
      if (!item) { el.style.opacity = '0'; return; }
      const cr = container.getBoundingClientRect();
      const ir = item.getBoundingClientRect();
      if (vertical) {
        el.style.height = `${ir.height}px`;
        el.style.transform = `translateY(${Math.round(ir.top - cr.top)}px)`;
      } else {
        el.style.width = `${ir.width}px`;
        el.style.transform = `translateX(${Math.round(ir.left - cr.left)}px)`;
      }
      el.style.opacity = '1';
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, activeSelector, activeKey, vertical]);
  return <span ref={ref} className={className ?? (vertical ? 'nav-indicator' : 'nav-underline')} aria-hidden="true" />;
}
