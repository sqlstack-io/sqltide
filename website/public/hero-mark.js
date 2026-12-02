// The hero backdrop: the SQLTide mark, four bars and a dot, drawn in fine ink dots behind the
// headline. A slow swell runs through it like a tide. The canvas is decoration only; a click or tap
// on the empty background around the text sends a ripple through its dots.
(() => {
	const root = document.querySelector('[data-hero-mark]');
	if (!root) return;
	const canvas = root.querySelector('canvas');
	const ctx = canvas.getContext('2d');
	const text = document.querySelector('.hero-text');
	const hero = document.querySelector('.hero');
	const main = document.querySelector('main');

	// The mark in its own units (the favicon's 312 × 222 artwork): capsules as [x0, x1, centre y],
	// all with radius 20, and the dot.
	const R = 20;
	const BARS = [
		[25, 210, 20],
		[25, 263, 80],
		[75, 205, 140],
		[125, 230, 200],
	];
	const DOT = [290, 200];
	const MARK_W = 312;
	const MARK_H = 222;
	const STEP = 3.2; // distance between dots, in mark units
	const SIZE = 1.15; // mark width as a share of the headline block's width
	const ALPHA = 0.24;
	const SWELL_SECONDS = 9;
	const RIPPLE_SECONDS = 1.6;
	const ripples = [];
	let now = 0;

	function inside(x, y) {
		if (Math.hypot(x - DOT[0], y - DOT[1]) <= R) return true;
		return BARS.some(([x0, x1, cy]) => {
			const cx = Math.min(Math.max(x, x0), x1);
			return Math.hypot(x - cx, y - cy) <= R;
		});
	}
	const points = [];
	for (let y = STEP / 2; y < MARK_H; y += STEP) {
		for (let x = STEP / 2; x < MARK_W; x += STEP) {
			if (inside(x, y)) points.push([x, y]);
		}
	}

	function hexToRgb(value) {
		const hex = value.trim().replace('#', '');
		const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
		const n = parseInt(full, 16);
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}

	let ink = [23, 26, 31];
	function readColours() {
		ink = hexToRgb(getComputedStyle(document.documentElement).getPropertyValue('--fg'));
	}

	let width = 0;
	let height = 0;
	let scale = 0;
	let ox = 0;
	let oy = 0;
	let dpr = 1;
	let phase = 0;
	// Boxes round the paragraph, install command and buttons, in canvas pixels; dots fade out
	// near them so the text always reads cleanly.
	let clear = [];
	const FADE = 18;

	// Centre the mark on the headline block; the canvas covers the hero.
	function layout() {
		const base = main.getBoundingClientRect();
		root.style.height = hero.getBoundingClientRect().bottom - base.top + 60 + 'px';
		width = root.clientWidth;
		height = root.clientHeight;
		if (!width) return;
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		const box = root.getBoundingClientRect();
		const t = text.getBoundingClientRect();
		// Below 1100px the text spans the column; cap the mark at its desktop size.
		scale = (Math.min(t.width, 520) * SIZE) / MARK_W;
		ox = t.left - box.left + t.width * 0.42 - (MARK_W * scale) / 2;
		oy = Math.max(24, t.top - box.top + t.height / 2 - (MARK_H * scale) / 2);
		clear = [...text.querySelectorAll('.lede, .actions > :not(.actions-break)')].map((el) => {
			const r = el.getBoundingClientRect();
			return [r.left - box.left - 6, r.top - box.top - 6, r.right - box.left + 6, r.bottom - box.top + 6];
		});
	}

	function draw() {
		if (!width) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);
		const radius = Math.max(0.6, scale * 0.5);
		const size = MARK_W * scale;
		const band = size * 0.07;
		const waves = ripples
			.map((q) => ({ x: q.x, y: q.y, age: (now - q.t) / 1000 }))
			.filter((q) => q.age < RIPPLE_SECONDS)
			.map((q) => ({ x: q.x, y: q.y, r: q.age * size * 0.9, fade: 1 - q.age / RIPPLE_SECONDS }));
		// Dots are batched by brightness, then drawn as one path per batch. Dots on a passing ripple
		// swell, darken and are pushed outwards; they are batched by strength and drawn on top.
		const buckets = [[], [], [], [], [], []];
		const swept = [[], [], [], []];
		for (const [x, y] of points) {
			// A wave travels left to right and a little downwards; it nudges each dot sideways
			// and brightens the crest.
			const w = Math.sin((x * 0.022 + y * 0.012) - phase);
			const px = ox + (x + w * 4) * scale;
			const py = oy + (y + Math.cos((x * 0.022 + y * 0.012) - phase) * 1.2) * scale;
			// Distance to the nearest box: 0 inside, rising to FADE at its edge.
			let near = FADE;
			for (const [l, t, r, b] of clear) {
				near = Math.min(near, Math.hypot(Math.max(l - px, 0, px - r), Math.max(t - py, 0, py - b)));
			}
			if (near <= 0) continue;
			const light = (0.35 + (0.65 * (w + 1)) / 2) * (near / FADE);
			let qx = px;
			let qy = py;
			let k = 0;
			for (const q of waves) {
				const dx = px - q.x;
				const dy = py - q.y;
				const d = Math.hypot(dx, dy) || 1;
				const push = Math.exp(-(((d - q.r) / band) ** 2)) * q.fade;
				if (push < 0.01) continue;
				qx += (dx / d) * push * size * 0.012;
				qy += (dy / d) * push * size * 0.012;
				k += push;
			}
			// Dots fading out at the edge of the text keep their fade, so the ripple never runs under words.
			if (k > 0.05 && near > FADE * 0.5) swept[Math.min(3, Math.floor(Math.min(1, k) * 4))].push(qx, qy);
			else buckets[Math.min(5, Math.floor(light * 6))].push(px, py);
		}
		buckets.forEach((list, b) => {
			if (!list.length) return;
			const light = (b + 0.5) / 6;
			const r = radius * (0.55 + 0.75 * light);
			ctx.beginPath();
			for (let p = 0; p < list.length; p += 2) {
				ctx.moveTo(list[p] + r, list[p + 1]);
				ctx.arc(list[p], list[p + 1], r, 0, Math.PI * 2);
			}
			ctx.globalAlpha = (0.3 + 0.7 * light) * ALPHA;
			ctx.fillStyle = `rgb(${ink})`;
			ctx.fill();
		});
		swept.forEach((list, level) => {
			if (!list.length) return;
			const strength = (level + 1) / 4;
			const r = radius * (0.55 + 0.75 * 0.7) * (1 + 0.9 * strength);
			ctx.beginPath();
			for (let p = 0; p < list.length; p += 2) {
				ctx.moveTo(list[p] + r, list[p + 1]);
				ctx.arc(list[p], list[p + 1], r, 0, Math.PI * 2);
			}
			ctx.globalAlpha = Math.min(1, 0.8 * ALPHA * (1 + strength));
			ctx.fillStyle = `rgb(${ink})`;
			ctx.fill();
		});
		ctx.globalAlpha = 1;
	}

	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	let onScreen = true;
	let last = 0;
	let frame = 0;
	const moving = () => !reduced.matches && onScreen && !document.hidden;
	function tick(time) {
		frame = 0;
		const elapsed = last ? Math.min(time - last, 100) : 0;
		if (last && elapsed < 32) {
			frame = requestAnimationFrame(tick);
			return;
		}
		last = time;
		now = time;
		while (ripples.length && time - ripples[0].t > RIPPLE_SECONDS * 1000) ripples.shift();
		if (moving()) phase += (elapsed / 1000) * ((Math.PI * 2) / SWELL_SECONDS);
		draw();
		if (moving() || ripples.length) frame = requestAnimationFrame(tick);
		else last = 0;
	}
	const wake = () => {
		if (!frame) frame = requestAnimationFrame(tick);
	};

	const relayout = () => {
		layout();
		draw();
	};
	const watch = new ResizeObserver(relayout);
	watch.observe(main);
	watch.observe(text);
	new IntersectionObserver(([entry]) => {
		onScreen = entry.isIntersecting;
		wake();
	}).observe(root);
	new MutationObserver(() => {
		readColours();
		draw();
	}).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
	document.addEventListener('visibilitychange', wake);
	// Only clicks on empty background: text, links, buttons and the UI preview keep their own behaviour.
	// On click rather than pointerdown, so a swipe that starts on the background scrolls without a ripple.
	main.addEventListener('click', (e) => {
		if (reduced.matches) return;
		const target = e.target;
		if (target !== main && !target.matches('.hero, .hero-text, .actions, .actions-break')) return;
		const box = canvas.getBoundingClientRect();
		const x = e.clientX - box.left;
		const y = e.clientY - box.top;
		if (x < 0 || y < 0 || x > box.width || y > box.height) return;
		ripples.push({ x, y, t: performance.now() });
		if (ripples.length > 4) ripples.shift();
		wake();
	});
	reduced.addEventListener('change', wake);

	readColours();
	relayout();
	wake();
})();
