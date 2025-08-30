// theme toggle with animated icon
const $html = document.documentElement;
const $toggle = document.getElementById('themeToggle');

// Enable global robotic motion mode (used for quantized transforms)
$html.classList.add('motion-robotic');
$html.classList.add('svg-connectors');

const $label = $toggle?.querySelector('.tt-label');

// Fixed masthead dynamic height offset
(() => {
	const mh = document.querySelector('.masthead');
	if (!mh) return;
	const set = () => {
		const h = mh.getBoundingClientRect().height;
		document.documentElement.style.setProperty('--masthead-h', h + 'px');
	};
	new ResizeObserver(set).observe(mh);
	addEventListener('resize', set, { passive: true });
	requestAnimationFrame(set);
})();

// === High Refresh Adaptation (240Hz ready) ===
// Detect approximate display refresh rate and expose as CSS variable --hz-current.
// We sample a handful of rAF deltas; fallback to 60.
(() => {
	let frames = 0; let last = performance.now(); const samples = [];
	const probe = (ts) => {
		if (frames>0) samples.push(ts - last);
		last = ts; frames++;
		if (frames < 12) requestAnimationFrame(probe); else finish();
	};
	const finish = () => {
		if (!samples.length) return;
		// Remove first outlier & compute median
		const sorted = samples.slice(1).sort((a,b)=>a-b);
		const med = sorted[Math.floor(sorted.length/2)] || 16.6667;
		const hz = Math.min(480, Math.max(30, Math.round(1000/med)));
		document.documentElement.style.setProperty('--hz-current', hz);
		// Provide a JS helper for normalized delta (scaled to 60Hz baseline)
		window.__hzInfo = { hz, frameMs: 1000/hz, normFactor: 60/ hz };
	};
	requestAnimationFrame(probe);
})();

// Utility: normalize a dt (ms) to a 60Hz baseline so motion speed constant across 60-240Hz.
function normDt(ms){
	if (window.__hzInfo) return ms * (60 / window.__hzInfo.hz);
	return ms;
}

// Initial theme (early script may have set attribute already)
const storedTheme = (() => {
	try {
		return localStorage.getItem('theme');
	} catch {
		return null;
	}
})();
const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
let initialTheme =
	$html.getAttribute('data-theme') || (storedTheme ? storedTheme : prefersLight ? 'light' : 'dark');
$html.setAttribute('data-theme', initialTheme);

const syncToggle = () => {
	if (!$toggle) return;
	$toggle.dataset.state = initialTheme;
	if ($label) $label.textContent = initialTheme === 'dark' ? 'Light' : 'Dark';
};
syncToggle();

const themeOrder = ['dark', 'dim', 'light'];
const cycleTheme = (curr) => {
	const idx = themeOrder.indexOf(curr);
	return themeOrder[(idx + 1) % themeOrder.length];
};
const setTheme = (next) => {
	initialTheme = next;
	$html.setAttribute('data-theme', next);
	try {
		localStorage.setItem('theme', next);
	} catch {}
	if ($toggle) {
		$toggle.dataset.state = next;
		if ($label) $label.textContent = cycleTheme(next).replace(/^[a-z]/, (m) => m.toUpperCase());
	}
};
$toggle?.addEventListener('click', (ev) => {
	const cur = $html.getAttribute('data-theme') || initialTheme;
	const next = cycleTheme(cur);
	// Ripple: capture pointer (fallback center)
	const x = (ev.clientX || innerWidth/2) / innerWidth * 100;
	const y = (ev.clientY || innerHeight/2) / innerHeight * 100;
	// Create overlay
	const ov = document.createElement('div');
	ov.className = 'theme-ripple-overlay';
	ov.style.setProperty('--rx', x + '%');
	ov.style.setProperty('--ry', y + '%');
	document.body.appendChild(ov);
	ov.addEventListener('animationend', () => ov.remove(), { once: true });
	// Defer theme set 1 frame so old palette shows at origin, ripple reveals new
	requestAnimationFrame(()=> setTheme(next));
});

// video handling
const videos = [...document.querySelectorAll('.media-shell video')];
const sk = (v) => v.closest('.media-shell')?.querySelector('.skeleton');
const play = (v) => v.play().catch(() => {});
const inject = (v) => {
	if (v.dataset.injected === '1') return;
	const json = v.getAttribute('data-sources');
	if (!json) return;
	let list = [];
	try {
		list = JSON.parse(json);
	} catch {
		try {
			list = eval(json); // eslint-disable-line no-eval (controlled inline JSON-ish)
		} catch {}
	}
	list.forEach(({ type, src }) => {
		const s = document.createElement('source');
		s.type = type;
		s.src = src;
		v.appendChild(s);
	});
	v.addEventListener(
		'canplay',
		() => {
			const s = sk(v);
			if (s) s.style.display = 'none';
			play(v);
		},
		{ once: true }
	);
	if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
		v.loop = false;
		v.addEventListener(
			'canplay',
			() => v.pause(),
			{ once: true }
		);
	}
	v.load();
	v.dataset.injected = '1';
};

const adaptSources = (v) => {
	if (!v) return;
	const w = innerWidth;
	const limit = w < 900 ? 720 : 1080;
	[...v.querySelectorAll('source')].forEach((s) => {
		const m = s.src.match(/(\d{3,4})\.(webm|mp4)$/);
		if (m) {
			const sw = parseInt(m[1]);
			if (sw > limit) s.remove();
		}
	});
};

const io = new IntersectionObserver(
	(es) => {
		es.forEach((e) => {
			if (e.isIntersecting) {
				inject(e.target);
				adaptSources(e.target);
			}
		});
	},
	{ rootMargin: '200px 0px', threshold: 0.1 }
);
videos.forEach((v) => io.observe(v));

const active = () => {
	const cy = scrollY + innerHeight / 2;
	let best = null,
		bd = 1e9;
	videos.forEach((v) => {
		const r = v.getBoundingClientRect();
		const y = scrollY + r.top + r.height / 2;
		const d = Math.abs(y - cy);
		if (d < bd) {
			bd = d;
			best = v;
		}
	});
	return best;
};

document.getElementById('unmute').addEventListener('click', (e) => {
	e.preventDefault();
	const v = active();
	if (!v) return;
	v.muted = false;
	play(v);
});

document.getElementById('reload').addEventListener('click', (e) => {
	e.preventDefault();
	const v = active();
	if (!v) return;
	v.pause();
	while (v.firstChild) v.removeChild(v.firstChild);
	const s = sk(v);
	if (s) s.style.display = '';
	v.dataset.injected = '0';
	inject(v);
	adaptSources(v);
});

document.addEventListener('keydown', (ev) => {
	if (ev.code === 'Space') {
		const v = active();
		if (!v) return;
		ev.preventDefault();
		if (!v.paused) v.pause();
		else play(v);
	}
});

// blueprint + flyouts
const sections = [...document.querySelectorAll('.section')];
let lastActiveSection = null;
const tags = [...document.querySelectorAll('.bp-tag')];

const hideAllFlyouts = (root) =>
	(root ? [...root.querySelectorAll('.bp-tag.show')] : [...document.querySelectorAll('.bp-tag.show')])
		.forEach((t) => {
			t.classList.remove('show');
			t.setAttribute('aria-expanded', 'false');
		});

const positionLine = (tag) => {
	const section = tag.closest('.section');
	if (!section) return;

	// Only draw / update connectors for the active project section
	if (!section.classList.contains('active-project') && !location.search.includes('debug=bp')) return;

	const split = section.querySelector('.split');
	if (!split) return;
	const mediaCol = split.firstElementChild;
	if (!mediaCol) return;

	if (document.documentElement.classList.contains('svg-connectors')) {
		const svg = split.querySelector('.bp-lines');
		if (!svg) return;

		// One-time SVG defs (gradient + glow filter)
		if (!svg._bpInit) {
			const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
			// gradient
			const grad = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
			grad.id = 'bp-grad';
			grad.setAttribute('x1', '0%');
			grad.setAttribute('y1', '0%');
			grad.setAttribute('x2', '100%');
			grad.setAttribute('y2', '0%');
			const s1 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
			s1.setAttribute('offset', '0%');
			s1.setAttribute('stop-color', 'var(--accent)');
			s1.setAttribute('stop-opacity', '.15');
			const s2 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
			s2.setAttribute('offset', '55%');
			s2.setAttribute('stop-color', 'var(--accent)');
			s2.setAttribute('stop-opacity', '.9');
			const s3 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
			s3.setAttribute('offset', '100%');
			s3.setAttribute('stop-color', 'var(--accent)');
			s3.setAttribute('stop-opacity', '.25');
			grad.appendChild(s1);
			grad.appendChild(s2);
			grad.appendChild(s3);
			// glow filter
			const filter = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
			filter.id = 'bp-glow-filter';
			filter.setAttribute('color-interpolation-filters', 'sRGB');
			const feGaussian = document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur');
			feGaussian.setAttribute('stdDeviation', '3');
			feGaussian.setAttribute('result', 'blur');
			const feColor = document.createElementNS('http://www.w3.org/2000/svg', 'feColorMatrix');
			feColor.setAttribute('in', 'blur');
			feColor.setAttribute('type', 'matrix');
			feColor.setAttribute(
				'values',
				'0 0 0 0 0  0 0 0 0 0.55  0 0 0 0 0.85  0 0 0 0.9 0'
			);
			const feMerge = document.createElementNS('http://www.w3.org/2000/svg', 'feMerge');
			const feMergeNode1 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode');
			feMergeNode1.setAttribute('in', 'blur');
			const feMergeNode2 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode');
			feMergeNode2.setAttribute('in', 'SourceGraphic');
			feMerge.appendChild(feMergeNode1);
			feMerge.appendChild(feMergeNode2);
			filter.appendChild(feGaussian);
			filter.appendChild(feColor);
			filter.appendChild(feMerge);
			defs.appendChild(grad);
			defs.appendChild(filter);
			svg.appendChild(defs);
			svg._bpInit = true;
		}

		const tagRect = tag.getBoundingClientRect();
		const mediaRect = mediaCol.getBoundingClientRect();
		const hostRect = split.getBoundingClientRect();
		const w = Math.max(1, hostRect.width),
			h = Math.max(1, hostRect.height);
		if (svg._w !== w || svg._h !== h) {
			svg.setAttribute('width', w);
			svg.setAttribute('height', h);
			svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
			svg._w = w;
			svg._h = h;
		}
		const fromLeft = tag.classList.contains('left');
		const start = {
			x: (fromLeft ? tagRect.right : tagRect.left) - hostRect.left,
			y: tagRect.top + tagRect.height / 2 - hostRect.top,
		};
		const mediaSideYCenter = mediaRect.top + mediaRect.height / 2 - hostRect.top;
		const yDelta = mediaSideYCenter - start.y;
		const endY = start.y + yDelta * 0.35;
		const end = {
			x: (fromLeft ? mediaRect.left : mediaRect.right) - hostRect.left,
			y: endY,
		};
		let dx = end.x - start.x;
		if ((fromLeft && dx < 0) || (!fromLeft && dx > 0)) {
			dx = (fromLeft ? 1 : -1) * Math.abs(dx);
		}
		const tension = Math.min(280, Math.abs(dx) * 0.6);
		const c1 = {
			x: start.x + (fromLeft ? 1 : -1) * Math.min(Math.abs(dx) * 0.28, tension * 0.4),
			y: start.y,
		};
		const c2 = {
			x: end.x - (fromLeft ? 1 : -1) * Math.min(Math.abs(dx) * 0.32, tension * 0.45),
			y: end.y,
		};
		// Use per-tag unique key (stable even if multiple tags share same target)
		if (!tag._bpUid) {
			tag._bpUid = 'bpuid-' + Math.random().toString(36).slice(2, 9);
		}
		let path = svg.querySelector(`path[data-uid='${tag._bpUid}']`);
		if (!path) {
			path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
			path.dataset.tag = tag.dataset.target;
			path.dataset.uid = tag._bpUid;
			path.classList.add('bp-connector');
			path.setAttribute('stroke', 'url(#bp-grad)');
			path.setAttribute('aria-hidden', 'true');
			path.setAttribute('focusable', 'false');
			// glow duplicate underneath
			const glow = path.cloneNode();
			glow.removeAttribute('id');
			glow.classList.add('bp-connector-glow');
			glow.setAttribute('filter', 'url(#bp-glow-filter)');
			glow.setAttribute('aria-hidden', 'true');
			glow.setAttribute('focusable', 'false');
			svg.appendChild(glow);
			svg.appendChild(path);
			path._glow = glow;
		}
		const d = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
		if (path._d !== d) {
			path.setAttribute('d', d);
			if (path._glow) path._glow.setAttribute('d', d);
			path._d = d;
			try {
				const totalLen = path.getTotalLength();
				const dash = Math.max(40, Math.min(260, totalLen * 0.65));
				path.style.strokeDasharray = dash + ' ' + dash * 1.2;
				path.style.strokeDashoffset = tag.classList.contains('show') ? 0 : dash * 1.6;
				path.style.setProperty('--path-len', totalLen);
				if (path._glow) {
					path._glow.style.strokeDasharray = path.style.strokeDasharray;
					path._glow.style.strokeDashoffset = path.style.strokeDashoffset;
				}
			} catch {}
		}
		// Sync visual state every call (ensures hide always applies)
		const totalLen =
			parseFloat(path.style.getPropertyValue('--path-len') || '0') ||
			(() => {
				try {
					return path.getTotalLength();
				} catch {
					return 120;
				}
			})();
		const dash = Math.max(40, Math.min(260, totalLen * 0.65));
		if (tag.classList.contains('show')) {
			path.classList.add('active', 'flow');
			if (path._glow) path._glow.classList.add('active');
			path.style.strokeDashoffset = '0';
			if (path._glow) path._glow.style.strokeDashoffset = '0';
		} else {
			path.classList.remove('active', 'flow');
			if (path._glow) path._glow.classList.remove('active');
			const hiddenOffset = dash * 1.6;
			path.style.strokeDashoffset = hiddenOffset;
			if (path._glow) path._glow.style.strokeDashoffset = hiddenOffset;
		}
	} else {
		// Non-SVG fallback
		const tagRect = tag.getBoundingClientRect();
		const mediaRect = mediaCol.getBoundingClientRect();
		const underlineY = tagRect.bottom - 2;
		const fromLeft = tag.classList.contains('left');
		const startX = fromLeft ? tagRect.right : tagRect.left;
		const targetX = fromLeft ? mediaRect.left : mediaRect.right;
		let dx = targetX - startX;
		if (fromLeft && dx < 0) dx = 0;
		if (!fromLeft && dx > 0) dx = 0;
		let len = Math.abs(dx);
		const centerY = mediaRect.top + mediaRect.height / 2;
		let dy = centerY - underlineY;
		const maxTilt = Math.min(120, len * 0.35);
		dy = Math.max(-maxTilt, Math.min(maxTilt, dy));
		len = Math.hypot(len, dy);
		const angle = (Math.atan2(dy, targetX - startX) * 180) / Math.PI;
		tag.style.setProperty('--rot', angle + 'deg');
		tag.style.setProperty('--len', Math.round(len) + 'px');
	}
};

const showTagContent = (tag) => {
	const id = tag.dataset.target;
	if (!id) return;
	const src = document.getElementById(id);
	if (!src) return;
	let fly = tag.querySelector('.fly');
	if (!fly) {
		fly = document.createElement('div');
		fly.className = 'fly';
		tag.appendChild(fly);
	}
	// Accessibility linking
	if (!fly.id) {
		fly.id = 'fly-' + (tag._bpUid || Math.random().toString(36).slice(2, 8));
	}
	tag.setAttribute('aria-controls', fly.id);
	const labelSpan = tag.querySelector('span');
	if (labelSpan) {
		const base = Math.ceil(labelSpan.offsetWidth);
		const w = Math.min(Math.max(220, base * 1.5), 300);
		fly.style.width = w + 'px';
		fly.style.maxWidth = w + 'px';
	}
	// Wrap content in inner typography shell for micro layout if not already
	if (!fly.firstElementChild || !fly.firstElementChild.classList.contains('bp-fly-inner')) {
		const inner = document.createElement('div');
		inner.className = 'bp-fly-inner';
		inner.innerHTML = src.innerHTML;
		fly.replaceChildren(inner);
	} else {
		fly.firstElementChild.innerHTML = src.innerHTML;
	}
	fly.dataset.current = id;
	tag.classList.add('show');
	tag.setAttribute('aria-expanded', 'true');
};

let hideTimer = null;
const scheduleHide = (tag) => {
	clearTimeout(hideTimer);
	hideTimer = setTimeout(() => {
		if (tag) {
			tag.classList.remove('show');
			tag.setAttribute('aria-expanded', 'false');
			positionLine(tag);
		}
	}, 180);
};

tags.forEach((t) => {
	t.setAttribute('aria-expanded', 'false');
	positionLine(t);
	const enter = () => {
		clearTimeout(hideTimer);
		hideAllFlyouts(t.closest('.section'));
		showTagContent(t);
		positionLine(t);
	};
	t.addEventListener('mouseenter', enter);
	t.addEventListener('focus', enter);
	t.addEventListener('click', (e) => {
		e.preventDefault();
		enter();
	});
	t.addEventListener('mouseleave', () => scheduleHide(t));
	t.addEventListener('blur', () => scheduleHide(t));
});

// Fallback + active section logic (restored)
const detectSectionByMidpoint = () => {
	const vy = innerHeight / 2;
	let best = null,
		bd = 1e9;
	sections.forEach((sec) => {
		const r = sec.getBoundingClientRect();
		const cy = r.top + r.height / 2;
		const d = Math.abs(cy - vy);
		if (d < bd) {
			bd = d;
			best = sec;
		}
	});
	return best;
};

const setActiveSection = () => {
	let v = active();
	let s = v?.closest('.section');
	if (!s) s = detectSectionByMidpoint();
	if (!s) return;
	if (s !== lastActiveSection) {
		// Deactivate previous
		if (lastActiveSection) {
			lastActiveSection.classList.remove('active-project');
			// Hide any open blueprint tags in old section
			[...lastActiveSection.querySelectorAll('.bp-tag.show')].forEach((t) => {
				t.classList.remove('show');
				t.setAttribute('aria-expanded', 'false');
			});
			// Hide connectors in previous section (keep DOM minimal visual noise)
			const prevSvg = lastActiveSection.querySelector('.bp-lines');
			if (prevSvg) {
				prevSvg.querySelectorAll('path').forEach((p) => {
					p.classList.remove('active', 'flow');
					const dash = parseFloat((p.style.strokeDasharray || '').split(' ')[0]) || 120;
					const hiddenOffset = dash * 1.6;
					p.style.strokeDashoffset = hiddenOffset;
					if (p._glow) p._glow.style.strokeDashoffset = hiddenOffset;
				});
			}
		}
		// Activate new
		s.classList.add('active-project');
		lastActiveSection = s;
		// Reposition tags & ensure lines drawn only for active
		[...s.querySelectorAll('.bp-tag')].forEach(positionLine);
		sections.forEach((sec) => {
			if (sec !== s) {
				const svg = sec.querySelector('.bp-lines');
				if (svg) {
					svg.querySelectorAll('path').forEach((p) => p.classList.remove('active'));
				}
			}
		});
		const activeSvg = s.querySelector('.bp-lines');
		if (activeSvg) {
			activeSvg.querySelectorAll('path').forEach((p) => {
				if (p._d) {
					try {
						const len = p.getTotalLength();
						p.style.strokeDasharray = len;
						p.style.strokeDashoffset = 0;
						if (p._glow) p._glow.style.strokeDashoffset = 0;
					} catch {}
					p.classList.add('active', 'flow');
					if (p._glow) p._glow.classList.add('active');
				}
			});
		}
	}
};

const reflowRotations = () => {
	tags.forEach(positionLine);
};

const primeFlyout = () => {
	const act = lastActiveSection || detectSectionByMidpoint();
	if (!act) return;
	const first = act.querySelector('.bp-tag');
	if (first) {
		hideAllFlyouts();
		showTagContent(first);
		positionLine(first);
	}
};

// ===== Auto-scrolling strips (hero) v3 (moved to its own IIFE below) =====

// ===== SCROLL VELOCITY SYSTEM =====
let scrollVelocity = 0;
let lastScrollY = scrollY;
let lastScrollTime = performance.now();
let velocityBuffer = [];
const VELOCITY_SAMPLES = 5;

// Debug indicator (remove in production)
const createVelocityIndicator = () => {
	if (location.search.includes('debug=velocity')) {
		const indicator = document.createElement('div');
		indicator.id = 'velocity-debug';
		indicator.style.cssText = `
			position: fixed; top: 10px; right: 10px; z-index: 9999;
			background: rgba(0,0,0,0.8); color: #fff; padding: 8px 12px;
			border-radius: 4px; font-family: monospace; font-size: 12px;
			pointer-events: none;
		`;
		document.body.appendChild(indicator);
		return indicator;
	}
	return null;
};

const velocityIndicator = createVelocityIndicator();

const updateScrollVelocity = () => {
	const now = performance.now();
	const currentY = scrollY;
	const deltaTime = now - lastScrollTime;
	const deltaY = currentY - lastScrollY;

	if (deltaTime > 0) {
		const velocity = Math.abs(deltaY) / deltaTime; // pixels per millisecond
		velocityBuffer.push(velocity);

		// Keep only recent samples
		if (velocityBuffer.length > VELOCITY_SAMPLES) {
			velocityBuffer.shift();
		}

		// Average velocity with emphasis on recent samples
		const weights = velocityBuffer.map((_, i) => (i + 1) / velocityBuffer.length);
		const weightedSum = velocityBuffer.reduce((sum, vel, i) => sum + vel * weights[i], 0);
		const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
		scrollVelocity = weightedSum / weightSum;

		// Update debug indicator
		if (velocityIndicator) {
			const speedMult = getScrollSpeedMultiplier();
			velocityIndicator.textContent = `Vel: ${scrollVelocity.toFixed(2)} | Mult: ${speedMult.toFixed(2)}`;
		}
	}

	lastScrollY = currentY;
	lastScrollTime = now;
};

// Adaptive scroll effects multiplier
const getScrollSpeedMultiplier = () => {
	// Normalize velocity: 0 = stationary, 1 = very fast
	const normalizedVel = Math.min(1, scrollVelocity / 2.5); // 2.5 px/ms = fast scroll

	// Return scale factor: slow scroll = 1.0, fast scroll = 0.3-0.5
	return Math.max(0.3, 1 - normalizedVel * 0.7);
};

// Enhanced scroll handler with velocity tracking and throttling
let scrollThrottleId = null;
const THROTTLE_FAST_SCROLL = 16; // ~60fps during fast scroll
const THROTTLE_SLOW_SCROLL = 8;  // ~120fps during slow scroll

const onMainScroll = () => {
	updateScrollVelocity();

	// Clear existing throttle
	if (scrollThrottleId) {
		cancelAnimationFrame(scrollThrottleId);
	}

	// Determine throttle rate based on scroll speed
	const speedMultiplier = getScrollSpeedMultiplier();
	const isSlowScroll = speedMultiplier > 0.7;

	if (isSlowScroll) {
		// Smooth, frequent updates during slow scroll
		scrollThrottleId = requestAnimationFrame(() => {
			setActiveSection();
			reflowRotations();
			scrollThrottleId = null;
		});
	} else {
		// Throttled updates during fast scroll to maintain performance
		setTimeout(() => {
			scrollThrottleId = requestAnimationFrame(() => {
				setActiveSection();
				reflowRotations();
				scrollThrottleId = null;
			});
		}, THROTTLE_FAST_SCROLL);
	}
};

// (old per-scroll handler replaced by aggregated scheduler below)
// addEventListener('scroll', onMainScroll, {passive: true});
addEventListener('resize', () => {
	setActiveSection();
	reflowRotations();
});
// Initial kick
requestAnimationFrame(()=>{ setActiveSection(); reflowRotations(); primeFlyout(); });
// active tab highlight + nav indicator micro-motion
const tabs = [...document.querySelectorAll('.tab')];
const navIndicator = document.querySelector('.nav-indicator');
let lastTab = null;
let rafId = null;
const setActiveTab = () => {
	const anchors = tabs.filter((t) => t.hash);
	const ys = anchors.map((t) => {
		const el = document.querySelector(t.hash);
		if (!el) return [t, 1e9];
		const r = el.getBoundingClientRect();
		return [t, Math.abs(r.top)];
	});
	ys.sort((a, b) => a[1] - b[1]);
	tabs.forEach((t) => t.removeAttribute('aria-current'));
	if (ys[0]) {
		const tab = ys[0][0];
		tab.setAttribute('aria-current', 'true');
		if (navIndicator) {
			const r = tab.getBoundingClientRect();
			const parent = navIndicator.parentElement.getBoundingClientRect();
			const x = r.left - parent.left;
			const w = r.width;
			navIndicator.style.setProperty('--ni-x', x + 'px');
			navIndicator.style.setProperty('--ni-w', w + 'px');
		}
		// Sync mobile select
		const mobileSel = document.getElementById('mobileNav');
		if (mobileSel && mobileSel.value !== tab.getAttribute('href')) {
			mobileSel.value = tab.getAttribute('href');
		}
		// Mobile auto-centering: keep active tab in view when narrow
		try {
			const tabsContainer = navIndicator?.parentElement;
			if (tabsContainer && innerWidth < 760) {
				const tr = tab.getBoundingClientRect();
				const cr = tabsContainer.getBoundingClientRect();
				const targetScroll = tr.left - cr.left - cr.width / 2 + tr.width / 2;
				const behavior = Math.abs(targetScroll - tabsContainer.scrollLeft) > 60 ? 'auto' : 'smooth';
				tabsContainer.scrollTo({ left: targetScroll, behavior });
			}
		} catch {}
		lastTab = tab;
	}
};
const onScroll = () => {
	updateScrollVelocity();
	if (rafId) return;
	rafId = requestAnimationFrame(() => {
		setActiveTab();
		updateParallax();
		rafId = null;
	});
};
// (old tab/parallax scroll listener replaced by aggregated scheduler)
// addEventListener('scroll',onScroll,{passive:true});
setActiveTab();

// subtle parallax for media shells with velocity adaptation
const mediaShells = [...document.querySelectorAll('.media-shell')];
const updateParallax = () => {
	if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
		mediaShells.forEach((ms) => ms.style.setProperty('--parallax', '0'));
		return;
	}
	const vh = innerHeight;
	const speedMultiplier = getScrollSpeedMultiplier();

	mediaShells.forEach((ms) => {
		const r = ms.getBoundingClientRect();
		const cy = r.top + r.height / 2;
		const dist = (cy - vh / 2) / vh;
		let v = Math.max(-1, Math.min(1, dist));
		v *= speedMultiplier; // Scale parallax effect based on scroll speed
		ms.style.setProperty('--parallax', v.toFixed(4));
	});
};
updateParallax();

// Disable heavy scroll effects on mobile widths (<760) for stability & battery
if (innerWidth < 760) {
	document.documentElement.classList.add('mobile-lite');
	// Remove parallax transforms by clearing styles (already hidden via CSS for backgrounds)
	mediaShells.forEach(ms => ms.style.setProperty('--parallax','0'));
}

// blueprint keyboard navigation (ArrowRight/Left cycle within active section)
addEventListener('keydown', (ev) => {
	if (ev.altKey || ev.metaKey || ev.ctrlKey) return;
	if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
		const sec = lastActiveSection || detectSectionByMidpoint();
		if (!sec) return;
		const local = [...sec.querySelectorAll('.bp-tag')];
		if (!local.length) return;
		const open = local.findIndex((t) => t.classList.contains('show'));
		let idx = open === -1 ? 0 : open + (ev.key === 'ArrowRight' ? 1 : -1);
		if (idx < 0) idx = local.length - 1;
		if (idx >= local.length) idx = 0;
		hideAllFlyouts(sec);
		showTagContent(local[idx]);
		positionLine(local[idx]);
		local[idx].focus({ preventScroll: true });
		ev.preventDefault();
	} else if (ev.key === 'Escape') {
		const open = [...document.querySelectorAll('.bp-tag.show')];
		open.forEach((t) => {
			t.classList.remove('show');
			t.setAttribute('aria-expanded', 'false');
		});
	}
});

// debug: force show blueprint connectors with ?debug=bp
if (location.search.includes('debug=bp')) {
	document.documentElement.classList.add('debug-bp');
	// immediately mark a section active if none
	if (!document.querySelector('.active-project')) {
		const first = sections[0];
		if (first) {
			first.classList.add('active-project');
			[...first.querySelectorAll('.bp-tag')].forEach(positionLine);
		}
	}
}

// blueprint first activation pulse ring (one-off)
let bpPulseDone = false;
const pulseBlueprintOnce = (sec) => {
	if (bpPulseDone) return;
	bpPulseDone = true;
	sec?.classList.add('bp-pulse-once');
	setTimeout(() => sec?.classList.remove('bp-pulse-once'), 1800);
};

// word splitting for reveal
const splitWords = (el) => {
	if (!el || el.dataset.split === '1') return;
	const raw = el.textContent;
	const text = raw.replace(/\s+/g, ' ').trim();
	const parts = text.split(' ');
	el.textContent = '';
	parts.forEach((w, i) => {
		const span = document.createElement('span');
		span.dataset.word = '';
		span.textContent = w;
		span.style.animationDelay = i * 40 + 'ms';
		el.appendChild(span);
		if (i < parts.length - 1) el.appendChild(document.createTextNode(' '));
	});
	el.dataset.split = '1';
};
document.querySelectorAll('[data-reveal-words]').forEach((el) => {
	if (!el.classList.contains('no-split')) splitWords(el);
});
// section reveal observer with velocity-aware thresholds
const getAdaptiveRootMargin = () => {
	// Adjust root margin based on scroll velocity
	const speedMultiplier = getScrollSpeedMultiplier();
	const margin = Math.max(5, Math.round(15 * speedMultiplier));
	return `-${margin}% 0px -${margin}% 0px`;
};

const revealObserver = new IntersectionObserver(
	(es) => {
		es.forEach((e) => {
			if (e.isIntersecting) {
				e.target.classList.add('revealed');
				const wds = [...e.target.querySelectorAll('[data-reveal-words]')];
				wds.forEach((w) => w.classList.add('revealed'));
				if (e.target.classList.contains('section')) pulseBlueprintOnce(e.target);
				revealObserver.unobserve(e.target);
			}
		});
	},
	{ rootMargin: '-10% 0px -10% 0px', threshold: 0.2 }
);
document.querySelectorAll('[data-reveal]').forEach((n) => revealObserver.observe(n));

// Immediately reveal above-the-fold elements (hero text) to avoid hidden first impression
const initialAutoReveal = () => {
	const vh = innerHeight;
	document.querySelectorAll('[data-reveal]').forEach((el) => {
		const r = el.getBoundingClientRect();
		if (r.top < vh * 0.85) {
			el.classList.add('revealed');
			el.querySelectorAll('[data-reveal-words]').forEach((w) => w.classList.add('revealed'));
		}
	});
};
requestAnimationFrame(initialAutoReveal);

// magnetic buttons with scroll-aware responsiveness
const magnetBtns = [...document.querySelectorAll('.btn')];
const magArea = 40;
const onMove = (e) => {
	const speedMultiplier = getScrollSpeedMultiplier();
	const adaptiveMagArea = magArea * speedMultiplier; // Reduce magnetic area during fast scroll

	magnetBtns.forEach((b) => {
		const r = b.getBoundingClientRect();
		const cx = r.left + r.width / 2,
			cy = r.top + r.height / 2;
		const dx = e.clientX - cx,
			dy = e.clientY - cy;
		const dist = Math.hypot(dx, dy);
		if (dist < adaptiveMagArea) {
			const f = 1 - dist / adaptiveMagArea;
			const tx = dx * 0.25 * f * speedMultiplier; // Scale magnetic strength
			const ty = dy * 0.25 * f * speedMultiplier;
			b.style.transform = `translate(${tx.toFixed(2)}px,${ty.toFixed(2)}px)`;
		} else {
			b.style.transform = '';
		}
	});
};
window.addEventListener('pointermove', onMove, { passive: true });
window.addEventListener('pointerleave', () => magnetBtns.forEach((b) => (b.style.transform = '')));

// (Removed grid/master/motion toggles & announcements per cleanup request)

// ===== Auto-scrolling strips (hero) v4: simplified infinite loop (no visual gaps) =====
(() => {
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (reduce) return;
	const init = (strip) => {
		if (strip._marqueeInit) return;
		strip._marqueeInit = true;
		let wrapper = strip.querySelector('.auto-scroll-inner');
		if (!wrapper) {
			const kids = [...strip.children];
			wrapper = document.createElement('div');
			wrapper.className = 'auto-scroll-inner js-marquee';
			kids.forEach((k) => wrapper.appendChild(k));
			strip.appendChild(wrapper);
		} else {
			wrapper.classList.add('js-marquee');
		}
		const originals = [...wrapper.children].filter((c) => !c.dataset.clone);
		originals.forEach((o) => (o.dataset.orig = '1'));
		const measureBase = () => originals.reduce((a, c) => a + c.getBoundingClientRect().width, 0);
		let baseW = 0,
			offset = 0,
			pxPerSec = 120,
			raf = null,
			lastSpeedSample = 0;
		const computeSpeed = () => {
			const speed = parseFloat(strip.dataset.speed || '50');
			const base = 25 + speed * 0.85;
			const mult = Math.max(0.3, getScrollSpeedMultiplier());
			let v = base * mult;
			if (strip.classList.contains('highway')) v *= 0.33;
			return Math.max(20, v);
		};
		const rebuild = () => {
			// remove existing clones
			[...wrapper.querySelectorAll('[data-clone]')].forEach((n) => n.remove());
			baseW = Math.round(measureBase());
			// duplicate set at least twice; add third if still narrower than viewport
			const neededSets = baseW < innerWidth ? 3 : 2;
			for (let i = 1; i < neededSets; i++)
				originals.forEach((o) => {
					const cl = o.cloneNode(true);
					cl.dataset.clone = '1';
					cl.setAttribute('aria-hidden', 'true');
					wrapper.appendChild(cl);
				});
			pxPerSec = computeSpeed();
			offset = offset % baseW; // keep continuity
		};
		const tick = (ts) => {
			if (!wrapper._lastTs) wrapper._lastTs = ts;
			let dtMs = ts - wrapper._lastTs; // ms
			// Normalize to 60Hz baseline (prevents ultra-fast motion at 240Hz)
			dtMs = normDt(dtMs);
			const dt = dtMs / 1000;
			wrapper._lastTs = ts;
			if (ts - lastSpeedSample > 320) {
				pxPerSec = computeSpeed();
				lastSpeedSample = ts;
			}
			if (!wrapper._paused) {
				offset += pxPerSec * dt;
				if (offset > baseW) offset -= baseW;
				// Quantize offset when in robotic mode for a more mechanical stepping effect
				const raw = offset % baseW;
				const disp = $html.classList.contains('motion-robotic') ? Math.round(raw) : raw;
				wrapper.style.transform = `translate3d(${-disp}px,0,0)`;
			}
			raf = requestAnimationFrame(tick);
		};
		rebuild();
		const ro = new ResizeObserver(() => rebuild());
		ro.observe(wrapper);
		raf = requestAnimationFrame(tick);
		if (!strip.hasAttribute('tabindex')) strip.setAttribute('tabindex', '0');
		strip.addEventListener('keydown', (e) => {
			if (e.code === 'Space') {
				e.preventDefault();
				wrapper._paused = !wrapper._paused;
				strip.setAttribute('aria-pressed', wrapper._paused ? 'true' : 'false');
			}
		});
	};
	document.querySelectorAll('.auto-scroll').forEach(init);
	addEventListener('resize', () =>
		document.querySelectorAll('.auto-scroll').forEach((s) => {
			delete s._marqueeInit;
			init(s);
		})
	);
})();

// Optimized Parallax (idle-aware)
(() => {
	if (document.documentElement.classList.contains('demo-capture')) return; // skip in capture mode
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (reduce) return;
	const bg = [...document.querySelectorAll('[data-parallax-bg]')];
	const fg = [...document.querySelectorAll('.hero, .section')];
	fg.forEach((sec, i) => {
		sec.dataset.depthFg = (0.15 + (i % 5) * 0.03).toFixed(3);
		sec.classList.add('depth-transform');
	});
	const lerp = (a, b, t) => a + (b - a) * t;
	let smoothY = scrollY;
	let raf = null;
	let idle = 0;
	const loop = (ts) => {
		const diff = Math.abs(smoothY - scrollY);
		const mult = getScrollSpeedMultiplier();
		// Convert fixed 0.14 lerp factor to a decay per second so feel constant at 240Hz
		if (!loop._lastTs) loop._lastTs = ts;
		let dtMs = ts - loop._lastTs; loop._lastTs = ts;
		dtMs = normDt(dtMs);
		// target smoothing time constant ~110ms baseline -> alpha = 1 - exp(-dt/110)
		const alpha = 1 - Math.exp(-dtMs / 110);
		smoothY = lerp(smoothY, scrollY, alpha * mult);
		const vh = innerHeight;
		const rects = fg.map((sec) => ({ sec, r: sec.getBoundingClientRect() }));
		bg.forEach((l) => {
			const d = parseFloat(l.dataset.depth || '0.1');
			const y = -(smoothY * d * mult);
			const scale = 1 + d * 0.15;
			l.style.transform = `translate3d(0,${y.toFixed(2)}px,0) scale(${scale.toFixed(3)})`;
			l._baseTransform = l.style.transform;
		});
		rects.forEach(({ sec, r }) => {
			const center = r.top + r.height / 2 - vh / 2;
			const norm = Math.max(-1, Math.min(1, center / (vh * 0.9)));
			const d = parseFloat(sec.dataset.depthFg || '0.2');
			const ty = norm * 22 * -d * mult;
			const rot = norm * 4 * d * mult;
			sec.style.transform = `translate3d(0,${ty.toFixed(2)}px,0) rotateX(${rot.toFixed(3)}deg)`;
		});
		if (diff < 0.25) {
			idle++;
			if (idle > 12) {
				raf = null;
				return;
			}
		} else idle = 0;
		raf = requestAnimationFrame(loop);
	};
	const kick = () => { if (!raf) { smoothY = scrollY; raf = requestAnimationFrame(loop); } };
	addEventListener('scroll', kick, { passive: true });
	addEventListener('resize', kick, { passive: true });
	window.addEventListener(
		'pointermove',
		(e) => {
			const mult = getScrollSpeedMultiplier();
			const cx = innerWidth / 2,
				cy = innerHeight / 2;
			const dx = (e.clientX - cx) / cx,
				dy = (e.clientY - cy) / cy;
			bg.forEach((l) => {
				const d = parseFloat(l.dataset.depth || '0.1');
				const ox = dx * d * 14 * mult,
					oy = dy * d * 10 * mult;
				l.style.transform = (l._baseTransform || '') + ` translate(${ox.toFixed(1)}px,${oy.toFixed(1)}px)`;
			});
		},
		{ passive: true }
	);
	kick();
})();

// Hero Parallax (viewport gated, progress fix)
(() => {
	if (document.documentElement.classList.contains('demo-capture')) return; // skip in capture mode
	const hero = document.querySelector('.hero');
	if (!hero) return;
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (reduce) return;
	const parts = [...hero.querySelectorAll('[data-hp-speed]')];
	let raf = null,
		baseY = hero.offsetTop;
	const progressFromRect = (rect) => {
		const span = Math.max(1, rect.height - innerHeight);
		const sc = scrollY - baseY;
		return Math.min(1, Math.max(0, sc / span));
	};
	const step = (ts) => {
		raf = null;
		if (!step._lastTs) step._lastTs = ts; else { step._lastTs = ts; }
		const rect = hero.getBoundingClientRect();
		if (rect.bottom < -140 || rect.top > innerHeight + 140) return;
		const progress = progressFromRect(rect);
		const mult = getScrollSpeedMultiplier();
		parts.forEach((el) => {
			const speed = parseFloat(el.dataset.hpSpeed || '0.5');
			const maxShift = 70 * speed * mult;
			const y = -progress * maxShift;
			const scale = 1 + (1 - speed) * 0.035 * (1 - progress) * mult;
			el.style.transform = `translate3d(0,${y.toFixed(2)}px,0) scale(${scale.toFixed(3)})`;
		});
		raf = requestAnimationFrame(step);
	};
	const kick = () => {
		if (!raf) raf = requestAnimationFrame(step);
	};
	addEventListener('scroll', kick, { passive: true });
	addEventListener(
		'resize',
		() => {
			baseY = hero.offsetTop;
			kick();
		},
		{ passive: true }
	);
	kick();
})();

// Scroll-triggered animations (direction throttled)
(() => {
	const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (reduce) return;
	const nodes = [...document.querySelectorAll('[data-anim]')];
	if (!nodes.length) return;
	const groupMap = new Map();
	nodes.forEach((n) => {
		const g = n.dataset.animGroup || n.parentElement;
		if (!groupMap.has(g)) groupMap.set(g, 0);
		const idx = groupMap.get(g);
		if (!n.style.getPropertyValue('--anim-idx')) n.style.setProperty('--anim-idx', idx);
		groupMap.set(g, idx + 1);
	});
	let lastY = scrollY,
		pendingDir = 'down',
		dirRaf = null;
	const capture = () => {
		if (dirRaf) return;
		dirRaf = requestAnimationFrame(() => {
			pendingDir = scrollY > lastY ? 'down' : 'up';
			lastY = scrollY;
			dirRaf = null;
		});
	};
	addEventListener('scroll', capture, { passive: true });
	const io = new IntersectionObserver(
		(entries) => {
			entries.forEach((e) => {
				const el = e.target;
				if (e.isIntersecting) {
					const dir = pendingDir;
						el.classList.remove('from-up', 'from-down');
					el.classList.add(dir === 'up' ? 'from-up' : 'from-down');
					requestAnimationFrame(() => el.classList.add('in'));
				} else {
					el.classList.remove('in');
				}
			});
		},
		{ rootMargin: '-7% 0px -12% 0px', threshold: 0.18 }
	);
	nodes.forEach((n) => io.observe(n));
})();

// === Aggregated scroll scheduler (final) ===
(() => {
	let scheduled = false;
	const run = () => {
		scheduled = false;
		// Re-evaluate which section is most in frame so only that one shows blueprint tags/lines
		setActiveSection();
		// Core updates (lightweight now)
		setActiveTab();
		updateParallax();
		// blueprint adjustments only when velocity low
		if (getScrollSpeedMultiplier() > 0.55) {
			if (lastActiveSection) {
				[...lastActiveSection.querySelectorAll('.bp-tag')].forEach(positionLine);
			}
		}
	};
	window.addEventListener(
		'scroll',
		() => {
			if (!scheduled) {
				scheduled = true;
				requestAnimationFrame(run);
			}
		},
		{ passive: true }
	);
})();
// Scroll progress indicator removed

// Throttle heavy highway depth effect: modify inside marquee tick if variable present
// (Light-touch patch: override per-frame processing flag)
// NOTE: deep refactor would move this into its own cycle controller.

// End of main.js
