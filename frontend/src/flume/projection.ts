/** Camera + projection shared by the mechanism shader and the DOM stage labels.
 * Same math as the fragment shader (`main()`), so a label sits under its mechanism at any
 * viewport aspect instead of at a fixed percentage.
 */

export type Camera = { tx: number; ty: number; dist: number; fov: number };

export const MECH_X = [-4.6, -2.3, 0.0, 2.3, 4.6];

export const STAGE_CAMERAS: Record<'desktop' | 'tablet' | 'mobile', Camera> = {
  desktop: { tx: -0.2, ty: 1.74, dist: 10.4, fov: 2.0 },
  tablet: { tx: -0.2, ty: 0.98, dist: 8.6, fov: 2.0 },
  mobile: { tx: 0.0, ty: 0.32, dist: 2.9, fov: 2.0 },
};

type Vec3 = [number, number, number];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function cameraFor(layout: 'desktop' | 'tablet' | 'mobile', focus: number | null): Camera {
  if (layout === 'mobile') return { ...STAGE_CAMERAS.mobile, tx: MECH_X[focus ?? 0] };
  return STAGE_CAMERAS[layout];
}

/** Screen position as fractions (0..1) of the stage frame for a world point. */
export function projectPoint(point: Vec3, camera: Camera, aspect: number): { x: number; y: number } | null {
  const target: Vec3 = [camera.tx, camera.ty, 0];
  const offset = norm([0, 0.42, 1]);
  const ro: Vec3 = [target[0] + offset[0] * camera.dist, target[1] + offset[1] * camera.dist, target[2] + offset[2] * camera.dist];
  const fw = norm(sub(target, ro));
  const rt = norm(cross(fw, [0, 1, 0]));
  const up = cross(rt, fw);
  const v = sub(point, ro);
  const forward = dot(v, fw);
  if (forward <= 0.02) return null;
  const uvx = camera.fov * dot(v, rt) / forward;
  const uvy = camera.fov * dot(v, up) / forward;
  return { x: (uvx / aspect + 1) / 2, y: 1 - (uvy + 1) / 2 };
}

/** Stage label anchors: one under each mechanism, projected for the current frame aspect. */
export function labelPositions(layout: 'desktop' | 'tablet' | 'mobile', aspect: number): { x: number; y: number }[] {
  if (layout === 'mobile') return [];
  const camera = cameraFor(layout, null);
  return MECH_X.map(mx => {
    const p = projectPoint([mx, -1.12, 0], camera, aspect);
    return p ?? { x: 0.5, y: 0.8 };
  });
}

/** A point on the rail: used to place the emissive flow overlay when the 2D fallback runs. */
export function railAnchor(layout: 'desktop' | 'tablet' | 'mobile', aspect: number) {
  return projectPoint([0, -0.9, 0], cameraFor(layout, null), aspect);
}
