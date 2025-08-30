// Nanobot Fabric Background
// Subtle autonomous "nanobot" lattice linking + dissolving connections.
// Goals: low CPU/GPU, adaptive to refresh rate, theme-aware, respects prefers-reduced-motion.
// Architecture: particle pool + spatial hashing for neighbor lookup; dynamic connection mesh drawn each frame.
// Falls back silently if canvas/context creation fails.

(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return; // Respect user preference
  const canvas = document.getElementById('nanoFabric');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const DPR = Math.min(2, (globalThis.devicePixelRatio || 1));
  let w = 0, h = 0;
  const resize = () => {
    const pw = canvas.parentElement?.clientWidth || innerWidth;
    const ph = canvas.parentElement?.clientHeight || innerHeight;
    if (pw === w && ph === h) return;
    w = pw; h = ph;
    canvas.width = Math.round(w * DPR);
    canvas.height = Math.round(h * DPR);
    ctx.setTransform(1,0,0,1,0,0);
    ctx.scale(DPR, DPR);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  const getTheme = () => document.documentElement.getAttribute('data-theme') || 'dark';

  // Calmer config: more smaller nodes, slower drift
  const TARGET_PARTICLES = 220; // more nodes for intricacy
  const MAX_SPEED = 0.018; // px/ms baseline (slow)
  const LINK_RADIUS = 120; // tighter mesh
  const LINK_RADIUS_SQ = LINK_RADIUS * LINK_RADIUS;
  const MAX_LINKS_PER_PARTICLE = 4; // keep sparse to avoid noise
  const FADE_IN_MS = 1400;
  const CELL = 52; // finer hashing grid

  const normDt = (ms) => window.__hzInfo ? ms * (60 / window.__hzInfo.hz) : ms;
  const hash = (x, y) => ((x / CELL) | 0) + ':' + ((y / CELL) | 0);

  const particles = [];
  function seed() {
    particles.length = 0;
    for (let i = 0; i < TARGET_PARTICLES; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() * 2 - 1) * MAX_SPEED * 12,
        vy: (Math.random() * 2 - 1) * MAX_SPEED * 12,
        phase: Math.random() * Math.PI * 2,
        jx: Math.random() * 1000,
        jy: Math.random() * 1000,
      });
    }
  }
  seed();

  let lastTs = performance.now();
  let startTs = lastTs;
  let frame = 0;

  const step = (ts) => {
    const rawDt = ts - lastTs; lastTs = ts;
    const dt = normDt(rawDt);
    frame++;

    // Rebuild spatial hash
    const grid = new Map();
    for (const p of particles) {
      // Subtle perlin-like jitter via sin/cos of independent seeds
      p.jx += dt * 0.00025; p.jy += dt * 0.00022;
      const jdx = Math.sin(p.jx) * 0.006 * dt;
      const jdy = Math.cos(p.jy) * 0.006 * dt;
      p.x += (p.vx * dt) + jdx;
      p.y += (p.vy * dt) + jdy;
      if (p.x < -10) p.x += w + 20; else if (p.x > w + 10) p.x -= w + 20;
      if (p.y < -10) p.y += h + 20; else if (p.y > h + 10) p.y -= h + 20;
      p.phase += dt * 0.0004;
      // Very slow drift bias adjust
      p.vx += Math.sin(p.phase) * 0.000015 * dt;
      p.vy += Math.cos(p.phase * 0.85) * 0.000015 * dt;
      const sp = Math.hypot(p.vx, p.vy);
      const maxSp = MAX_SPEED * 60;
      if (sp > maxSp) { p.vx *= maxSp / sp; p.vy *= maxSp / sp; }
      const key = hash(p.x, p.y);
      (grid.get(key) || grid.set(key, []).get(key)).push(p);
    }

    const theme = getTheme();
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#7BC7FF';
    const accentRgb = accent.trim();

    // Background fade clear (gentle persistence for trailing) every few frames
    if (frame % 3 === 0) {
      ctx.clearRect(0, 0, w, h);
    } else {
      ctx.fillStyle = theme === 'light' ? 'rgba(250,250,252,0.015)' : 'rgba(8,10,14,0.03)';
      ctx.fillRect(0, 0, w, h);
    }

    const age = ts - startTs;
    const globalAlpha = Math.min(1, age / FADE_IN_MS);

    // Connections pass
    ctx.save();
    ctx.globalCompositeOperation = theme === 'light' ? 'multiply' : 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const p of particles) {
      const cx = (p.x / CELL) | 0; const cy = (p.y / CELL) | 0;
      let links = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const bucket = grid.get((cx + ox) + ':' + (cy + oy));
            if (!bucket) continue;
            for (const q of bucket) {
              if (q === p) continue;
              const dx = q.x - p.x; const dy = q.y - p.y; const d2 = dx*dx + dy*dy;
              if (d2 <= LINK_RADIUS_SQ) {
                const d = Math.sqrt(d2);
                const strength = (1 - d / LINK_RADIUS);
                const alpha = strength * 0.38 * globalAlpha;
                if (alpha <= 0.01) continue;
                ctx.strokeStyle = theme === 'light'
                  ? `rgba(40,58,74,${alpha.toFixed(3)})`
                  : `rgba(150,185,210,${alpha.toFixed(3)})`;
                ctx.lineWidth = 0.5 + strength * 0.6;
                ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
                links++; if (links >= MAX_LINKS_PER_PARTICLE) break;
              }
            }
            if (links >= MAX_LINKS_PER_PARTICLE) break;
        }
        if (links >= MAX_LINKS_PER_PARTICLE) break;
      }
    }
    ctx.restore();

    // Nodes pass
    ctx.save();
    ctx.globalCompositeOperation = theme === 'light' ? 'source-over' : 'lighter';
    for (const p of particles) {
      const pulse = (Math.sin(p.phase) * 0.5 + 0.5) * 0.4 + 0.6; // 0.6..1
      const r = 0.6 + pulse * 1.1; // smaller
      ctx.fillStyle = theme === 'light'
        ? `rgba(50,66,80,${(0.28 * globalAlpha).toFixed(3)})`
        : `rgba(160,200,235,${(0.18 * globalAlpha).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      // Rare accent sparkle (rarer for calm)
      if (pulse > 0.995 && Math.random() < 0.006) {
        ctx.fillStyle = accentRgb;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})();
