// Core lightweight interactions & theme / accent persistence
// (Full feature set loads later via dynamic import of main.js)
(() => {
  const $html = document.documentElement;
  const toggle = document.getElementById('themeToggle');
  const label = toggle?.querySelector('.tt-label');
  const stored = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
  const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  let theme = $html.getAttribute('data-theme') || (stored || (prefersLight ? 'light' : 'dark'));
  const order = ['dark','dim','light'];
  const cycle = cur => order[(order.indexOf(cur) + 1) % order.length];
  function apply(t){ theme = t; $html.setAttribute('data-theme', t); try { localStorage.setItem('theme', t); } catch {}
    if(toggle){ toggle.dataset.state = t; if(label) label.textContent = cycle(t).replace(/^[a-z]/, m=>m.toUpperCase()); }
  }
  apply(theme);
  toggle?.addEventListener('click', () => { const next = cycle(theme); apply(next); });

  // Accent picker removed; static accent token retained.

  // Progressive enhancement helpers
  try {
    // Flag if container queries unsupported (very old browsers)
    if (!CSS.supports('container-type: inline-size')) {
      $html.classList.add('no-cq');
    }
    // Approximate high zoom (text inflation) detection: compare 1rem to expected base size
    const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (remPx > 20) { // user likely zoomed significantly
      $html.dataset.zoom = 'high';
    }
    window.matchMedia('(resolution: 2dppx)').addEventListener?.('change', () => {
      // Re-evaluate on density change (e.g., moving window between screens)
      const r = parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (r > 20) $html.dataset.zoom = 'high'; else delete $html.dataset.zoom;
    });

    // Mobile nav select handler (works even before full main.js load)
    document.addEventListener('DOMContentLoaded', () => {
      const sel = document.getElementById('mobileNav');
      if (sel) {
        sel.addEventListener('change', (e) => {
          const v = sel.value;
          if (v && v.startsWith('#')) {
            const target = document.querySelector(v);
            if (target) {
              target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          }
        });
      }
    });
  } catch {/* ignore */}
})();
