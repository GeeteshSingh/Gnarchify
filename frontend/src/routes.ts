/** Hash router table, kept free of React and the DOM so it can be unit-tested.
 * Empty hash is the public landing page; unknown hashes fall back to it rather
 * than to a workspace screen, so `/` is always a valid, backend-free entry. */

export type WorkspaceRoute = 'home' | 'overview' | 'pipeline' | 'explore' | 'sources' | 'quarantine' | 'quality' | 'consumers' | 'alerts' | 'replay' | 'source';
export type Screen = 'landing' | 'lab' | 'ws' | 'architecture' | 'playground' | 'onboarding' | WorkspaceRoute;

/** Sub-views inside the playground: the five-stage walkthrough and the architecture checker. */
export type PlaygroundView = 'walkthrough' | 'architecture';
export const PLAYGROUND_VIEWS: PlaygroundView[] = ['walkthrough', 'architecture'];

/** Every workspace screen hash the router must still resolve. `replay` keeps its historical hash. */
export const WORKSPACE_ROUTES: WorkspaceRoute[] = ['home', 'overview', 'pipeline', 'explore', 'sources', 'quarantine', 'quality', 'consumers', 'alerts', 'replay', 'source'];

export type NavItem = { id: WorkspaceRoute; label: string };

/** Primary rail, in the required order and names. `home` is the Overview hub. */
export const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Overview' },
  { id: 'sources', label: 'Sources' },
  { id: 'pipeline', label: 'Data Journey' },
  { id: 'explore', label: 'Explore Data' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'replay', label: 'Recorded Runs' },
];

/** Evidence screens grouped under Advanced, collapsed by default but reachable in one click. */
export const ADVANCED_NAV: NavItem[] = [
  { id: 'quarantine', label: 'Quarantine' },
  { id: 'quality', label: 'Data quality' },
  { id: 'consumers', label: 'Consumer & recovery' },
];

/** The rail item that should read as current for a screen. Secondary screens keep a parent lit. */
export function activeNavId(route: WorkspaceRoute): WorkspaceRoute {
  if (route === 'source') return 'sources';
  if (route === 'overview') return 'home';
  return route;
}

export function isAdvancedRoute(route: WorkspaceRoute): boolean {
  return ADVANCED_NAV.some(item => item.id === activeNavId(route));
}

export function readHash(hash: string): string {
  return hash.replace(/^#/, '').replace(/^\//, '');
}

export function screenFromHash(hash: string): Screen {
  const h = readHash(hash);
  if (h === '' || h === 'landing' || h === 'top') return 'landing';
  if (h === 'playground' || h.startsWith('playground/') || h.startsWith('playground?')) return 'playground';
  if (h === 'onboarding' || h.startsWith('onboarding?') || h.startsWith('onboarding/')) return 'onboarding';
  if (h === 'lab' || h.startsWith('lab?')) return 'lab';
  if (h === 'architecture' || h.startsWith('architecture?') || h.startsWith('architecture/')) return 'architecture';
  if (h === 'ws' || h.startsWith('ws?')) return 'ws';
  const screen = h.split('?')[0];
  if ((WORKSPACE_ROUTES as string[]).includes(screen)) return screen as WorkspaceRoute;
  return 'landing';
}

/** A query parameter from the hash fragment, or null. Used by `explore?source=` and `source?id=`. */
export function hashQuery(hash: string, key: string): string | null {
  const query = readHash(hash).split('?')[1];
  return query ? new URLSearchParams(query).get(key) : null;
}

/** The playground sub-view for a hash; anything other than the architecture route is the walkthrough. */
export function playgroundViewFromHash(hash: string): PlaygroundView {
  return readHash(hash).startsWith('playground/architecture') ? 'architecture' : 'walkthrough';
}

/** The fragment for a playground sub-view. */
export function playgroundHash(view: PlaygroundView): string {
  return view === 'architecture' ? 'playground/architecture' : 'playground';
}

/** The route identity the content entrance is keyed on. A playground sub-view is its own
 * route, so switching between the walkthrough and the checker replays the entrance instead of
 * inheriting the parent screen's key and animating nothing. */
export function routeIdentity(screen: Screen, hash: string): string {
  return screen === 'playground' ? `playground/${playgroundViewFromHash(hash)}` : screen;
}

/** The fragment to write for a screen; landing is the empty fragment (route `/`). */
export function hashForScreen(screen: Screen): string {
  return screen === 'landing' ? '' : screen;
}

/** Document title per route identity. The public landing keeps the full product title; every
 * other screen names itself so a hash deep link reads correctly in the tab and in sharing. */
export function documentTitle(screen: Screen, hash: string): string {
  const identity = routeIdentity(screen, hash);
  const names: Record<string, string> = {
    landing: 'LiveLens — pipeline observability walkthrough',
    playground: 'Playground — LiveLens',
    'playground/architecture': 'Architecture checker — LiveLens',
    onboarding: 'Onboarding — LiveLens',
    lab: 'Pipeline laboratory — LiveLens',
    architecture: 'Architecture checker — LiveLens',
    ws: 'Workspace — LiveLens',
  };
  if (names[identity]) return names[identity];
  const labels: Partial<Record<WorkspaceRoute, string>> = {
    home: 'Overview', overview: 'Activity and analytics', pipeline: 'Data journey', explore: 'Explore data',
    sources: 'Sources', quarantine: 'Quarantine', quality: 'Data quality', consumers: 'Consumer & recovery',
    alerts: 'Alerts', replay: 'Recorded runs', source: 'Source detail',
  };
  return `${labels[screen as WorkspaceRoute] ?? 'Workspace'} — LiveLens`;
}

/** V1 workspace hashes that the V2 workspace (`#ws`) fully replaces. The app rewrites these
 * hashes to their V2 target on load and on navigation, so one product has one destination per
 * capability. Hashes with no V2 equivalent yet (`pipeline`, `quality`, `consumers`, `source`,
 * `replay`, `playground`, `explore`, `sources` — whose V2 view lacks the add/validate/preview
 * flow or the record detail and CSV export) are left alone. */
export const FOLDED_HASHES: Record<string, string> = {
  home: 'ws',
  overview: 'ws',
  quarantine: 'ws?view=quarantine',
  alerts: 'ws?view=alerts',
};

/** The V2 target for a folded V1 hash, or null when the hash is not folded. */
export function foldedHash(hash: string): string | null {
  const head = readHash(hash).split('?')[0];
  return Object.prototype.hasOwnProperty.call(FOLDED_HASHES, head) ? FOLDED_HASHES[head] : null;
}
