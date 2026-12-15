import type { ReactNode } from 'react';

/** One line icon per pipeline stage, shared by the landing hero and the playground so the
 * five stages read identically in both places. Stroke-only, inherits currentColor. */
export const STAGE_ICONS: Record<string, ReactNode> = {
  collect: <><path d="M12 4v8" /><path d="m8.5 8.8 3.5 3.4 3.5-3.4" /><path d="M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" /></>,
  store: <><ellipse cx="12" cy="6" rx="6.5" ry="2.6" /><path d="M5.5 6v12c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V6" /><path d="M5.5 12c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6" /></>,
  clean: <><path d="M4 5.5h16l-6.2 7.3V20l-3.6-2v-5.2L4 5.5Z" /></>,
  analyse: <><path d="M4.5 20V4" /><path d="M4.5 20h15" /><rect x="7.5" y="12" width="3" height="5" /><rect x="12.5" y="8.5" width="3" height="8.5" /><rect x="17.5" y="14" width="3" height="3" /></>,
  deliver: <><path d="M20 4 4.5 10.2l6 2.4 2.4 6L20 4Z" /><path d="m10.5 12.6 4.3-4.3" /></>,
};
