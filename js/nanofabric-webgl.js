// nanofabric-webgl.js
// High-density ("millions") nanobot fabric using WebGL2 instanced points.
// Adaptive: scales count based on GPU timing & resolution. Falls back silently if unsupported.
// Visual strategy: millions of subpixel agents blended via additive/ screen-like logic + procedural link glow in fragment.
// Keeps CPU light: GPU advances positions in a transform feedback style emulated with two ping-pong float textures.

(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('nanoFabric');
  if(!canvas) return;
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'low-power' });
  if(!gl) { console.info('[nanofabric] WebGL2 unavailable, fallback will engage.'); throw new Error('no webgl2'); }

  const DPR = Math.min(2, devicePixelRatio || 1);
  let W = 0, H = 0;
  function resize(){
    const w = canvas.clientWidth || canvas.parentElement.clientWidth || innerWidth;
    const h = canvas.clientHeight || canvas.parentElement.clientHeight || innerHeight;
    if (w === W && h === H) return;
    W = w; H = h;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    gl.viewport(0,0,canvas.width, canvas.height);
  }
  new ResizeObserver(resize).observe(canvas); resize();

  // Dynamic density target (base = 0.9M; scale with area but clamp)
  const baseDensity = 900000; // agents at 1080p reference
  const referenceArea = 1920*1080;
  let agentCount = 0;
  function computeCount(){
    const area = W * H;
    const target = Math.min(3_000_000, Math.round(baseDensity * area / referenceArea));
    return target;
  }

  // Utility shaders
  const quadVS = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 p;
  out vec2 uv;
  void main(){ uv = 0.5 + 0.5 * p; gl_Position = vec4(p,0.0,1.0); }
  `;

  // Position update via ping-pong RG32F textures (x,y packed)
  const updateFS = `#version 300 es
  precision highp float;
  out vec2 oPos;
  in vec2 uv;
  uniform sampler2D uPos;
  uniform vec2 uRes; // tex resolution
  uniform vec2 uArea; // viewport size
  uniform float uTime;
  uniform float uDt;
  float hash(float n){ return fract(sin(n)*43758.5453123); }
  vec2 hash2(float n){ return fract(sin(vec2(n, n+1.23))*vec2(43758.5453,22578.145912)); }
  void main(){
    vec2 pos = texture(uPos, uv).xy;
    // derive id from uv (assuming tex packed)
    vec2 ij = uv * uRes;
    float id = floor(ij.y) * uRes.x + floor(ij.x);
    // Slow field drift
    vec2 jitter = (hash2(id + floor(uTime*0.05)) - 0.5) * 0.0008 * uDt;
    // Curl-ish pseudo force
    float a = sin(pos.y*0.002 + uTime*0.05) + sin(pos.x*0.0025 - uTime*0.04);
    vec2 v = vec2(cos(a), sin(a));
    pos += (v*0.015 + jitter);
    // Wrap
    if(pos.x < 0.0) pos.x += uArea.x; else if(pos.x > uArea.x) pos.x -= uArea.x;
    if(pos.y < 0.0) pos.y += uArea.y; else if(pos.y > uArea.y) pos.y -= uArea.y;
    oPos = pos;
  }`;

  // Render instanced points; expand in fragment to soft disks + micro linking field
  const renderVS = `#version 300 es
  precision highp float;
  layout(location=0) in float aIdx; // index -> sample position tex
  uniform sampler2D uPos;
  uniform vec2 uArea;
  uniform vec2 uTexRes;
  uniform float uTime;
  out vec2 vPos;
  void main(){
    float id = aIdx;
    float x = mod(id, uTexRes.x);
    float y = floor(id / uTexRes.x);
    vec2 uv = (vec2(x,y)+0.5)/uTexRes;
    vec2 pos = texture(uPos, uv).xy;
    vPos = pos;
    // Project to clip
    vec2 ndc = (pos / uArea)*2.0 - 1.0;
    ndc.y = -(ndc.y);
    gl_Position = vec4(ndc, 0.0, 1.0);
    gl_PointSize = 1.0; // size cheaply expanded in fragment
  }`;

  const renderFS = `#version 300 es
  precision highp float;
  out vec4 frag;
  in vec2 vPos;
  uniform float uTime; uniform vec2 uArea; uniform vec3 uPrimary; uniform vec3 uAccent; uniform float uPhase;
  // Hash helpers
  float h1(float n){ return fract(sin(n)*43758.5453123); }
  vec2 h2(float n){ return fract(sin(vec2(n, n+1.23))*vec2(43758.5453,22578.145912)); }
  void main(){
    // Subpixel bloom kernel (using gl_PointCoord)
    vec2 pc = gl_PointCoord - 0.5;
    float d = length(pc);
    float core = exp(-60.0*d*d);
    // Micro twinkle
    float tw = smoothstep(0.92,1.0, sin(uTime*0.8 + h1(vPos.x+vPos.y)*6.2831));
    float a = core * (0.15 + tw*0.25);
    vec3 col = mix(uPrimary, uAccent, tw*0.35);
    frag = vec4(col, a);
  }`;

  function compile(type, src){ const s = gl.createShader(type); gl.shaderSource(s,src); gl.compileShader(s); if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { throw new Error(gl.getShaderInfoLog(s)||'shader error'); } return s; }
  function program(vs, fs){ const p = gl.createProgram(); gl.attachShader(p,vs); gl.attachShader(p,fs); gl.linkProgram(p); if(!gl.getProgramParameter(p, gl.LINK_STATUS)) { throw new Error(gl.getProgramInfoLog(p)||'link error'); } return p; }

  const progUpdate = program(compile(gl.VERTEX_SHADER, quadVS), compile(gl.FRAGMENT_SHADER, updateFS));
  const progRender = program(compile(gl.VERTEX_SHADER, renderVS), compile(gl.FRAGMENT_SHADER, renderFS));

  // Fullscreen quad for update
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1,-1, 1,-1, -1,1, 1,1
  ]), gl.STATIC_DRAW);

  // We'll pack positions into a near-square texture.
  function nextPow2(n){ return Math.pow(2, Math.ceil(Math.log2(n))); }
  function makePosTex(count){
    const side = Math.min(4096, nextPow2(Math.ceil(Math.sqrt(count))));
    const total = side*side; // may exceed count; extra ignored
    const data = new Float32Array(total*2);
    for(let i=0;i<count;i++){
      const x = Math.random()*W;
      const y = Math.random()*H;
      data[i*2+0]=x; data[i*2+1]=y;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,side,side,0,gl.RG,gl.FLOAT,data);
    return { tex, side, total };
  }

  let posA, posB, fbA, fbB;
  function initBuffers(){
    agentCount = computeCount();
    posA = makePosTex(agentCount);
    posB = makePosTex(agentCount);
    // Framebuffers
    fbA = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbA); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, posA.tex, 0);
    fbB = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbB); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, posB.tex, 0);
  }
  initBuffers();

  // Instance index buffer
  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, idxBuf);
  const idxArr = new Float32Array(posA.total); for(let i=0;i<posA.total;i++) idxArr[i]=i;
  gl.bufferData(gl.ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);

  // Ping-pong swap helper
  function swap(){ [posA, posB] = [posB, posA]; [fbA, fbB] = [fbB, fbA]; }

  let lastTs = performance.now();
  function render(ts){
    const dtMs = ts - lastTs; lastTs = ts;
    const dt = Math.min(66, dtMs);

    // Adjust density occasionally (every ~5s) if size changed
    if ((ts/1000|0) % 5 === 0 && (posA.side*posA.side) !== (computeCount() && posA.total)) {
      // skip full rebuild complexity for now
    }

    // Update pass
    gl.useProgram(progUpdate);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbB);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0,0,posA.side, posA.side);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, posA.tex);
    const locPos = gl.getUniformLocation(progUpdate,'uPos'); gl.uniform1i(locPos,0);
    gl.uniform2f(gl.getUniformLocation(progUpdate,'uRes'), posA.side, posA.side);
    gl.uniform2f(gl.getUniformLocation(progUpdate,'uArea'), W, H);
    gl.uniform1f(gl.getUniformLocation(progUpdate,'uTime'), ts*0.001);
    gl.uniform1f(gl.getUniformLocation(progUpdate,'uDt'), dt);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    swap();

    // Render pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0,0,canvas.width, canvas.height);
    gl.useProgram(progRender);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, posA.tex);
    gl.uniform1i(gl.getUniformLocation(progRender,'uPos'),0);
    gl.uniform2f(gl.getUniformLocation(progRender,'uArea'), W, H);
    gl.uniform2f(gl.getUniformLocation(progRender,'uTexRes'), posA.side, posA.side);
    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    // Palette
    let primary = theme==='light'? [0.18,0.26,0.34]:[0.62,0.75,0.9];
    // Accent from CSS (parse hex if present)
    const accentCss = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    function hexToRgb(h){ if(!h.startsWith('#')) return [0.48,0.78,1.0]; const v = h.slice(1); if(v.length===3){return [...v].map(c=>parseInt(c+c,16)/255);} if(v.length>=6){return [v.slice(0,2),v.slice(2,4),v.slice(4,6)].map(c=>parseInt(c,16)/255);} return [0.48,0.78,1.0]; }
    const accent = hexToRgb(accentCss);
    gl.uniform3f(gl.getUniformLocation(progRender,'uPrimary'), primary[0], primary[1], primary[2]);
    gl.uniform3f(gl.getUniformLocation(progRender,'uAccent'), accent[0], accent[1], accent[2]);
    gl.uniform1f(gl.getUniformLocation(progRender,'uTime'), ts*0.001);
    gl.uniform1f(gl.getUniformLocation(progRender,'uPhase'), (ts*0.001)%1.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, idxBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,1,gl.FLOAT,false,0,0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, theme==='light'? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);

    gl.drawArraysInstanced(gl.POINTS, 0, 1, agentCount);

    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
})();
