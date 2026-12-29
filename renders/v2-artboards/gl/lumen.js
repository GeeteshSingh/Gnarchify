/* Lumen — Pebble. Refined ceramic pod with an optical visor, eight signal states.
   uState: 0 idle · 1 explaining · 2 validating · 3 processing · 4 waiting · 5 warning · 6 failure · 7 recovery
   uEye: eye radius · uAspect: eye height factor · uLook: gaze -1..1 · uLean: body pitch · uLift: hover height
   Material ids: 1 graphite · 2 ceramic · 3 brass · 7 emissive signal · 8 coated optical glass */
window.LUMEN_FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uDark;
uniform float uTime;
uniform float uState;
uniform float uEye;
uniform float uAspect;
uniform float uLook;
uniform float uLean;
uniform float uLift;
uniform vec3 uTarget;
uniform float uDist;
uniform float uFov;

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdCylY(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdTorusY(vec3 p, float R, float r){ vec2 q = vec2(length(p.xz) - R, p.y); return length(q) - r; }
float sdEllipsoid(vec3 p, vec3 r){ float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / k1; }
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }

float glowAmt(){
  if (uState < 0.5) return 0.55;        // idle
  if (uState < 4.5) return 1.00;        // explaining, validating, processing, waiting(dimmed below)
  if (uState < 5.5) return 1.15;        // warning
  if (uState < 6.5) return 1.05;        // failure
  return 1.15;                           // recovery
}
vec3 accent(){
  float g = glowAmt();
  if (uState > 4.5 && uState < 5.5) return mix(vec3(0.80, 0.40, 0.02), vec3(1.00, 0.56, 0.10), uDark) * g;
  if (uState > 5.5 && uState < 6.5) return mix(vec3(0.72, 0.09, 0.07), vec3(1.00, 0.22, 0.18), uDark) * g;
  vec3 a = mix(vec3(0.00, 0.46, 0.44), vec3(0.05, 0.86, 0.78), uDark);
  float dim = uState < 0.5 ? 0.55 : (uState > 3.5 && uState < 4.5 ? 0.50 : 1.0);
  return a * dim * g;
}

vec2 map(vec3 p){
  vec2 res = vec2(1e5, 0.0);
  float d;
  d = p.y;
  if (d < res.x) res = vec2(d, 6.0);

  // body group: sits on the base, lifts and leans
  vec3 q = p - vec3(0.0, 0.30 + uLift, 0.0);
  q = rotX(rotZ(q, uLean * 0.55), uLean);
  vec3 bp = q - vec3(0.0, 0.34, 0.0);

  // ceramic shell: a river-stone pod, wider than tall
  d = sdEllipsoid(bp, vec3(0.62, 0.48, 0.54));
  if (d < res.x) res = vec2(d, 2.0);
  // graphite base plate under the shell
  d = sdCylY(bp - vec3(0.0, -0.44, 0.0), 0.40, 0.035) - 0.02;
  if (d < res.x) res = vec2(d, 1.0);
  // side fins (brass)
  d = sdBox(bp - vec3(0.60, 0.14, -0.04), vec3(0.05, 0.13, 0.16)) - 0.05;
  if (d < res.x) res = vec2(d, 3.0);
  d = sdBox(bp - vec3(-0.60, 0.14, -0.04), vec3(0.05, 0.13, 0.16)) - 0.05;
  if (d < res.x) res = vec2(d, 3.0);

  // ---- optical visor: brass frame, bolted graphite bezel, coated glass, two signal eyes
  float vz = 0.50;
  d = sdBox(bp - vec3(0.0, 0.18, vz - 0.02), vec3(0.385, 0.105, 0.02)) - 0.05;
  if (d < res.x) res = vec2(d, 3.0);
  d = sdBox(bp - vec3(0.0, 0.18, vz), vec3(0.35, 0.082, 0.028)) - 0.042;
  if (d < res.x) res = vec2(d, 1.0);
  // bezel bolts
  for (int k = 0; k < 2; k++) {
    float sx = k == 0 ? 1.0 : -1.0;
    d = sdCylY(rotZ(bp - vec3(sx * 0.40, 0.18, vz + 0.01), 1.5708), 0.015, 0.035);
    if (d < res.x) res = vec2(d, 3.0);
  }
  // coated optical glass
  d = sdBox(bp - vec3(0.0, 0.18, vz + 0.018), vec3(0.32, 0.054, 0.02)) - 0.032;
  if (d < res.x) res = vec2(d, 8.0);
  // eyes: ellipsoid signal elements that reshape per state
  float ex = uLook * 0.085;
  float er = uEye;
  float eh = max(0.010, uEye * uAspect);
  float ey = 0.18 + (uState > 3.5 && uState < 4.5 ? -0.022 : (uState > 5.5 && uState < 6.5 ? -0.026 : 0.0));
  for (int k = 0; k < 2; k++) {
    float sx = k == 0 ? -1.0 : 1.0;
    float r = (uState > 0.5 && uState < 1.5) ? (k == 0 ? er * 0.86 : er * 1.12) : er;
    vec3 ep = bp - vec3(sx * 0.155 + ex, ey, vz + 0.04);
    d = sdEllipsoid(ep, vec3(r, min(r, eh), 0.032));
    if (d < res.x) res = vec2(d, 7.0);
  }
  // signal lamp on the top-right of the shell
  d = sdBox(bp - vec3(0.28, 0.42, 0.10), vec3(0.032, 0.07, 0.032)) - 0.02;
  if (d < res.x) res = vec2(d, 3.0);
  d = length(bp - vec3(0.28, 0.52, 0.10)) - 0.050;
  if (d < res.x) res = vec2(d, 7.0);
  return res;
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
  vec3 sky = mix(vec3(0.72, 0.74, 0.72), vec3(0.96, 0.96, 0.93), smoothstep(-0.30, 0.85, d.y));
  float win = smoothstep(0.36, 0.95, dot(d, normalize(vec3(-0.55, 0.75, 0.35))));
  float win2 = smoothstep(0.50, 0.98, dot(d, normalize(vec3(0.60, 0.60, 0.50))));
  return sky + vec3(1.00, 0.99, 0.94) * win * 0.42 + vec3(0.86, 0.94, 1.00) * win2 * 0.20;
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
  for (int i = 0; i < 22; i++) {
    float h = map(ro + rd * t).x;
    if (h < 0.0 && h > -0.04) h = 0.02;
    res = min(res, k * h / t);
    t += clamp(h, 0.05, 0.35);
    if (res < 0.01 || t > 6.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n){
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.045 + 0.11 * float(i);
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
  float diff = (1.02 * ndl * sh + 0.50 * ndf) * occ;
  vec3 refl = reflect(-v, n);
  float fre = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float rimf = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  vec3 e = env(refl) * mix(0.24, 1.0, uDark);
  vec3 hL = normalize(L - v), hF = normalize(F - v);
  float specL = pow(max(dot(n, hL), 0.0), 56.0);
  float specF = pow(max(dot(n, hF), 0.0), 24.0);
  vec3 sc = accent();
  vec3 col;
  if (mat < 1.5) {                                    // graphite
    col = vec3(0.085, 0.098, 0.104) * (0.20 + 1.0 * diff);
    col += e * (0.46 + 0.50 * fre) + vec3(0.86, 0.96, 0.98) * specL * 1.2 * sh;
  } else if (mat < 2.5) {                             // satin ceramic
    col = vec3(0.87, 0.87, 0.83) * (0.16 * occ + 1.00 * diff);
    col += vec3(1.0) * specL * 0.55 * sh + vec3(1.0) * specF * 0.16;
    col += e * 0.14 + env(R) * rimf * 0.18;
  } else if (mat < 3.5) {                             // brass
    col = vec3(0.92, 0.64, 0.30) * (0.12 + 1.00 * diff);
    col += e * vec3(0.92, 0.72, 0.40) * (0.55 + 0.45 * fre) + vec3(1.00, 0.86, 0.62) * specL * 1.1 * sh;
  } else if (mat < 6.5) {                             // floor
    vec3 fc = mix(vec3(0.90, 0.90, 0.88), vec3(0.036, 0.050, 0.054), uDark);
    float pool = exp(-dot(p.xz, p.xz) * 0.09);
    col = fc * (0.30 * occ + 0.78 * diff) * (0.62 + 0.55 * pool);
  } else if (mat < 7.5) {                             // emissive signal
    col = sc * 1.8;
  } else {                                            // coated optical glass
    col = vec3(0.010, 0.020, 0.026) + e * (0.40 + 0.40 * fre) + sc * 0.09
        + vec3(0.9, 1.0, 1.0) * specF * 1.1 + vec3(0.9, 1.0, 1.0) * specL * 0.7;
  }
  return col;
}

vec3 tonemap(vec3 c){ c = c / (1.0 + c); return pow(max(c, 0.0), vec3(0.4545)); }

void main(){
  vec2 uv = (gl_FragCoord.xy / uRes - 0.5) * 2.0;
  uv.x *= uRes.x / uRes.y;
  vec3 ta = uTarget;
  vec3 ro = ta + normalize(vec3(0.0, 0.38, 1.0)) * uDist;
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(uv.x * rt + uv.y * up + uFov * fw);

  vec3 bg = env(rd) * mix(1.0, 0.62, uDark);
  float t = 0.0, mat = 0.0;
  bool hit = false;
  for (int i = 0; i < 96; i++) {
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0014 * (1.0 + t * 0.2)) { hit = true; mat = h.y; break; }
    t += h.x * 0.88;
    if (t > 22.0) break;
  }
  vec3 col = bg;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    vec3 s = shade(p, n, -rd, mat);
    float fog = exp(-max(0.0, t - 9.0) * 0.10);
    col = mix(bg, s, fog);
  }
  col = uDark > 0.5 ? tonemap(col * 1.08) : pow(clamp(col, 0.0, 1.0), vec3(0.4545));
  vec2 q = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - mix(0.0, 0.24, uDark) * dot(q, q);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 240.0;
  gl_FragColor = vec4(col, 1.0);
}
`;
