/* Flume mechanism studio — fragment shader (SDF raymarch, baked lighting for still artboards).
   Five mechanisms on a shared machined rail:
     M0 Collect  intake horns        x = -4.8
     M1 Store    buffer drum         x = -2.4
     M2 Clean    ring + sieve        x =  0.0
     M3 Analyse  octahedral cage     x =  2.4
     M4 Deliver  emitter fan         x =  4.8
   State per mechanism: 0 working, 1 degraded, 2 failed, 3 inactive  (uniforms uS0..uS4).
   Material ids: 1 graphite, 2 ceramic, 3 brass, 4 signal glass, 5 emissive strip, 6 floor, 7 core/bead. */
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
vec3 rotZ(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }

vec2 map(vec3 p){
  vec2 res = vec2(1e5, 0.0);
  float d;

  // studio floor
  d = p.y + 0.95;
  if (d < res.x) res = vec2(d, 6.0);

  // shared machined rail + flow strip
  if (length(p - vec3(0.0, -0.80, 0.0)) < 8.2) {
    d = sdBox(p - vec3(0.0, -0.80, 0.0), vec3(6.3, 0.06, 0.26)) - 0.035;
    if (d < res.x) res = vec2(d, 1.0);
    d = sdBox(p - vec3(0.0, -0.705, 0.0), vec3(6.1, 0.008, 0.085));
    if (d < res.x) res = vec2(d, 5.0);
  }

  // ---- M0 Collect: converging intake horns (x = -4.8)
  {
    vec3 q = p - vec3(-4.6, 0.0, 0.0);
    if (length(q) < 2.3) {
      d = sdCylZ(q - vec3(0.0, -0.42, 0.0), 0.30, 0.34) - 0.04;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusZ(q - vec3(0.0, -0.42, 0.0), 0.305, 0.062);
      if (d < res.x) res = vec2(d, 4.0);
      for (int k = 0; k < 3; k++) {
        float a = 1.5708 + (float(k) - 1.0) * 0.62;
        vec2 dir = vec2(cos(a), sin(a));
        vec3 st = vec3(0.0, -0.42, 0.0);
        vec3 mo = st + vec3(dir * 1.50, 0.0);
        d = sdCap(q, st, mo, 0.10);
        if (d < res.x) res = vec2(d, 4.0);
        vec3 rp = rotZ(q - mo, -a);
        d = sdTorusX(rp, 0.255, 0.060);
        if (d < res.x) res = vec2(d, 3.0);
        d = sdTorusX(rp + vec3(0.50, 0.0, 0.0), 0.170, 0.046);
        if (d < res.x) res = vec2(d, 3.0);
        d = length(q - mo - vec3(dir * 0.05, 0.0)) - 0.085;
        if (d < res.x) res = vec2(d, 7.0);
      }
    }
  }

  // ---- M1 Store: buffer drum (x = -2.4)
  {
    vec3 q = p - vec3(-2.3, 0.0, 0.0);
    if (length(q) < 1.6) {
      d = sdCylY(q - vec3(0.0, 0.03, 0.0), 0.66, 0.68) - 0.05;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdTorusY(q - vec3(0.0, -0.40, 0.0), 0.713, 0.046);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdTorusY(q - vec3(0.0, 0.46, 0.0), 0.713, 0.046);
      if (d < res.x) res = vec2(d, 3.0);
      d = sdTorusY(q - vec3(0.0, 0.03, 0.0), 0.706, 0.105);
      if (d < res.x) res = vec2(d, 4.0);
      d = sdCylY(q - vec3(0.0, 0.765, 0.0), 0.44, 0.045) - 0.025;
      if (d < res.x) res = vec2(d, 2.0);
      d = sdCylY(q - vec3(0.0, -0.68, 0.0), 0.54, 0.045) - 0.025;
      if (d < res.x) res = vec2(d, 2.0);
    }
  }

  // ---- M2 Clean: ring frame, sieve bars, reject chute (x = 0)
  {
    vec3 q = p - vec3(0.0, 0.0, 0.0);
    if (length(q) < 2.2) {
      d = sdTorusZ(q - vec3(0.0, 0.30, 0.0), 0.96, 0.11);
      if (d < res.x) res = vec2(d, 1.0);
      for (int k = 0; k < 5; k++) {
        float off = (float(k) - 2.0) * 0.33;
        float hw = sqrt(max(0.0, 0.82 * 0.82 - off * off));
        d = sdCap(q, vec3(-hw, 0.30 + off, 0.0), vec3(hw, 0.30 + off, 0.0), 0.026);
        if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(q, vec3(off, 0.30 - hw, 0.0), vec3(off, 0.30 + hw, 0.0), 0.026);
        if (d < res.x) res = vec2(d, 3.0);
      }
      // reject chute behind the ring
      vec3 c0 = vec3(0.55, -0.30, -0.20);
      vec3 c1 = vec3(1.45, -0.80, -0.30);
      d = sdCap(q, c0, c1, 0.135);
      if (d < res.x) res = vec2(d, 1.0);
      vec3 cd = normalize(c1 - c0);
      vec3 rp = rotZ(q - c1, -atan(cd.y, cd.x));
      d = sdTorusX(rp, 0.175, 0.045);
      if (d < res.x) res = vec2(d, 3.0);
      for (int k = 0; k < 3; k++) {
        vec3 bp = c0 + (c1 - c0) * (0.30 + float(k) * 0.24) + vec3(0.0, 0.16, 0.04);
        d = length(q - bp) - 0.052;
        if (d < res.x) res = vec2(d, 7.0);
      }
    }
  }

  // ---- M3 Analyse: octahedral edge cage around a core (x = 2.4)
  {
    vec3 q = p - vec3(2.3, 0.0, 0.0);
    if (length(q) < 2.2) {
      vec3 c = q - vec3(0.0, 0.42, 0.0);
      vec3 vx = vec3(1.00, 0.0, 0.0), vy = vec3(0.0, 1.00, 0.0), vz = vec3(0.0, 0.0, 1.00);
      for (int k = 0; k < 2; k++) {
        vec3 s = k == 0 ? vec3(1.0) : vec3(-1.0);
        d = sdCap(c, s * vx, s * vy, 0.040); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, s * vz, 0.040); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vy, s * vz, 0.040); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, -s * vy, 0.040); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vx, -s * vz, 0.040); if (d < res.x) res = vec2(d, 3.0);
        d = sdCap(c, s * vy, -s * vz, 0.040); if (d < res.x) res = vec2(d, 3.0);
      }
      d = length(c) - 0.38;
      if (d < res.x) res = vec2(d, 7.0);
      vec3 gy = rotX(c, 0.42);
      d = sdTorusY(gy, 1.20, 0.042);
      if (d < res.x) res = vec2(d, 1.0);
      d = sdCylY(q - vec3(0.0, -0.60, 0.0), 0.11, 0.14) - 0.02;
      if (d < res.x) res = vec2(d, 1.0);
    }
  }

  // ---- M4 Deliver: hub with fan vanes and emissive tips (x = 4.8)
  {
    vec3 q = p - vec3(4.6, 0.0, 0.0);
    if (length(q) < 2.2) {
      d = sdCylZ(q - vec3(0.0, 0.04, 0.10), 0.30, 0.13) - 0.03;
      if (d < res.x) res = vec2(d, 1.0);
      d = sdCylZ(q - vec3(0.0, 0.04, 0.10), 0.14, 0.15);
      if (d < res.x) res = vec2(d, 4.0);
      vec3 hub = vec3(0.0, 0.04, 0.0);
      for (int k = 0; k < 5; k++) {
        float a = 0.55 + float(k) * 0.52;
        vec3 dir = vec3(cos(a), sin(a), 0.0);
        d = sdCap(q, hub + dir * 0.30, hub + dir * 1.14, 0.055);
        if (d < res.x) res = vec2(d, 2.0);
        d = length(q - hub - dir * 1.24) - 0.075;
        if (d < res.x) res = vec2(d, 7.0);
      }
      d = sdCylY(q - vec3(0.0, -0.62, 0.0), 0.10, 0.14) - 0.02;
      if (d < res.x) res = vec2(d, 1.0);
      vec3 rq = q - vec3(0.0, 0.04, 0.0);
      d = sdTorusZ(rq, 0.72, 0.030);
      if (d < res.x) res = vec2(d, 3.0);
    }
  }
  return res;
}

float stateAt(float x){
  if (x < -3.45) return uS0;
  if (x < -1.15) return uS1;
  if (x <  1.15) return uS2;
  if (x <  3.45) return uS3;
  return uS4;
}
vec3 stateCol(float s){
  if (s < 0.5) return mix(vec3(0.00, 0.52, 0.52), vec3(0.06, 0.86, 0.78), uDark);
  if (s < 1.5) return mix(vec3(0.78, 0.40, 0.02), vec3(1.00, 0.55, 0.10), uDark);
  if (s < 2.5) return mix(vec3(0.70, 0.10, 0.08), vec3(1.00, 0.24, 0.20), uDark);
  return mix(vec3(0.40, 0.45, 0.45), vec3(0.26, 0.33, 0.33), uDark);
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
  vec2 e = vec2(0.0018, 0.0);
  return normalize(vec3(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x));
}

float softShadow(vec3 ro, vec3 rd){
  float res = 1.0;
  float t = 0.04;
  for (int i = 0; i < 26; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 8.0 * h / t);
    t += clamp(h, 0.04, 0.38);
    if (res < 0.01 || t > 10.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float ao(vec3 p, vec3 n){
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.05 + 0.13 * float(i);
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.68;
  }
  return clamp(1.0 - 1.15 * occ, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 n, vec3 v, float mat){
  vec3 L = keyDir();
  vec3 F = fillDir();
  vec3 R = rimDir();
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
  float st = stateAt(p.x);
  vec3 sc = stateCol(st);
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
    col = sc * (0.24 + 0.50 * fre) * (0.40 + 0.60 * sh) + e * 0.20;
    col += sc * 0.75 * (0.42 + 0.58 * max(n.y, 0.0));
  } else if (mat < 5.5) {
    col = sc * (1.05 + 0.35 * sin(p.x * 2.2 - 0.8));
  } else if (mat < 6.5) {
    vec3 fc = mix(vec3(0.80, 0.80, 0.78), vec3(0.042, 0.056, 0.060), uDark);
    float pool = exp(-dot(p.xz, p.xz) * 0.026);
    col = fc * (0.26 * occ + 0.80 * diff) * (0.50 + 0.80 * pool);
  } else {
    col = sc * 1.5;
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

  float t = 0.0;
  float mat = 0.0;
  bool hit = false;
  for (int i = 0; i < 84; i++) {
    vec3 p = ro + rd * t;
    vec2 h = map(p);
    if (h.x < 0.0016 * (1.0 + t * 0.18)) { hit = true; mat = h.y; break; }
    t += h.x * 0.85;
    if (t > 44.0) break;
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
  col *= 1.0 - 0.22 * dot(q, q);
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 220.0;
  gl_FragColor = vec4(col, 1.0);
}
`;
