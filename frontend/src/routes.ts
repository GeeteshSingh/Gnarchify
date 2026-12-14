/** Hash router table, kept free of React and the DOM so it can be unit-tested.
 * Empty hash is the public landing page; unknown hashes fall back to it rather
 * than to a workspace screen, so `/` is always a valid, backend-free entry. */

export type WorkspaceRoute = 'overview' | 'pipeline' | 'explore' | 'sources' | 'alerts' | 'replay';
export type Screen = 'landing' | 'playground' | WorkspaceRoute;

/** The six workspace screens, in rail order. `replay` keeps its historical hash. */
export const WORKSPACE_ROUTES: WorkspaceRoute[] = ['overview', 'pipeline', 'explore', 'sources', 'alerts', 'replay'];

export function readHash(hash: string): string {
  return hash.replace(/^#/, '').replace(/^\//, '');
}

export function screenFromHash(hash: string): Screen {
  const h = readHash(hash);
  if (h === '' || h === 'landing' || h === 'top') return 'landing';
  if (h === 'playground') return 'playground';
  if ((WORKSPACE_ROUTES as string[]).includes(h)) return h as WorkspaceRoute;
  return 'landing';
}

/** The fragment to write for a screen; landing is the empty fragment (route `/`). */
export function hashForScreen(screen: Screen): string {
  return screen === 'landing' ? '' : screen;
}
