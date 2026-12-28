/* Tiny fullscreen fragment-shader runner used to draw the artboards (stills only). */
(function () {
  const VS = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';
  function sh(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('SHADER COMPILE', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }
  function render(canvas, frag, uniforms) {
    return new Promise((resolve) => {
      let gl = null;
      try {
        gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false }) || canvas.getContext('experimental-webgl');
      } catch (e) { gl = null; }
      if (!gl) { resolve(false); return; }
      const v = sh(gl, gl.VERTEX_SHADER, VS);
      const f = sh(gl, gl.FRAGMENT_SHADER, frag);
      if (!v || !f) { resolve(false); return; }
      const p = gl.createProgram();
      gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error('LINK', gl.getProgramInfoLog(p)); resolve(false); return; }
      gl.useProgram(p);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(p, 'a');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, canvas.width, canvas.height);
      Object.entries(uniforms || {}).forEach(([k, val]) => {
        const u = gl.getUniformLocation(p, k);
        if (u == null) return;
        if (Array.isArray(val)) {
          if (val.length === 2) gl.uniform2f(u, val[0], val[1]);
          else if (val.length === 3) gl.uniform3f(u, val[0], val[1], val[2]);
          else if (val.length === 4) gl.uniform4f(u, val[0], val[1], val[2], val[3]);
        } else if (typeof val === 'number') gl.uniform1f(u, val);
      });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();
      resolve(true);
    });
  }
  window.Studio = { render };
})();
