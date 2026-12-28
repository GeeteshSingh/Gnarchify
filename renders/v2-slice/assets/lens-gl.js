/* Lens companion — a real-time raymarched orb: ceramic shell, machined brass collar, glass lens.
 * Light WebGL (~4 kB of shader, no library). Falls back to an inline SVG when WebGL is unavailable. */
(function () {
  const VS = 'attribute vec2 aPos;varying vec2 vUv;void main(){vUv=aPos;gl_Position=vec4(aPos,0.0,1.0);}';
  const FS = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform float uTime; uniform vec3 uIris; uniform float uAperture; uniform float uSpin; uniform float uRoll;',
    'uniform vec2 uLook; uniform float uLight; uniform float uDark;',
    'float sdEllipsoid(vec3 p, vec3 r){ float k0=length(p/r); float k1=length(p/(r*r)); return k0*(k0-1.0)/k1; }',
    'vec3 rotY(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z); }',
    'vec3 rotX(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }',
    'vec2 map(vec3 p){',
    '  float body=sdEllipsoid(p,vec3(0.80,0.74,0.72));',
    '  vec3 q=p-vec3(0.0,0.02,0.60); float collar=length(vec2(length(q.xy)-0.47,q.z))-0.072;',
    '  float lens=length(p-vec3(0.0,0.02,0.47))-0.325;',
    '  float stud=length(p-vec3(0.0,0.775,0.08))-0.085;',
    '  float d=body; float m=1.0;',
    '  if(collar<d){d=collar;m=2.0;}',
    '  if(lens<d){d=lens;m=3.0;}',
    '  if(stud<d){d=stud;m=2.0;}',
    '  return vec2(d,m);',
    '}',
    'vec3 normalAt(vec3 p){ vec2 e=vec2(0.0015,0.0); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }',
    'vec3 env(vec3 d){',
    '  float g=smoothstep(-0.55,0.85,d.y);',
    '  vec3 c=mix(vec3(0.10,0.13,0.14),vec3(0.46,0.56,0.58),g);',
    '  float b1=smoothstep(0.70,0.985,dot(d,normalize(vec3(-0.45,0.78,0.5))));',
    '  float b2=smoothstep(0.80,0.995,dot(d,normalize(vec3(0.72,0.12,0.42))));',
    '  c+=vec3(1.0,0.98,0.94)*b1*1.55+vec3(0.72,0.86,1.0)*b2*0.75;',
    '  return c;',
    '}',
    'void main(){',
    '  vec2 uv=vUv;',
    '  vec3 ro=vec3(0.0,0.0,3.05);',
    '  vec3 rd=normalize(vec3(uv.x*0.9,uv.y*0.9,-2.4));',
    '  float yaw=uLook.x*0.42+sin(uTime*0.55)*0.20;',
    '  float pit=uLook.y*0.30+sin(uTime*0.42+1.0)*0.045;',
    '  ro=rotY(rotX(ro,pit),yaw); rd=rotY(rotX(rd,pit),yaw);',
    '  ro=rotY(rotX(ro,uRoll*0.0),0.0);',
    '  // roll the model around z by rotating the ray in xy',
    '  float cr=cos(uRoll), sr=sin(uRoll);',
    '  ro.xy=vec2(cr*ro.x-sr*ro.y, sr*ro.x+cr*ro.y);',
    '  rd.xy=vec2(cr*rd.x-sr*rd.y, sr*rd.x+cr*rd.y);',
    '  float t=0.0; float m=0.0; bool hit=false;',
    '  for(int i=0;i<64;i++){',
    '    vec3 p=ro+rd*t; vec2 h=map(p);',
    '    if(h.x<0.0012){ m=h.y; hit=true; break; }',
    '    t+=h.x*0.86; if(t>6.0) break;',
    '  }',
    '  vec3 col=vec3(0.0); float alpha=0.0;',
    '  if(hit){',
    '    vec3 p=ro+rd*t; vec3 n=normalAt(p); vec3 v=-rd;',
    '    vec3 L=normalize(vec3(-0.45,0.80,0.62));',
    '    float diff=max(dot(n,L),0.0);',
    '    vec3 refl=reflect(rd,n);',
    '    float fres=pow(1.0-clamp(dot(n,v),0.0,1.0),4.0);',
    '    float spec=pow(max(dot(refl,L),0.0),42.0);',
    '    if(m<1.5){',
    '      vec3 alb=vec3(0.84,0.88,0.85);',
    '      float wrap=0.5+0.5*dot(n,L);',
    '      vec3 amb=mix(vec3(0.20,0.24,0.235),vec3(0.12,0.16,0.17),uDark);',
    '      col=alb*(amb+pow(wrap,1.7)*0.95*uLight);',
    '      col+=env(refl)*(0.05+0.46*fres);',
    '      col+=vec3(1.0,0.99,0.96)*pow(max(dot(n,normalize(L+v)),0.0),70.0)*0.46;',
    '      float rim=pow(1.0-clamp(dot(n,v),0.0,1.0),2.2);',
    '      col+=mix(vec3(0.30,0.38,0.38),vec3(0.26,0.46,0.45),uDark)*rim*0.30;',
    '      float bounce=1.0-smoothstep(0.05,0.72,length(p.xy-vec2(0.0,0.02)));',
    '      col+=uIris*bounce*0.12;',
    '    } else if(m<2.5){',
    '      vec3 albm=vec3(0.82,0.60,0.32);',
    '      col=albm*env(refl)*1.35+albm*spec*1.5+albm*diff*0.10;',
    '    } else {',
    '      vec2 ip=(p.xy-vec2(0.0,0.02))/0.325; float rad=length(ip); float ang=atan(ip.y,ip.x);',
    '      float ap=uAperture;',
    '      float blades=0.5+0.5*sin(ang*9.0+rad*3.2+uSpin);',
    '      vec3 mid=mix(uIris*0.28,uIris*0.92,blades)*mix(1.0,0.45,smoothstep(0.45,1.0,rad));',
    '      float inHole=smoothstep(ap+0.02,ap-0.02,rad);',
    '      float holeCore=smoothstep(ap*0.66,0.0,rad);',
    '      float ring=smoothstep(ap+0.075,ap+0.02,rad)*smoothstep(ap-0.01,ap+0.02,rad);',
    '      vec3 iris=mix(mid,uIris*0.04,inHole);',
    '      iris+=uIris*ring*1.35;',
    '      iris+=uIris*holeCore*0.20;',
    '      iris*=mix(1.15,0.55,smoothstep(0.86,1.0,rad));',
    '      vec3 gcol=mix(iris,env(refl),clamp(0.08+fres*0.85,0.0,1.0));',
    '      gcol+=vec3(1.0)*pow(max(dot(refl,L),0.0),140.0)*1.7;',
    '      gcol+=vec3(0.95,0.98,1.0)*pow(max(dot(refl,normalize(vec3(0.55,0.35,0.8))),0.0),70.0)*0.55;',
    '      gcol+=uIris*0.12;',
    '      col=gcol;',
    '    }',
    '    col=col/(1.0+col*0.55);',
    '    col=pow(col,vec3(0.4545));',
    '    alpha=1.0;',
    '  }',
    '  gl_FragColor=vec4(col*alpha,alpha);',
    '}',
  ].join('\n');

  const STATE_LOOK = {
    idle:        { iris: ['#a26a1c', '#e7b36a'], aperture: 0.42, roll: 0.0,  spin: 0.0 },
    explaining:  { iris: ['#0a6a66', '#6fe7d0'], aperture: 0.30, roll: -0.10, spin: 0.0 },
    validating:  { iris: ['#1c57a0', '#8cb6ff'], aperture: 0.25, roll: 0.06,  spin: 0.0 },
    processing:  { iris: ['#1c57a0', '#8cb6ff'], aperture: 0.20, roll: 0.0,   spin: 1.4 },
    waiting:     { iris: ['#5d6763', '#93a19e'], aperture: 0.36, roll: 0.11,  spin: 0.0 },
    warning:     { iris: ['#9a5507', '#f0a93b'], aperture: 0.23, roll: 0.16,  spin: 0.0 },
    failure:     { iris: ['#a8231b', '#ff8073'], aperture: 0.12, roll: 0.24, spin: 0.0 },
    recovery:    { iris: ['#0d6b55', '#4fd8bb'], aperture: 0.46, roll: -0.16, spin: 0.0 },
  };

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const SVG_FALLBACK =
    '<svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">' +
    '<defs>' +
    '<radialGradient id="lg-b" cx="34%" cy="28%" r="80%"><stop offset="0" stop-color="#f6f7f2"/><stop offset=".62" stop-color="#c9d3cf"/><stop offset="1" stop-color="#8fa09c"/></radialGradient>' +
    '<radialGradient id="lg-m" cx="30%" cy="30%" r="80%"><stop offset="0" stop-color="#f3d39a"/><stop offset=".55" stop-color="#b07a2e"/><stop offset="1" stop-color="#6f4713"/></radialGradient>' +
    '<radialGradient id="lg-l" cx="36%" cy="30%" r="78%"><stop offset="0" stop-color="#f7fbfa"/><stop offset=".5" stop-color="#9fb9b3"/><stop offset="1" stop-color="#223436"/></radialGradient>' +
    '</defs>' +
    '<ellipse cx="100" cy="102" rx="72" ry="68" fill="url(#lg-b)"/>' +
    '<circle cx="100" cy="100" r="46" fill="none" stroke="url(#lg-m)" stroke-width="12"/>' +
    '<circle cx="100" cy="100" r="38" fill="url(#lg-l)"/>' +
    '<circle cx="100" cy="100" r="13" fill="#12201f"/>' +
    '<circle cx="94" cy="84" r="9" fill="#ffffff" opacity=".55"/>' +
    '</svg>';

  class Orb {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.opts = opts;
      this.sizeCss = opts.size || 0;
      this.stateName = 'idle';
      this.look = { x: 0, y: 0, tx: 0, ty: 0 };
      this.time = 0;
      this.static = !!opts.static;
      this.running = false;
      this.spin = 0;
      this.gl = null;
      this._init();
    }

    _init() {
      let gl = null;
      try {
        gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }) ||
          this.canvas.getContext('experimental-webgl', { alpha: true });
      } catch (e) { gl = null; }
      if (!gl) { this.fallback(); return; }
      const mk = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      let prog;
      try {
        prog = gl.createProgram();
        gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      } catch (e) { this.fallback(); return; }
      this.gl = gl; this.prog = prog;
      this.loc = {
        time: gl.getUniformLocation(prog, 'uTime'), iris: gl.getUniformLocation(prog, 'uIris'),
        aperture: gl.getUniformLocation(prog, 'uAperture'), spin: gl.getUniformLocation(prog, 'uSpin'),
        roll: gl.getUniformLocation(prog, 'uRoll'), look: gl.getUniformLocation(prog, 'uLook'),
        light: gl.getUniformLocation(prog, 'uLight'), dark: gl.getUniformLocation(prog, 'uDark'),
      };
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this._sync();
      this.draw(0);
      if (!this.static) this.start();
    }

    fallback() {
      this.gl = null;
      if (this.opts.svg !== false) {
        const holder = document.createElement('span');
        holder.innerHTML = SVG_FALLBACK;
        holder.style.cssText = 'display:block;width:100%;height:100%';
        this.canvas.replaceWith(holder.firstChild);
      }
    }

    _sync() {
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(24, Math.round(r.width || this.sizeCss || 64));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.round(w * dpr);
      if (this.px !== px) { this.px = px; this.canvas.width = px; this.canvas.height = px; }
    }

    setState(name) {
      if (!STATE_LOOK[name]) return;
      this.stateName = name;
      if (!this.running && this.gl) this.draw(this.time || 0);
    }

    setLook(x, y) { this.look.tx = Math.max(-1, Math.min(1, x)); this.look.ty = Math.max(-1, Math.min(1, y)); }

    start() {
      if (this.running || !this.gl || this.static) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      this.running = true;
      this._t0 = performance.now();
      const loop = (ts) => {
        if (!this.running) return;
        const t = (ts - this._t0) / 1000;
        this.time = t;
        this.look.x += (this.look.tx - this.look.x) * 0.08;
        this.look.y += (this.look.ty - this.look.y) * 0.08;
        const st = STATE_LOOK[this.stateName];
        if (st.spin) this.spin += 0.06;
        this.draw(t);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    stop() { this.running = false; }
    refresh() { this._sync(); this.draw(this.time || 0); }

    draw(t) {
      const gl = this.gl;
      if (!gl) return;
      this._sync();
      const st = STATE_LOOK[this.stateName] || STATE_LOOK.idle;
      const dark = document.documentElement.dataset.theme === 'dark';
      const iris = hexToRgb(st.iris[dark ? 1 : 0]);
      const u = this.loc;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.uniform1f(u.time, t);
      gl.uniform3f(u.iris, iris[0], iris[1], iris[2]);
      gl.uniform1f(u.aperture, st.aperture);
      gl.uniform1f(u.spin, this.spin);
      gl.uniform1f(u.roll, st.roll);
      gl.uniform2f(u.look, this.look.x, this.look.y);
      gl.uniform1f(u.light, dark ? 0.85 : 1.0);
      gl.uniform1f(u.dark, dark ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  window.LensGL = { Orb, STATE_LOOK, SVG_FALLBACK };
})();
