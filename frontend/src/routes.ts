/** Hash router table, kept free of React and the DOM so it can be unit-tested.
 * Empty hash is the public landing page; unknown hashes fall back to it rather
 * than to a workspace screen, so `/` is always a valid, backend-free entry. */

export type WorkspaceRoute = 'overview' | 'pipeline' | 'explore' | 'sources' | 'alerts' | 'replay';
export type Screen = 'landing' | 'playground' | WorkspaceRoute;

/** Sub-views inside the playground: the five-stage walkthrough and the architecture checker. */
export type PlaygroundView = 'walkthrough' | 'architecture';
export const PLAYGROUND_VIEWS: PlaygroundView[] = ['walkthrough', 'architecture'];

/** The six workspace screens, in rail order. `replay` keeps its historical hash. */
export const WORKSPACE_ROUTES: WorkspaceRoute[] = ['overview', 'pipeline', 'explore', 'sources', 'alerts', 'replay'];

export function readHash(hash: string): string {
  return hash.replace(/^#/, '').replace(/^\//, '');
}

export function screenFromHash(hash: string): Screen {
  const h = readHash(hash);
  if (h === '' || h === 'landing' || h === 'top') return 'landing';
  if (h === 'playground' || h.startsWith('playground/')) return 'playground';
  if ((WORKSPACE_ROUTES as string[]).includes(h)) return h as WorkspaceRoute;
  return 'landing';
}

/** The playground sub-view for a hash; anything other than the architecture route is the walkthrough. */
export function playgroundViewFromHash(hash: string): PlaygroundView {
  return readHash(hash).startsWith('playground/architecture') ? 'architecture' : 'walkthrough';
}

/** The fragment for a playground sub-view. */
export function playgroundHash(view: PlaygroundView): string {
  return view === 'architecture' ? 'playground/architecture' : 'playground';
}

/** The fragment to write for a screen; landing is the empty fragment (route `/`). */
export function hashForScreen(screen: Screen): string {
  return screen === 'landing' ? '' : screen;
}
