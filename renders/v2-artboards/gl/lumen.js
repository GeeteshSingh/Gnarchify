/* Lumen character studies — three original bodies, raymarched with the same studio light.
   uChar: 0 Aperture (instrument on a stand), 1 Pebble (ceramic pod), 2 Vessel (slender glass flask)
   uState: 0 idle, 1 listening, 2 working, 3 alert      uOpen: iris/aperture 0..1   uLook: -1..1   */
window.LUMEN_FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uDark;
uniform float uTime;
uniform float uChar;
uniform float uState;
uniform float uOpen;
uniform float uLook;
uniform vec3 uTarget;
uniform float uDist;
uniform float uFov;

float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdCylY(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdCylZ(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xy), p.z)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float sdTorusY(vec3 p, float R, float r){ vec2 q = vec2(length(p.xz) - R, p.y); return length(q) - r; }
float sdTorusZ(vec3 p, float R, float r){ vec2 q = vec2(length(p.xy) - R, p.z); return length(q) - r; }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdEllipsoid(vec3 p, vec3 r){ float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / k1; }
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

vec3 accent(){
  if (uState < 0.5) return mix(vec3(0.02, 0.42, 0.42), vec3(0.08, 0.52, 0.50), uDark);
  if (uState < 2.5) return mix(vec3(0.00, 0.52, 0.52), vec3(0.06, 0.88, 0.80), uDark);
  return mix(vec3(0.78, 0.38, 0.02), vec3(1.00, 0.58, 0.14), uDark);
}
float glowAmt(){ return 0.62 + 0.26 * uState; }

vec2 map(vec3 p){
  vec2 res = vec2(1e5, 0.0);
  float d;
  d = p.y;
  if (d < res.x) res = vec2(d, 6.0);

  if (uChar < 0.5) {
    // ---- A Aperture: optical instrument on a brass stand
    d = sdCylY(p - vec3(0.0, 0.06, 0.0), 0.34, 0.05) - 0.02;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdCylY(p - vec3(0.0, 0.52, 0.0), 0.085, 0.44);
    if (d < res.x) res = vec2(d, 3.0);
    d = sdTorusY(p - vec3(0.0, 0.94, 0.0), 0.15, 0.05);
    if (d < res.x) res = vec2(d, 3.0);
    // head tilts about the collar
    vec3 q = rotZ(p - vec3(0.0, 0.94, 0.0), -uLook * 0.20) + vec3(0.0, 0.94, 0.0);
    vec3 hc = q - vec3(0.0, 1.48, 0.0);
    d = sdCylZ(hc, 0.44, 0.26) - 0.07;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdTorusZ(hc - vec3(0.0, 0.0, 0.30), 0.44, 0.075);
    if (d < res.x) res = vec2(d, 3.0);
    d = sdTorusZ(hc - vec3(0.0, 0.0, -0.28), 0.36, 0.05);
    if (d < res.x) res = vec2(d, 3.0);
    // lens elements + iris
    d = sdCylZ(hc - vec3(0.0, 0.0, 0.395), 0.30, 0.03) - 0.015;
    if (d < res.x) res = vec2(d, 8.0);
    float irisR = mix(0.065, 0.185, uOpen);
    d = sdCylZ(hc - vec3(0.0, 0.0, 0.36), irisR, 0.02) - 0.02;
    if (d < res.x) res = vec2(d, 7.0);
    d = sdTorusZ(hc - vec3(0.0, 0.0, 0.415), 0.215, 0.025);
    if (d < res.x) res = vec2(d, 3.0);
    // side ears
    d = sdBox(hc - vec3(0.55, 0.06, -0.06), vec3(0.05, 0.15, 0.12)) - 0.05;
    if (d < res.x) res = vec2(d, 2.0);
    d = sdBox(hc - vec3(-0.55, 0.06, -0.06), vec3(0.05, 0.15, 0.12)) - 0.05;
    if (d < res.x) res = vec2(d, 2.0);
    // crown
    d = sdTorusY(q - vec3(0.0, 2.02, 0.0), 0.22, 0.045);
    if (d < res.x) res = vec2(d, 3.0);
  } else if (uChar < 1.5) {
    // ---- B Pebble: chunky ceramic pod with a visor band
    vec3 q = p;
    vec3 c = q - vec3(0.0, 0.56, 0.0);
    d = sdBox(c, vec3(0.44, 0.32, 0.34)) - 0.30;
    if (d < res.x) res = vec2(d, 2.0);
    d = sdBox(q - vec3(0.0, 0.62, 0.60), vec3(0.34, 0.085, 0.03)) - 0.06;
    if (d < res.x) res = vec2(d, 1.0);
    // eyes drift with gaze
    float ex = uLook * 0.09;
    float er = mix(0.042, 0.072, uOpen);
    d = length(q - vec3(-0.155 + ex, 0.62, 0.655)) - er;
    if (d < res.x) res = vec2(d, 7.0);
    d = length(q - vec3(0.155 + ex, 0.62, 0.655)) - er;
    if (d < res.x) res = vec2(d, 7.0);
    // feet and side fins
    d = sdCylY(q - vec3(-0.28, 0.05, 0.06), 0.11, 0.055) - 0.02;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdCylY(q - vec3(0.28, 0.05, 0.06), 0.11, 0.055) - 0.02;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdBox(q - vec3(0.72, 0.58, -0.04), vec3(0.07, 0.17, 0.20)) - 0.055;
    if (d < res.x) res = vec2(d, 3.0);
    d = sdBox(q - vec3(-0.72, 0.58, -0.04), vec3(0.07, 0.17, 0.20)) - 0.055;
    if (d < res.x) res = vec2(d, 3.0);
    // antenna nub
    d = sdCap(q, vec3(0.20, 1.04, -0.05), vec3(0.25, 1.30, -0.06), 0.026);
    if (d < res.x) res = vec2(d, 3.0);
    d = length(q - vec3(0.255, 1.34, -0.06)) - 0.050;
    if (d < res.x) res = vec2(d, 7.0);
  } else {
    // ---- C Vessel: slender glass flask on a brass tripod
    vec3 q = rotZ(p - vec3(0.0, 0.30, 0.0), uLook * 0.10) + vec3(0.0, 0.30, 0.0);
    for (int k = 0; k < 3; k++) {
      float a = 0.5236 + float(k) * 2.0944;
      vec3 foot = vec3(cos(a) * 0.40, 0.03, sin(a) * 0.40);
      d = sdCap(q, vec3(0.0, 0.42, 0.0), foot, 0.035);
      if (d < res.x) res = vec2(d, 3.0);
    }
    d = sdTorusY(q - vec3(0.0, 0.42, 0.0), 0.13, 0.035);
    if (d < res.x) res = vec2(d, 3.0);
    // glass body
    d = sdEllipsoid(q - vec3(0.0, 1.05, 0.0), vec3(0.36, 0.60, 0.36));
    if (d < res.x) res = vec2(d, 4.0);
    // fluid inside, level follows state
    float lvl = 0.72 + 0.12 * uState;
    d = sdEllipsoid(q - vec3(0.0, lvl + 0.22, 0.0), vec3(0.23, 0.30, 0.23));
    if (d < res.x) res = vec2(d, 7.0);
    // neck + lip
    d = sdCylY(q - vec3(0.0, 1.72, 0.0), 0.095, 0.13);
    if (d < res.x) res = vec2(d, 3.0);
    d = sdTorusY(q - vec3(0.0, 1.86, 0.0), 0.13, 0.04);
    if (d < res.x) res = vec2(d, 3.0);
    // floating collar ring
    vec3 gq = rotY(q - vec3(0.0, 1.30, 0.0), 0.35);
    d = sdTorusY(gq, 0.50, 0.022);
    if (d < res.x) res = vec2(d, 1.0);
  }
  return res;
}

vec3 keyDir(){ return normalize(vec3(-0.50, 0.92, -0.38)); }
vec3 fillDir(){ return normalize(vec3(0.45, 0.32, 0.85)); }
vec3 rimDir(){ return normalize(vec3(0.80, 0.28, 0.42)); }

vec3 env(vec3 d){
  if (uDark > 0.5) {
    vec3 sky = mix(vec3(0.008, 0.014, 0.018), vec3(0.030, 0.052, 0.058), smoothstep(-0.4, 0.9, d.y));
    float b1 = smoothstep(0.55, 0.97, dot(d, normalize(vec3(-0.5, 0.8, 0.45))));
    float b2 = smoothstep(0.72, 0.99, dot(d, normalize(vec3(0.8, 0.25, 0.3))));
    float strip = smoothstep(0.80, 0.98, d.y) * (0.35 + 0.65 * smoothstep(0.1, 0.8, -d.z));
    return sky + vec3(0.80, 1.00, 0.96) * b1 * 1.55 + vec3(1.00, 0.70, 0.42) * b2 * 0.50 + vec3(0.55, 0.75, 0.74) * strip * 0.85;
  }
  vec3 sky = mix(vec3(0.30, 0.32, 0.31), vec3(0.66, 0.67, 0.64), smoothstep(-0.3, 0.9, d.y));
  float b1 = smoothstep(0.42, 0.97, dot(d, normalize(vec3(-0.5, 0.85, 0.45))));
  float b2 = smoothstep(0.75, 0.99, dot(d, normalize(vec3(0.8, 0.3, 0.3))));
  return sky + vec3(1.00, 0.99, 0.95) * b1 * 0.55 + vec3(1.00, 0.85, 0.70) * b2 * 0.16;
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
  for (int i = 0; i < 22; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 8.0 * h / t);
    t += clamp(h, 0.04, 0.34);
    if (res < 0.01 || t > 8.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n){
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.04 + 0.11 * float(i);
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.68;
  }
  return clamp(1.0 - 1.15 * occ, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 n, vec3 v, float mat){
  vec3 L = keyDir(), F = fillDir(), R = rimDir();
  float ndl = max(dot(n, L), 0.0);
  float ndf = max(dot(n, F), 0.0);
  float sh = softShadow(p + n * 0.03, L);
  float occ = ao(p, n);
  float diff = (0.95 * ndl * sh + 0.40 * ndf) * occ;
  vec3 refl = reflect(-v, n);
  float fre = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  float rimf = pow(1.0 - max(dot(n, v), 0.0), 2.2);
  vec3 e = env(refl) * mix(0.42, 1.0, uDark);
  vec3 eR = env(R);
  vec3 sc = accent() * glowAmt();
  vec3 rim = eR * rimf * 0.55;
  vec3 col;
  if (mat < 1.5) {
    col = vec3(0.115, 0.130, 0.138) * (0.22 + 0.95 * diff);
    col += e * (0.42 + 0.55 * fre);
    col += vec3(0.90, 1.00, 1.00) * pow(max(dot(refl, L), 0.0), 42.0) * 1.1 * sh;
    col += rim * 0.55;
  } else if (mat < 2.5) {
    col = vec3(0.84, 0.84, 0.80) * (0.16 * occ + 1.00 * diff);
    col += vec3(1.0) * pow(max(dot(refl, L), 0.0), 22.0) * 0.30 * sh;
    col += e * 0.10 + rim * 0.32;
  } else if (mat < 3.5) {
    col = vec3(0.90, 0.64, 0.32) * (0.14 + 1.00 * diff);
    col += e * vec3(0.92, 0.74, 0.44) * (0.45 + 0.45 * fre);
    col += rim * vec3(0.90, 0.70, 0.40) * 0.30;
  } else if (mat < 4.5) {
    col = sc * (0.26 + 0.50 * fre) * (0.40 + 0.60 * sh) + e * 0.22;
    col += sc * 0.55 * (0.40 + 0.60 * max(n.y, 0.0));
  } else if (mat < 5.5) {
    col = sc * 1.0;
  } else if (mat < 6.5) {
    vec3 fc = mix(vec3(0.80, 0.80, 0.78), vec3(0.042, 0.056, 0.060), uDark);
    float pool = exp(-dot(p.xz, p.xz) * 0.06);
    col = fc * (0.26 * occ + 0.80 * diff) * (0.50 + 0.80 * pool);
  } else if (mat < 7.5) {
    col = sc * 1.25;
  } else {
    col = vec3(0.015, 0.030, 0.036) + e * (0.50 + 0.45 * fre) + sc * 0.22;
    col += vec3(0.9, 1.0, 1.0) * pow(max(dot(refl, L), 0.0), 60.0) * 0.8 * sh;
  }
  return col;
}

vec3 tonemap(vec3 c){ c = c / (1.0 + c); return pow(max(c, 0.0), vec3(0.4545)); }

void main(){
  vec2 uv = (gl_FragCoord.xy / uRes - 0.5) * 2.0;
  uv.x *= uRes.x / uRes.y;
  vec3 ta = uTarget;
  vec3 ro = ta + normalize(vec3(0.0, 0.35, 1.0)) * uDist;
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(uv.x * rt + uv.y * up + uFov * fw);

  float t = 0.0;
  float mat = 0.0;
  bool hit = false;
  for (int i = 0; i < 84; i++) {
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0014 * (1.0 + t * 0.2)) { hit = true; mat = h.y; break; }
    t += h.x * 0.85;
    if (t > 26.0) break;
  }
  vec3 bg = env(rd) * 0.82;
  vec3 col = bg;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    col = shade(p, n, -rd, mat);
    float fog = exp(-t * (mat > 5.5 ? 0.075 : 0.012));
    col = mix(bg, col, fog);
  }
  col = tonemap(col * (uDark > 0.5 ? 1.06 : 0.92));
  vec2 q = gl_FragCoord.xy / uRes - 0.5;
  col *= 1.0 - 0.20 * dot(q, q);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 220.0;
  gl_FragColor = vec4(col, 1.0);
}
`;
