// Clean gradient WebGL2 background shader (light/dark) with subtle parallax & pulse
(() => {
  let host = document.getElementById("bgShaderLayer");
  if (!host) {
    try {
      let layers = document.querySelector(".parallax-layers");
      if (!layers) {
        layers = document.createElement("div");
        layers.className = "parallax-layers";
        Object.assign(layers.style, {
          position: "fixed",
          inset: "0",
          overflow: "hidden",
          zIndex: "0",
          pointerEvents: "none",
        });
        document.body.prepend(layers);
      }
      host = document.createElement("div");
      host.id = "bgShaderLayer";
      host.className = "pl layer-shader";
      Object.assign(host.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
      });
      layers.appendChild(host);
    } catch (e) {
      return;
    }
  }
  try {
    window.__bgShaderStatus = "init-host";
  } catch (_) {}
  try {
    window.__bgShaderDebug = {
      status: "init-host",
      shaders: [],
      link: null,
      frames: 0,
      pixels: [],
      errors: [],
    };
  } catch (_) {}
  if (!("WebGL2RenderingContext" in window)) return;
  const canvas = document.createElement("canvas");
  host.appendChild(canvas);
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
  });
  if (!gl) {
    try {
      window.__bgShaderStatus = "no-webgl";
      window.__bgShaderDebug.status = "no-webgl";
    } catch (_) {}
    return;
  }
  try {
    window.__bgShaderStatus = "gl-ready";
    if (!window.__bgShaderDebug)
      window.__bgShaderDebug = {
        shaders: [],
        link: null,
        frames: 0,
        pixels: [],
        errors: [],
        status: "gl-ready",
      };
    else window.__bgShaderDebug.status = "gl-ready";
  } catch (_) {}
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  function resize() {
    const w = innerWidth,
      h = innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.cssText =
      "position:absolute;inset:0;width:" +
      w +
      "px;height:" +
      h +
      "px;pointer-events:none;";
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  addEventListener("resize", resize, { passive: true });
  resize();
  const vert = `#version 300 es\nlayout(location=0) in vec2 p;out vec2 vUv;void main(){vUv=p*0.5+0.5;gl_Position=vec4(p,0.,1.);} `;
  const frag = `#version 300 es\nprecision highp float;out vec4 o;in vec2 vUv;\nuniform float uTime;uniform vec2 uRes;uniform vec2 uParallax;uniform float uScroll;uniform float uTheme;\nuniform vec2 uCursor;uniform vec2 uCursor2;uniform float uCursorSpeed;\n// ---- Helpers ----\nfloat ease(float x){return x*x*(3.0-2.0*x);}float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float n2(vec2 p){vec2 i=floor(p), f=fract(p);\n  f=f*f*(3.-2.*f);\n  return mix(mix(hash21(i+vec2(0,0)),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}\nvoid main(){\n  // base uv & subtle parallax warp (reduced vs previous)\n  vec2 uv = vUv;\n  uv += uParallax * 0.008;\n  float aspect = uRes.x / uRes.y;\n  float g = ease(uv.y);\n  // ---- Theme palettes (reduced contrast) ----\n  vec3 darkTop = vec3(0.11,0.14,0.18);\n  vec3 darkBot = vec3(0.06,0.08,0.11);\n  vec3 lightTop = vec3(0.985,0.99,1.0);\n  vec3 lightBot = vec3(0.955,0.965,0.975);\n  vec3 topCol = mix(darkTop, lightTop, uTheme);\n  vec3 botCol = mix(darkBot, lightBot, uTheme);\n  vec3 col = mix(topCol, botCol, g);\n  // ---- Micro texture (very subtle, blends to 1 in light) ----\n  float tex = n2(uv*vec2(3.5,5.0) + uTime*0.03);\n  col += (tex-0.5) * mix(0.035, 0.012, uTheme);\n  // ---- Global vignette (softer) ----\n  vec2 cc = vUv - 0.5; cc.x *= aspect; float rV = dot(cc,cc); float vig = smoothstep(0.92,0.08,rV);\n  col *= mix(0.72,1.0,vig);\n  // ---- Cursor interaction ----\n  vec2 d1 = vUv - uCursor; float r1 = length(d1);\n  vec2 d2 = vUv - uCursor2; float r2 = length(d2);\n  // Core halo and trailing ambient field\n  float halo = smoothstep(0.28,0.0,r1);\n  float field = smoothstep(0.65,0.0,r2)*0.5;\n  // Motion energy (normalized, with gentle exponential feel)\n  float speed = uCursorSpeed;\n  float speedE = 1.0 - exp(-speed*0.9);\n  // Ripple ring triggered by speed (fades when idle)\n  float ringBase = abs(r1 - (0.18 + 0.07*sin(uTime*2.0 + speed*0.8)));\n  float ripple = smoothstep(0.16,0.0, ringBase) * speedE;\n  // Angular sheen (directional spectral hint)\n  float ang = atan(d1.y,d1.x);\n  vec3 sheen = vec3(0.55+0.45*sin(ang*3.0+0.0), 0.55+0.45*sin(ang*3.0+2.094), 0.55+0.45*sin(ang*3.0+4.188));\n  // Base accent colors (muted)\n  vec3 accentDark = vec3(0.18,0.27,0.40);\n  vec3 accentLight = vec3(0.78,0.86,0.97);\n  vec3 accent = mix(accentDark, accentLight, uTheme);\n  vec3 haloCol = mix(accent*0.55, accent, 0.55 + 0.45*speedE);\n  haloCol *= mix(vec3(1.0), sheen, 0.25*speedE);\n  // Apply cursor contributions with soft scaling\n  col += haloCol * (halo*0.9 + field*0.4) * (0.35 + 0.65*speedE);\n  col += haloCol * ripple * 0.5;\n  // Subtle parallax sheen shift (depending on parallax direction)\n  float dirSheen = dot(normalize(vec2(0.0001)+uParallax), normalize(d1+0.0001));\n  col += haloCol * dirSheen * 0.08 * halo * speedE;\n  // Time drift overlay (low amplitude) for animation guarantee\n  col += (sin((uv.y + uTime*0.04)*6.28318*0.35))*0.004;\n  // Gentle luminosity compression (soft gamma)\n  col = pow(max(col,0.0), vec3(0.92));\n  // Final subtle lift in light mode to keep it airy\n  col = mix(col, mix(vec3(0.0), vec3(1.0), uTheme), 0.04*uTheme);\n  o = vec4(clamp(col,0.0,1.0), 1.0);}`;
  function compile(t, src, label) {
    const s = gl.createShader(t);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      try {
        window.__bgShaderDebug.shaders.push({
          label,
          ok: false,
          log: gl.getShaderInfoLog(s),
        });
      } catch (_) {}
      return null;
    }
    try {
      window.__bgShaderDebug.shaders.push({ label, ok: true, log: "" });
    } catch (_) {}
    return s;
  }
  const vs = compile(gl.VERTEX_SHADER, vert, "vertex");
  const fs = compile(gl.FRAGMENT_SHADER, frag, "fragment");
  if (!vs || !fs) {
    try {
      window.__bgShaderStatus = "compile-failed";
      window.__bgShaderDebug.status = "compile-failed";
    } catch (_) {}
    return;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    try {
      window.__bgShaderStatus = "link-failed";
      window.__bgShaderDebug.link = {
        ok: false,
        log: gl.getProgramInfoLog(prog),
      };
      window.__bgShaderDebug.status = "link-failed";
    } catch (_) {}
    return;
  }
  try {
    window.__bgShaderDebug.link = { ok: true, log: "" };
  } catch (_) {}
  gl.useProgram(prog);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const uTime = gl.getUniformLocation(prog, "uTime"),
    uRes = gl.getUniformLocation(prog, "uRes"),
    uParallax = gl.getUniformLocation(prog, "uParallax"),
    uScroll = gl.getUniformLocation(prog, "uScroll"),
    uTheme = gl.getUniformLocation(prog, "uTheme"),
    uCursor = gl.getUniformLocation(prog, "uCursor"),
    uCursor2 = gl.getUniformLocation(prog, "uCursor2"),
    uCursorSpeed = gl.getUniformLocation(prog, "uCursorSpeed");
  let start = performance.now(),
    px = 0, // parallax smoothed
    py = 0,
    tx = 0, // parallax target
    ty = 0,
    cx = 0.5, // cursor primary smoothed
    cy = 0.5,
    ctX = 0.5, // cursor target
    ctY = 0.5,
    cx2 = 0.5, // trailing cursor (longer persistence)
    cy2 = 0.5,
    prevCX = 0.5,
    prevCY = 0.5,
    cursorSpeed = 0.0;
  addEventListener(
    "pointermove",
    (e) => {
      const midX = innerWidth / 2,
        midY = innerHeight / 2;
      tx = (e.clientX - midX) / midX; // parallax normalized [-1,1]
      ty = (e.clientY - midY) / midY;
      ctX = e.clientX / innerWidth; // raw normalized [0,1]
      ctY = e.clientY / innerHeight;
    },
    { passive: true }
  );
  function frame(now) {
    const t = (now - start) / 1000;
    px += (tx - px) * 0.045; // slightly slower & subtler
    py += (ty - py) * 0.045;
    // cursor smoothing (primary + trailing)
    cx += (ctX - cx) * 0.15;
    cy += (ctY - cy) * 0.15;
    cx2 += (ctX - cx2) * 0.04; // slower trail
    // instantaneous speed (smoothed difference)
    const dx = cx - prevCX,
      dy = cy - prevCY;
    const inst = Math.sqrt(dx * dx + dy * dy);
    cursorSpeed += (inst - cursorSpeed) * 0.25;
    prevCX = cx;
    prevCY = cy;
    gl.uniform1f(uTime, t);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform2f(uParallax, px, py);
    gl.uniform1f(uScroll, scrollY);
    gl.uniform2f(uCursor, cx, cy);
    gl.uniform2f(uCursor2, cx2, cy2);
    gl.uniform1f(uCursorSpeed, cursorSpeed * 14.0); // slightly reduced scaling for softer effects
    const theme =
      document.documentElement.getAttribute("data-theme") === "light"
        ? 1.0
        : 0.0;
    gl.uniform1f(uTheme, theme);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (window.__bgShaderStatus === "gl-ready") {
      try {
        window.__bgShaderStatus = "running";
        window.__bgShaderDebug.status = "running";
      } catch (_) {}
    }
    if (window.__bgShaderDebug && window.__bgShaderDebug.frames < 6) {
      try {
        const fb = new Uint8Array(4);
        gl.readPixels(
          (canvas.width / 2) | 0,
          (canvas.height / 2) | 0,
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          fb
        );
        window.__bgShaderDebug.pixels.push(Array.from(fb));
        window.__bgShaderDebug.frames++;
      } catch (e) {
        try {
          window.__bgShaderDebug.errors.push(String(e));
        } catch (_) {}
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
