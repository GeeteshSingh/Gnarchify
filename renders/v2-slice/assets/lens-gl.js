/* Lens companion — "Lumen", a raymarched two-eyed instrument: satin ceramic shell, two glass eyes
 * in machined brass collars, a brass crest. Light WebGL (~5 kB of shader, no library).
 * States change the aperture, iris colour, eyelids, gaze and roll. Falls back to inline SVG on
 * any WebGL failure, context loss, or ?nogl=1. */
(function () {
  const VS = 'attribute vec2 aPos;varying vec2 vUv;void main(){vUv=aPos;gl_Position=vec4(aPos,0.0,1.0);}';
  const FS = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform float uTime; uniform vec3 uIris; uniform float uAperture; uniform float uSpin; uniform float uRoll;',
    'uniform vec2 uLook; uniform float uLight; uniform float uDark; uniform float uOpen;',
    'float sdEllipsoid(vec3 p, vec3 r){ float k0=length(p/r); float k1=length(p/(r*r)); return k0*(k0-1.0)/k1; }',
    'vec3 rotY(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z); }',
    'vec3 rotX(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }',
    'const vec3 EA=vec3(-0.27,0.10,0.42); const float RA=0.275;',
    'const vec3 EB=vec3(0.30,-0.02,0.42); const float RB=0.215;',
    'const vec3 CREST=vec3(0.02,0.745,0.02);',
    'vec2 map(vec3 p){',
    '  float body=sdEllipsoid(p-vec3(0.02,-0.03,0.0),vec3(0.80,0.72,0.66));',
    '  vec3 qa=p-vec3(-0.27,0.10,0.54); float colA=length(vec2(length(qa.xy)-0.292,qa.z))-0.052;',
    '  vec3 qb=p-vec3(0.30,-0.02,0.54); float colB=length(vec2(length(qb.xy)-0.232,qb.z))-0.046;',
    '  float lidY=EA.y+(uOpen*2.0-1.0)*RA*0.97;',
    '  float lidYB=EB.y+(min(uOpen*1.08,1.0)*2.0-1.0)*RB*0.97;',
    '  float eyeA=max(length(p-EA)-RA,p.y-lidY);',
    '  float eyeB=max(length(p-EB)-RB,p.y-lidYB);',
    '  float crest=sdEllipsoid(p-CREST,vec3(0.17,0.115,0.10));',
    '  float d=body; float m=1.0;',
    '  if(colA<d){d=colA;m=2.0;} if(colB<d){d=colB;m=2.0;} if(crest<d){d=crest;m=2.0;}',
    '  if(eyeA<d){d=eyeA;m=3.0;} if(eyeB<d){d=eyeB;m=3.0;}',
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
    'vec3 eyeColor(vec3 p, vec3 centre, float rad, vec3 refl, vec3 n, vec3 rd){',
    '  vec2 q=(p.xy-centre.xy)/rad;',
    '  vec2 ip=q-uLook*0.30;',
    '  float r=length(ip); float ang=atan(ip.y,ip.x);',
    '  float blades=0.5+0.5*sin(ang*10.0+r*3.0+uSpin);',
    '  vec3 mid=mix(uIris*0.30,uIris*0.95,blades)*mix(1.0,0.5,smoothstep(0.45,1.0,r));',
    '  float ap=uAperture;',
    '  float inHole=smoothstep(ap+0.025,ap-0.025,r);',
    '  float ring=smoothstep(ap+0.08,ap+0.02,r)*smoothstep(ap-0.012,ap+0.02,r);',
    '  vec3 iris=mix(mid,uIris*0.035,inHole);',
    '  iris+=uIris*ring*1.3;',
    '  iris+=uIris*smoothstep(ap*0.55,0.0,r)*0.18;',
    '  iris*=mix(1.15,0.5,smoothstep(0.88,1.0,r));',
    '  float fres=pow(1.0-clamp(dot(n,-rd),0.0,1.0),4.0);',
    '  vec3 gcol=mix(iris,env(refl),clamp(0.08+fres*0.82,0.0,1.0));',
    '  gcol+=vec3(1.0)*pow(max(dot(refl,normalize(vec3(-0.45,0.80,0.62))),0.0),140.0)*1.8;',
    '  float catch1=smoothstep(0.19,0.03,length(q-vec2(-0.30,0.32)));',
    '  float catch2=smoothstep(0.09,0.01,length(q-vec2(0.26,-0.22)));',
    '  gcol+=vec3(1.0,0.99,0.96)*(catch1*0.85+catch2*0.35);',
    '  gcol+=uIris*0.10;',
    '  return gcol;',
    '}',
    'void main(){',
    '  vec2 uv=vUv;',
    '  vec3 ro=vec3(0.0,0.0,3.05);',
    '  vec3 rd=normalize(vec3(uv.x*0.96,uv.y*0.96,-2.4));',
    '  float yaw=uLook.x*0.30+sin(uTime*0.5)*0.13;',
    '  float pit=uLook.y*0.18+sin(uTime*0.4+1.0)*0.035;',
    '  ro=rotY(rotX(ro,pit),yaw); rd=rotY(rotX(rd,pit),yaw);',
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
    '      vec3 amb=mix(vec3(0.19,0.23,0.225),vec3(0.12,0.16,0.17),uDark);',
    '      col=alb*(amb+pow(wrap,1.7)*0.98*uLight);',
    '      col+=env(refl)*(0.05+0.44*fres);',
    '      col+=vec3(1.0,0.99,0.96)*pow(max(dot(n,normalize(L+v)),0.0),70.0)*0.46;',
    '      float rim=pow(1.0-clamp(dot(n,v),0.0,1.0),2.2);',
    '      col+=mix(vec3(0.30,0.38,0.38),vec3(0.26,0.46,0.45),uDark)*rim*0.30;',
    '      float glowA=1.0-smoothstep(0.0,0.62,length(p.xy-EA.xy));',
    '      float glowB=1.0-smoothstep(0.0,0.5,length(p.xy-EB.xy));',
    '      col+=uIris*(glowA+glowB)*0.10;',
    '    } else if(m<2.5){',
    '      vec3 albm=vec3(0.84,0.62,0.33);',
    '      col=albm*env(refl)*1.35+albm*spec*1.5+albm*diff*0.10;',
    '    } else {',
    '      float da=length((p-EA).xy);',
    '      float db=length((p-EB).xy);',
    '      if(da<db) col=eyeColor(p,EA,RA,refl,n,rd); else col=eyeColor(p,EB,RB,refl,n,rd);',
    '    }',
    '    col=col/(1.0+col*0.55);',
    '    col=pow(col,vec3(0.4545));',
    '    alpha=1.0;',
    '  }',
    '  gl_FragColor=vec4(col*alpha,alpha);',
    '}',
  ].join('\n');

  const STATE_LOOK = {
    idle:       { iris: ['#a26a1c', '#e7b36a'], aperture: 0.42, open: 0.93, roll: 0.0,   spin: 0.0, look: [0, 0] },
    explaining: { iris: ['#0a6a66', '#6fe7d0'], aperture: 0.30, open: 0.96, roll: -0.06, spin: 0.0, look: [-0.15, 0.12] },
    validating: { iris: ['#1c57a0', '#8cb6ff'], aperture: 0.25, open: 0.78, roll: 0.04,  spin: 0.0, look: [0.05, 0.18] },
    processing: { iris: ['#1c57a0', '#8cb6ff'], aperture: 0.20, open: 0.74, roll: 0.0,   spin: 1.4, look: [0, 0.05] },
    waiting:    { iris: ['#5d6763', '#93a19e'], aperture: 0.40, open: 0.86, roll: 0.08,  spin: 0.0, look: [0, -0.3] },
    warning:    { iris: ['#9a5507', '#f0a93b'], aperture: 0.24, open: 0.56, roll: 0.13,  spin: 0.0, look: [0.1, -0.15] },
    failure:    { iris: ['#a8231b', '#ff8073'], aperture: 0.13, open: 0.34, roll: 0.22,  spin: 0.0, look: [0, -0.5] },
    recovery:   { iris: ['#0d6b55', '#4fd8bb'], aperture: 0.48, open: 1.0,  roll: -0.15, spin: 0.0, look: [0, 0.22] },
  };

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const SVG_FALLBACK =
    '<svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">' +
    '<defs>' +
    '<radialGradient id="lg-b" cx="34%" cy="26%" r="82%"><stop offset="0" stop-color="#f7f8f3"/><stop offset=".6" stop-color="#cbd5d1"/><stop offset="1" stop-color="#8c9d99"/></radialGradient>' +
    '<radialGradient id="lg-m" cx="30%" cy="28%" r="82%"><stop offset="0" stop-color="#f3d39a"/><stop offset=".55" stop-color="#b07a2e"/><stop offset="1" stop-color="#6f4713"/></radialGradient>' +
    '<radialGradient id="lg-e" cx="36%" cy="28%" r="80%"><stop offset="0" stop-color="#f7fbfa"/><stop offset=".42" stop-color="#b6c8c3"/><stop offset=".68" stop-color="#3d6f6c"/><stop offset="1" stop-color="#16302f"/></radialGradient>' +
    '</defs>' +
    '<ellipse cx="104" cy="58" rx="20" ry="14" fill="url(#lg-m)"/>' +
    '<ellipse cx="100" cy="106" rx="72" ry="66" fill="url(#lg-b)"/>' +
    '<circle cx="74" cy="100" r="30" fill="none" stroke="url(#lg-m)" stroke-width="10"/>' +
    '<circle cx="74" cy="100" r="25" fill="url(#lg-e)"/>' +
    '<circle cx="74" cy="100" r="9" fill="#10201f"/>' +
    '<circle cx="68" cy="92" r="4.5" fill="#fff" opacity=".7"/>' +
    '<circle cx="131" cy="104" r="23" fill="none" stroke="url(#lg-m)" stroke-width="8"/>' +
    '<circle cx="131" cy="104" r="19" fill="url(#lg-e)"/>' +
    '<circle cx="131" cy="104" r="7" fill="#10201f"/>' +
    '<circle cx="126" cy="98" r="3.5" fill="#fff" opacity=".7"/>' +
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
      this.force2d = /[?&]nogl=1/.test(location.search);
      this._init();
    }

    _init() {
      let gl = null;
      if (!this.force2d) {
        try {
          gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }) ||
            this.canvas.getContext('experimental-webgl', { alpha: true });
        } catch (e) { gl = null; }
      }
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
        open: gl.getUniformLocation(prog, 'uOpen'),
      };
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; this.fallback(); }, false);
      this._sync();
      this.draw(0);
      if (!this.static) this.start();
    }

    fallback() {
      if (this._fellBack) return;
      this._fellBack = true;
      this.gl = null;
      if (this.opts.svg !== false) {
        const holder = document.createElement('span');
        holder.innerHTML = SVG_FALLBACK;
        holder.style.cssText = 'display:block;width:100%;height:100%';
        if (this.canvas.replaceWith) this.canvas.replaceWith(holder.firstChild);
      }
    }

    _sync() {
      if (!this.canvas.getBoundingClientRect) return;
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
        if (!this.running || !this.gl) return;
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
      const noMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const blink = noMotion ? 1 : ((t % 4.6) > 4.44 ? 0.12 : 1);
      const open = Math.max(0.08, st.open * blink);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.prog);
      gl.uniform1f(u.time, t);
      gl.uniform3f(u.iris, iris[0], iris[1], iris[2]);
      gl.uniform1f(u.aperture, st.aperture);
      gl.uniform1f(u.spin, this.spin);
      gl.uniform1f(u.roll, st.roll);
      gl.uniform2f(u.look, st.look[0] + this.look.x * 0.55, st.look[1] + this.look.y * 0.45);
      gl.uniform1f(u.light, dark ? 0.85 : 1.0);
      gl.uniform1f(u.dark, dark ? 1.0 : 0.0);
      gl.uniform1f(u.open, open);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  window.LensGL = { Orb, STATE_LOOK, SVG_FALLBACK };
})();
