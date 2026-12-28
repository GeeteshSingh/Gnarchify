/* Minimal hand-written WebGL companion — one shader, no framework, lazy-loaded by the spike page only. */
(function () {
  const canvas = document.getElementById('gl');
  if (!canvas) return;
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
  if (!gl) {
    document.documentElement.dataset.fallback = 'svg';
    const svg = document.getElementById('fallback');
    if (svg) svg.hidden = false;
    window.__spike = { mode: 'fallback', ms: performance.now() };
    return;
  }
  const vs = 'attribute vec2 p; varying vec2 uv; void main(){ uv=p; gl_Position=vec4(p,0.,1.); }';
  const fs = 'precision mediump float; varying vec2 uv; uniform float t; void main(){ vec2 q=uv; float r=length(q); vec3 base=vec3(0.82,0.91,0.90); vec3 ink=vec3(0.05,0.12,0.12); vec3 teal=vec3(0.04,0.40,0.44); vec3 c=base; float ring=smoothstep(0.52,0.50,r)-smoothstep(0.44,0.42,r); c=mix(c,ink,ring); float iris=1.-smoothstep(0.28,0.26,r); float blink=0.75+0.25*sin(t*0.002); iris=1.-smoothstep(0.28,0.26,r*blink); c=mix(c,teal,iris); float dot=1.-smoothstep(0.07,0.05,length(q-vec2(-0.10,0.10))); c=mix(c,vec3(1.),dot); float body=1.-smoothstep(0.78,0.80,r); c=mix(vec3(0.),c,body); gl_FragColor=vec4(c,body); }';
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uT = gl.getUniformLocation(prog, 't');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const started = performance.now();
  function frame(now) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uT, now || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!window.__spike) window.__spike = { mode: 'webgl', ms: performance.now() - started };
    if (!reduce) requestAnimationFrame(frame);
  }
  frame(0);
})();
