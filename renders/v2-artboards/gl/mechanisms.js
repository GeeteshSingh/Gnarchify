/* Flume mechanism studio — refined studio renderer (art-direction target, stills only).
   Five precision mechanisms on one machined rail, with a real glass pass (shell SDFs,
   view-through transmission with internal parts) and two independent lighting rigs:
   Nightwater (dark studio, back-left key) and Chalk (daylight, front-left key, soft shadows).

   uS0..uS4: 0 working · 1 degraded · 2 failed · 3 inactive
   Material ids: 1 graphite · 2 ceramic · 3 brass · 4 signal glass · 5 flow strip · 6 floor · 7 core/bead · 8 coated lens */
window.MECH_FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uDark;
uniform float uTime;
uniform vec3 uTarget;
uniform float uDist;
uniform float uFov;
uniform float uS0, uS1, uS2, uS3, uS4;

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdCylY(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdCylZ(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xy), p.z)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdTorusY(vec3 p, float R, float r){ vec2 q = vec2(length(p.xz) - R, p.y); return length(q) - r; }
float sdTorusZ(vec3 p, float R, float r){ vec2 q = vec2(length(p.xy) - R, p.z); return length(q) - r; }
float sdTorusX(vec3 p, float R, float r){ vec2 q = vec2(length(p.yz) - R, p.x); return length(q) - r; }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdEllipsoid(vec3 p, vec3 r){ float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / k1; }
float sdCone(vec3 p, float h, float r1, float r2){
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h);
  vec2 k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

const float GLX = -4.6, STX = -2.3, CLX = 0.0, ANX = 2.3, DLX = 4.6;

float stateAt(float x){
  if (x < -3.45) return uS0;
  if (x < -1.15) return uS1;
  if (x <  1.15) return uS2;
  if (x <  3.45) return uS3;
  return uS4;
}

vec2 map(vec3 p){
  vec2 res = vec2(1e5, 0.0);
  float d;

  // studio floor
  d = p.y + 0.95;
  if (d < res.x) res = vec2(d, 6.0);

  // shared machined rail: body, chamfered deck, emissive strip
  if (length(p - vec3(0.0, -0.80, 0.0)) < 8.6) {
    d = sdBox(p - vec3(0.0, -0.855, 0.0), vec3(6.3, 0.035, 0.22)) - 0.03;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdBox(p - vec3(0.0, -0.775, 0.0), vec3(6.22, 0.022, 0.17)) - 0.018;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdBox(p - vec3(0.0, -0.726, 0.0), vec3(6.14, 0.008, 0.055));
    if (d < res.x) res = vec2(d, 5.0);
    for (int k = 0; k < 2; k++) {
      float sx = k == 0 ? 1.0 : -1.0;
      d = sdBox(p - vec3(sx * 6.32, -0.855, 0.0), vec3(0.03, 0.05, 0.24)) - 0.02;
      if (d < res.x) res = vec2(d, 3.0);
    }
  }

  // ---- Collect: three glass intake horns on a machined manifold (x = -4.6)
  {
    vec3 q = p - vec3(GLX, 0.0, 0.0);
    if (length(q) < 2.6) {
      vec3 m = q - vec3(0.0, -0.42, 0.0);
      d = sdCylZ(m, 0.24, 0.30) - 0.03;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusZ(m, 0.235, 0.05);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdCylZ(m, 0.10, 0.34);
      if (d < res.x) res = vec2(d, 7.0);
      for (int k = 0; k < 3; k++) {
        float a = 1.5708 + (float(k) - 1.0) * 0.62;
        vec3 hq = rotZ(q - vec3(0.0, -0.42, 0.0), a - 1.5708);
        vec3 cq = hq - vec3(0.0, 0.76, 0.0);
        float cone = sdCone(cq, 0.78, 0.075, 0.275);
        d = abs(cone) - 0.020;
        if (d < res.x) res = vec2(d, 4.0);
        d = sdTorusY(cq - vec3(0.0, 0.74, 0.0), 0.275, 0.042);
        if (d < res.x) res = vec2(d, 3.0);
        d = sdTorusY(cq - vec3(0.0, -0.10, 0.0), 0.125, 0.034);
        if (d < res.x) res = vec2(d, 3.0);
        // flow beads visible through the glass
        d = length(cq - vec3(0.0, 0.02, 0.0)) - 0.058;
        if (d < res.x) res = vec2(d, 7.0);
        d = length(cq - vec3(0.0, 0.34, 0.0)) - 0.040;
        if (d < res.x) res = vec2(d, 7.0);
      }
    }
  }

  // ---- Store: graphite drum with a glass buffer window and stacked plates (x = -2.3)
  {
    vec3 q = p - vec3(STX, 0.0, 0.0);
    if (length(q) < 1.7) {
      d = sdCylY(q - vec3(0.0, -0.36, 0.0), 0.60, 0.33) - 0.03;
      if (d < res.x) res = vec2(d, 1.0);
      for (int k = 0; k < 3; k++) {
        float y = -0.60 + float(k) * 0.22;
        d = sdTorusY(q - vec3(0.0, y, 0.0), 0.605, 0.030);
        if (d < res.x) res = vec2(d, 3.0);
      }
      d = sdTorusY(q - vec3(0.0, 0.02, 0.0), 0.605, 0.045);
      if (d < res.x) res = vec2(d, 3.0);
      // glass window section (shell)
      float gd = sdCylY(q - vec3(0.0, 0.30, 0.0), 0.565, 0.235);
      d = abs(gd) - 0.020;
      if (d < res.x) res = vec2(d, 4.0);
      // brass top rim
      d = sdTorusY(q - vec3(0.0, 0.545, 0.0), 0.575, 0.042);
      if (d < res.x) res = vec2(d, 3.0);
      // internal stack: plates + live fill
      for (int k = 0; k < 3; k++) {
        float y = 0.17 + float(k) * 0.115;
        d = sdCylY(q - vec3(0.0, y, 0.0), 0.44, 0.014);
        if (d < res.x) res = vec2(d, 3.0);
      }
      float st = stateAt(p.x);
      float lvl = 0.10 + (st < 0.5 ? 0.10 : (st < 1.5 ? 0.34 : 0.0));
      d = sdCylY(q - vec3(0.0, 0.075 + lvl * 0.5, 0.0), 0.40, lvl * 0.5) - 0.02;
      if (d < res.x) res = vec2(d, 7.0);
      // ceramic cap
      d = sdCylY(q - vec3(0.0, 0.60, 0.0), 0.50, 0.04) - 0.03;
      if (d < res.x) res = vec2(d, 2.0);
      d = sdCylY(q - vec3(0.0, 0.655, 0.0), 0.10, 0.035);
      if (d < res.x) res = vec2(d, 3.0);
    }
  }

  // ---- Clean: sieve ring over a glass membrane, reject chute (x = 0)
  {
    vec3 q = p - vec3(CLX, 0.0, 0.0);
    if (length(q) < 2.4) {
      d = sdTorusZ(q - vec3(0.0, 0.30, 0.0), 0.94, 0.085) - 0.01;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusZ(q - vec3(0.0, 0.30, 0.085), 0.955, 0.022);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdTorusZ(q - vec3(0.0, 0.30, -0.085), 0.955, 0.022);
      if (d < res.x) res = vec2(d, 3.0);
      for (int k = 0; k < 5; k++) {
        float off = (float(k) - 2.0) * 0.32;
        float hw = sqrt(max(0.0, 0.80 * 0.80 - off * off));
        d = sdCap(q, vec3(-hw, 0.30 + off, 0.0), vec3(hw, 0.30 + off, 0.0), 0.021);
        if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(q, vec3(off, 0.30 - hw, 0.0), vec3(off, 0.30 + hw, 0.0), 0.021);
        if (d < res.x) res = vec2(d, 3.0);
      }
      d = length(q - vec3(0.0, 0.30, 0.0)) - 0.052;
      if (d < res.x) res = vec2(d, 3.0);
      // glass filter membrane
      float mem = sdCylZ(q - vec3(0.0, 0.30, -0.085), 0.88, 0.004);
      d = abs(mem) - 0.012;
      if (d < res.x) res = vec2(d, 4.0);
      // reject chute + lip + beads
      vec3 cq = rotZ(q - vec3(0.52, -0.30, -0.02), 0.42);
      d = sdBox(cq, vec3(0.52, 0.085, 0.15)) - 0.025;
      if (d < res.x) res = vec2(d, 1.0);
      vec3 lq = rotZ(q - vec3(0.52, -0.30, -0.02), 0.42);
      d = sdBox(lq - vec3(0.50, 0.05, 0.0), vec3(0.02, 0.05, 0.16));
      if (d < res.x) res = vec2(d, 3.0);
      for (int k = 0; k < 3; k++) {
        vec3 bp = vec3(0.62 + float(k) * 0.18, -0.44 - float(k) * 0.075, 0.02);
        d = length(q - bp) - 0.052;
        if (d < res.x) res = vec2(d, 7.0);
      }
    }
  }

  // ---- Analyse: brass edge cage, glass core around a live filament, twin rings (x = 2.3)
  {
    vec3 q = p - vec3(ANX, 0.0, 0.0);
    if (length(q) < 2.4) {
      vec3 c = q - vec3(0.0, 0.42, 0.0);
      vec3 vx = vec3(1.00, 0.0, 0.0), vy = vec3(0.0, 1.00, 0.0), vz = vec3(0.0, 0.0, 1.00);
      for (int k = 0; k < 2; k++) {
        vec3 s = k == 0 ? vec3(1.0) : vec3(-1.0);
        d = sdCap(c, s * vx, s * vy, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, s * vz, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vy, s * vz, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, -s * vy, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, -s * vz, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vy, -s * vz, 0.036); if (d < res.x) res = vec2(d, 3.0);
        d = length(c - s * vx) - 0.062; if (d < res.x) res = vec2(d, 2.0);
        d = length(c - s * vy) - 0.062; if (d < res.x) res = vec2(d, 2.0);
        d = length(c - s * vz) - 0.062; if (d < res.x) res = vec2(d, 2.0);
      }
      // glass core shell + filament + satellites
      float core = length(c) - 0.34;
      d = abs(core) - 0.020;
      if (d < res.x) res = vec2(d, 4.0);
      d = length(c) - 0.15;
      if (d < res.x) res = vec2(d, 7.0);
      for (int k = 0; k < 3; k++) {
        float a = float(k) * 2.0944 + 0.4;
        d = length(c - vec3(cos(a) * 0.235, sin(a) * 0.235, 0.0)) - 0.042;
        if (d < res.x) res = vec2(d, 7.0);
      }
      // gyro rings
      d = sdTorusY(rotX(c, 0.42), 1.16, 0.034);
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusY(rotZ(c, 0.85), 1.33, 0.020);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdCylY(q - vec3(0.0, -0.60, 0.0), 0.085, 0.14) - 0.02;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusY(q - vec3(0.0, -0.50, 0.0), 0.13, 0.03);
      if (d < res.x) res = vec2(d, 3.0);
    }
  }

  // ---- Deliver: emitter wheel — five tapered blades, rim, hub, glass tips (x = 4.6)
  {
    vec3 q = p - vec3(DLX, 0.0, 0.0);
    if (length(q) < 2.4) {
      vec3 h = q - vec3(0.0, 0.06, 0.085);
      d = sdCylZ(h, 0.27, 0.10) - 0.03;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdCylZ(h, 0.11, 0.125);
      if (d < res.x) res = vec2(d, 7.0);
      d = sdTorusZ(h - vec3(0.0, 0.0, 0.06), 0.27, 0.028);
      if (d < res.x) res = vec2(d, 3.0);
      for (int k = 0; k < 5; k++) {
        float a = 0.45 + float(k) * 0.545;
        vec3 bq = rotZ(q - vec3(0.0, 0.06, 0.0), -a);
        float blade = sdBox(bq - vec3(0.72, 0.0, 0.0), vec3(0.42, 0.052, 0.022)) - 0.026;
        if (blade < res.x) res = vec2(blade, 2.0);
        d = length(bq - vec3(1.20, 0.0, 0.0)) - 0.062;
        if (d < res.x) res = vec2(d, 4.0);
        d = length(bq - vec3(1.20, 0.0, 0.0)) - 0.038;
        if (d < res.x) res = vec2(d, 7.0);
      }
      d = sdTorusZ(q - vec3(0.0, 0.06, 0.0), 1.14, 0.020);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdTorusZ(q - vec3(0.0, 0.06, 0.0), 0.68, 0.014);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdCylY(q - vec3(0.0, -0.58, 0.0), 0.085, 0.14) - 0.02;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusY(q - vec3(0.0, -0.48, 0.0), 0.13, 0.03);
      if (d < res.x) res = vec2(d, 3.0);
    }
  }
  return res;
}


float occSDF(vec3 p){
  float d = 1e5;
  d = min(d, sdBox(p - vec3(0.0, -0.855, 0.0), vec3(6.3, 0.035, 0.22)) - 0.03);
  // Collect: three solid horns
  {
    vec3 q = p - vec3(GLX, 0.0, 0.0) - vec3(0.0, -0.42, 0.0);
    d = min(d, sdCylZ(q, 0.26, 0.30) - 0.03);
    for (int k = 0; k < 3; k++) {
      float a = 1.5708 + (float(k) - 1.0) * 0.62;
      vec3 hq = rotZ(q, a - 1.5708) - vec3(0.0, 0.76, 0.0);
      d = min(d, sdCone(hq, 0.78, 0.075, 0.275) - 0.02);
    }
  }
  // Store: drum + cap
  {
    vec3 q = p - vec3(STX, 0.0, 0.0);
    d = min(d, sdCylY(q - vec3(0.0, 0.10, 0.0), 0.60, 0.70) - 0.03);
  }
  // Clean: ring + chute
  {
    vec3 q = p - vec3(CLX, 0.0, 0.0);
    d = min(d, sdTorusZ(q - vec3(0.0, 0.30, 0.0), 0.94, 0.09));
    d = min(d, sdBox(rotZ(q - vec3(0.52, -0.30, -0.02), 0.42), vec3(0.52, 0.085, 0.15)) - 0.025);
  }
  // Analyse: core + ring
  {
    vec3 q = p - vec3(ANX, 0.0, 0.0);
    vec3 c = q - vec3(0.0, 0.42, 0.0);
    d = min(d, length(c) - 0.40);
    d = min(d, sdTorusY(rotX(c, 0.42), 1.16, 0.034));
  }
  // Deliver: hub + blades ring
  {
    vec3 q = p - vec3(DLX, 0.0, 0.0);
    d = min(d, sdCylZ(q - vec3(0.0, 0.06, 0.085), 0.27, 0.10) - 0.03);
    d = min(d, sdTorusZ(q - vec3(0.0, 0.06, 0.0), 0.72, 0.10));
  }
  return d;
}

vec3 stateCol(float s){
  if (s < 0.5) return mix(vec3(0.00, 0.46, 0.44), vec3(0.05, 0.86, 0.78), uDark);
  if (s < 1.5) return mix(vec3(0.80, 0.40, 0.02), vec3(1.00, 0.55, 0.10), uDark);
  if (s < 2.5) return mix(vec3(0.72, 0.09, 0.07), vec3(1.00, 0.24, 0.20), uDark);
  return mix(vec3(0.40, 0.45, 0.45), vec3(0.24, 0.32, 0.32), uDark);
}

vec3 keyDir(){ return uDark > 0.5 ? normalize(vec3(-0.50, 0.92, -0.38)) : normalize(vec3(-0.62, 0.72, 0.50)); }
vec3 fillDir(){ return uDark > 0.5 ? normalize(vec3(0.45, 0.32, 0.85)) : normalize(vec3(0.70, 0.55, 0.45)); }
vec3 rimDir(){ return normalize(vec3(0.80, 0.28, 0.42)); }

vec3 env(vec3 d){
  if (uDark > 0.5) {
    vec3 sky = mix(vec3(0.010, 0.016, 0.020), vec3(0.030, 0.052, 0.058), smoothstep(-0.4, 0.9, d.y));
    float b1 = smoothstep(0.60, 0.98, dot(d, normalize(vec3(-0.5, 0.8, 0.45))));
    float b2 = smoothstep(0.74, 0.99, dot(d, normalize(vec3(0.8, 0.25, 0.3))));
    float strip = smoothstep(0.82, 0.99, d.y) * (0.30 + 0.70 * smoothstep(0.1, 0.8, -d.z));
    return sky + vec3(0.80, 1.00, 0.96) * b1 * 1.45 + vec3(1.00, 0.70, 0.42) * b2 * 0.55 + vec3(0.60, 0.80, 0.78) * strip * 0.95;
  }
  vec3 sky = mix(vec3(0.58, 0.60, 0.59), vec3(0.95, 0.95, 0.92), smoothstep(-0.12, 0.85, d.y));
  float win = smoothstep(0.36, 0.95, dot(d, normalize(vec3(-0.55, 0.75, 0.35))));
  float win2 = smoothstep(0.50, 0.98, dot(d, normalize(vec3(0.60, 0.60, 0.50))));
  return sky + vec3(1.00, 0.99, 0.94) * win * 0.55 + vec3(0.86, 0.94, 1.00) * win2 * 0.12;
}

vec3 calcNormal(vec3 p){
  vec2 e = vec2(0.0016, 0.0);
  return normalize(vec3(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x));
}

float softShadow(vec3 ro, vec3 rd){
  float res = 1.0;
  float t = 0.04;
  float k = mix(3.2, 7.0, uDark);
  for (int i = 0; i < 20; i++) {
    float h = occSDF(ro + rd * t);
    res = min(res, k * h / t);
    t += clamp(h, 0.05, 0.42);
    if (res < 0.01 || t > 8.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n){
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.05 + 0.13 * float(i);
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.66;
  }
  return clamp(1.0 - mix(0.62, 1.12, uDark) * occ, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 n, vec3 v, float mat){
  vec3 L = keyDir(), F = fillDir(), R = rimDir();
  float ndl = max(dot(n, L), 0.0);
  float ndf = max(dot(n, F), 0.0);
  float sh = softShadow(p + n * 0.03, L);
  float occ = ao(p, n);
  float diff = (1.02 * ndl * sh + mix(0.26, 0.50, uDark) * ndf) * occ;
  vec3 refl = reflect(-v, n);
  float fre = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float rimf = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  vec3 e = env(refl) * mix(0.24, 1.0, uDark);
  vec3 eR = env(R);
  vec3 hL = normalize(L - v);
  vec3 hF = normalize(F - v);
  float specL = pow(max(dot(n, hL), 0.0), 56.0);
  float specF = pow(max(dot(n, hF), 0.0), 24.0);
  float st = stateAt(p.x);
  vec3 sc = stateCol(st);
  vec3 rim = eR * rimf * mix(0.14, 0.55, uDark);
  vec3 col;
  if (mat < 1.5) {                                    // anodised graphite, semi-gloss
    col = vec3(0.085, 0.098, 0.104) * (0.20 + 1.00 * diff);
    col += e * (0.46 + 0.50 * fre);
    col += vec3(0.86, 0.96, 0.98) * specL * 1.25 * sh;
    col += eR * rimf * 0.12;
  } else if (mat < 2.5) {                             // satin ceramic
    col = vec3(0.80, 0.80, 0.76) * (0.16 * occ + 1.00 * diff);
    col += vec3(1.0) * specL * 0.55 * sh + vec3(1.0) * specF * 0.18;
    col += e * 0.10 + rim * 0.22;
  } else if (mat < 3.5) {                             // brushed brass
    col = vec3(0.92, 0.64, 0.30) * (0.12 + 1.00 * diff);
    col += e * vec3(0.92, 0.72, 0.40) * (0.55 + 0.45 * fre);
    col += vec3(1.00, 0.86, 0.62) * specL * 1.1 * sh;
    col += rim * vec3(0.90, 0.70, 0.42) * 0.30;
  } else if (mat < 4.5) {                             // signal glass (opaque-ish fallback)
    col = sc * (0.30 + 0.50 * fre) + e * 0.25 + sc * 0.45 * (0.4 + 0.6 * max(n.y, 0.0));
  } else if (mat < 5.5) {                             // flow strip
    col = sc * (1.00 + 0.30 * sin(p.x * 2.2 - 0.8));
  } else if (mat < 6.5) {                             // studio floor
    vec3 fc = mix(vec3(0.95, 0.95, 0.93), vec3(0.036, 0.050, 0.054), uDark);
    float pool = exp(-dot(p.xz, p.xz) * 0.028);
    col = fc * (0.30 * occ + 0.78 * diff) * (0.62 + 0.55 * pool);
  } else if (mat < 7.5) {                             // core / beads / filament
    col = sc * 1.35;
  } else {                                            // coated lens
    col = vec3(0.015, 0.030, 0.036) + e * (0.55 + 0.45 * fre) + sc * 0.22 + vec3(0.9, 1.0, 1.0) * specF * 1.2;
  }
  return col;
}

vec3 tonemap(vec3 c){ c = c / (1.0 + c); return pow(max(c, 0.0), vec3(0.4545)); }

void main(){
  vec2 uv = (gl_FragCoord.xy / uRes - 0.5) * 2.0;
  uv.x *= uRes.x / uRes.y;
  vec3 ta = uTarget;
  vec3 ro = ta + normalize(vec3(0.0, 0.42, 1.0)) * uDist;
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(uv.x * rt + uv.y * up + uFov * fw);

  vec3 bg = env(rd) * mix(1.0, 0.62, uDark);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  float t = 0.0;
  int glass = 0;
  bool done = false;
  for (int i = 0; i < 104; i++) {
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0015 * (1.0 + t * 0.15)) {
      float m = h.y;
      if (m > 3.5 && m < 4.5 && glass < 4) {
        vec3 n = calcNormal(p);
        vec3 rl = reflect(rd, n);
        float f = pow(1.0 - abs(dot(n, rd)), 3.0);
        vec3 sc = stateCol(stateAt(p.x));
        col += trans * (env(rl) * mix(0.45, 1.0, uDark) * (0.22 + 0.55 * f) + sc * 0.20
               + vec3(0.9, 1.0, 1.0) * pow(max(dot(rl, keyDir()), 0.0), 70.0) * 0.8);
        trans *= 0.72;
        glass++;
        t += 0.05;
        continue;
      }
      vec3 n = calcNormal(p);
      vec3 s = shade(p, n, -rd, m);
      float fog = exp(-max(0.0, t - 16.0) * 0.10);
      col += trans * mix(bg, s, fog);
      trans = 0.0;
      done = true;
      break;
    }
    t += h.x * 0.90;
    if (t > 44.0) break;
  }
  col += trans * bg;
  col = uDark > 0.5 ? tonemap(col * 1.08) : pow(clamp(col, 0.0, 1.0), vec3(0.4545));
  vec2 q = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - mix(0.0, 0.24, uDark) * dot(q, q);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 240.0;
  gl_FragColor = vec4(col, 1.0);
}
`;
