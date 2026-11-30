// The hero window: the SQLTide UI's deployment pages, built in HTML so they stay sharp, playing one
// loop. The pointer promotes a staged deployment and the stable views switch to it one at a time,
// then it opens the previous deployment from the list and rolls back to it. Labels and colours
// come from the UI; the IDs and row counts are illustrative.
(function () {
	var root = document.querySelector('[data-uilive]');
	if (!root) return;
	// Described as one image only once there is something to show; without JS the hero is text alone.
	root.setAttribute('role', 'img');
	root.setAttribute('aria-label', root.dataset.label);

	var NEW = '20261114T181104Z_15eadd';
	var OLD = '20261114T181057Z_b71388';
	var OLDER = '20261114T181051Z_390cdb';
	var MODELS = ['tbl__order_report', 'tbl__large_orders'];
	// The window's design size. Phones get a compact window (no sidebar, one column) so the text
	// stays readable.
	var BASE_W = 760;
	var BASE_H = 524;
	var W = BASE_W;
	var H = BASE_H;

	function icon(d) {
		return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
	}
	var I = {
		overview: icon('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
		warehouse: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 8h.01M17 8h.01M7 16h.01M17 16h.01"/>'),
		lineage: icon('<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="12" r="2.5"/><path d="M8.5 6h3a3 3 0 0 1 3 3v0M8.5 18h3a3 3 0 0 0 3-3"/>'),
		pipelines: icon('<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H14a4 4 0 0 1 0 8h-4a4 4 0 0 0 0 8h5.5"/>'),
		catalog: icon('<path d="M4 4v16M8 4v16M12 4l4 16M17 4l3 16"/>'),
		sources: icon('<circle cx="12" cy="12" r="2"/><path d="M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>'),
		topics: icon('<path d="M4 6h16M4 12h10M4 18h13M3 6h.01"/>'),
		plan: icon('<path d="M4 4h4v4H4zM14 4h.01M18 4h.01M14 8h.01M4 14h.01M4 18h.01M8 18h.01M14 14h6v6h-6z"/>'),
		deployments: icon('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'),
		quality: icon('<path d="M12 3 5 6v6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
		sensors: icon('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l5-5"/>'),
		runs: icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
		status: icon('<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>'),
		settings: icon('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'),
		users: icon('<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.6-1.6-4.9-4-5.7"/>'),
	};

	var nav = [
		['Flow', [['overview', 'Overview'], ['warehouse', 'Warehouse'], ['lineage', 'Lineage'], ['pipelines', 'Pipelines'], ['catalog', 'Catalog'], ['sources', 'Sources'], ['topics', 'Topics']]],
		['Change', [['plan', 'Plan'], ['deployments', 'Deployments', true], ['quality', 'Quality'], ['sensors', 'Sensors'], ['runs', 'Runs']]],
	];
	var side = nav
		.map(function (group) {
			return (
				'<p class="uil-navhead">' + group[0] + '</p>' +
				group[1]
					.map(function (n) {
						return '<span class="uil-nav' + (n[2] ? ' is-on' : '') + '">' + I[n[0]] + '<span>' + n[1] + '</span>' + (n[2] ? '<small class="uil-badge"><i></i>1</small>' : '') + '</span>';
					})
					.join('')
			);
		})
		.join('');

	function short(id) {
		return id.slice(-6);
	}
	function node(cls, name, kind, ver) {
		return '<div class="uil-node ' + cls + '"><div><b>' + name + '</b><small>' + kind + '</small>' + ver + '</div></div>';
	}
	function listRow(id, models, rows, when, tag) {
		return '<div class="uil-lrow"><div><a data-id="' + short(id) + '">' + id + '</a><small>tbl__order_report</small></div><span>' + models + '</span><span>' + rows + '</span><span>' + when + '</span><span class="uil-tag ' + tag[1] + '">' + tag[0] + '</span></div>';
	}

	var bindings = MODELS.map(function (m, i) {
		return '<div class="uil-brow" data-row="' + i + '"><span>' + m + '</span><span class="uil-action"></span><span class="uil-live"><span>' + m + '__…</span><b></b></span><span class="uil-lrows"></span><span class="uil-srows"></span><span class="uil-delta"></span></div>';
	}).join('');

	root.innerHTML =
		'<div class="uil-scale"><div class="uil-win" aria-hidden="true">' +
		'<div class="uil-chrome"><i></i><i></i><i></i><span>localhost:8000</span></div>' +
		'<div class="uil-body">' +
		'<aside class="uil-side"><div class="uil-brand"><img class="logo-for-light" src="/assets/logo-light.png" alt="" width="70" height="15"><img class="logo-for-dark" src="/assets/logo-dark.png" alt="" width="70" height="15"></div>' +
		'<p class="uil-navhead">Project</p><div class="uil-proj"><b><i></i>sqltide_playground</b><small>clickhouse · 1 pipeline · virtual</small></div>' +
		'<div class="uil-navlist">' + side + '</div>' +
		'<div class="uil-sidefoot"><span class="uil-nav">' + I.status + '<span>Status</span></span><span class="uil-nav">' + I.settings + '<span>Settings</span></span><span class="uil-nav">' + I.users + '<span>Users</span></span></div></aside>' +
		'<div class="uil-main">' +
		'<div class="uil-top"><b data-k="heading"></b><span>sqltide_playground / local</span><em><i></i>connected</em></div>' +
		// One deployment's page: staged before promotion, superseded before rollback.
		'<div class="uil-detail">' +
		'<div class="uil-crumb"><a data-k="back">← deployments</a><span class="uil-tag" data-k="tag"></span><span data-k="note"></span></div>' +
		'<div class="uil-grid">' +
		'<div class="uil-panel uil-graph"><div class="uil-gtabs"><span class="is-on">Graph</span><span>Diff</span><em>node shows live → staged</em></div>' +
		'<div class="uil-canvas">' +
		node('n1', 'orders', 'adopted source', '<em>playground_orders</em>') +
		node('n2', 'order_report', 'mergetree', '<em class="uil-ver" data-ver="0"></em>') +
		node('n3', 'large_orders', 'mergetree', '<em class="uil-ver" data-ver="1"></em>') +
		'</div></div>' +
		'<div class="uil-aside">' +
		'<div class="uil-panel uil-facts"><p class="uil-cap">Deployment</p><div><span>Models</span><b>2</b></div><div><span>Relations</span><b>4</b></div><div><span>Created</span><b data-k="created"></b></div><div><span>Published</span><b data-k="published"></b></div></div>' +
		'<div class="uil-panel uil-act"><p class="uil-cap" data-k="actcap"></p><p class="uil-acttext" data-k="acttext"></p><span class="uil-btn" data-k="button"></span><code data-k="cmd"></code></div>' +
		'</div></div>' +
		'<div class="uil-panel uil-table"><div class="uil-brow head"><span>Model</span><span>Action</span><span>Live</span><span>Live rows</span><span>Staged rows</span><span>Delta</span></div>' + bindings + '</div>' +
		'</div>' +
		// The deployment list after promotion.
		'<div class="uil-list">' +
		'<p class="uil-group"><b class="ok">Active</b>serving the stable views</p>' + listRow(NEW, '2 models', '4 rows', 'published 2026-11-14 18:12', ['live', 'ok']) +
		'<p class="uil-group"><b>Superseded</b>replaced, nothing points here</p>' + listRow(OLD, '2 models', '6 rows', 'published 2026-11-14 18:11', ['orphaned', '']) + listRow(OLDER, '1 model', '3 rows', 'published 2026-11-14 18:10', ['orphaned', '']) +
		'</div>' +
		'</div></div>' +
		'<svg class="uil-cursor" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8-6 1.5L9.5 19z" /></svg>' +
		'</div></div>';

	var win = root.querySelector('.uil-win');
	var scaler = root.querySelector('.uil-scale');
	var cursor = root.querySelector('.uil-cursor');
	var k = {};
	root.querySelectorAll('[data-k]').forEach(function (el) {
		k[el.dataset.k] = el;
	});
	var rows = root.querySelectorAll('.uil-brow[data-row]');
	var vers = root.querySelectorAll('.uil-ver');
	var oldLink = root.querySelector('[data-id="' + short(OLD) + '"]');

	function fit() {
		var compact = root.clientWidth < 640;
		W = compact ? 420 : BASE_W;
		H = compact ? 520 : BASE_H;
		win.classList.toggle('is-compact', compact);
		scaler.style.width = W + 'px';
		win.style.height = H + 'px';
		var s = Math.min(1, root.clientWidth / W);
		scaler.style.transform = 'scale(' + s + ')';
		root.style.height = H * s + 'px';
	}
	new ResizeObserver(fit).observe(root);
	fit();

	// Point one model's stable view at a deployment.
	function bind(i, id, from) {
		var row = rows[i];
		row.querySelector('.uil-live b').textContent = short(from || id);
		vers[i].innerHTML = from ? short(from) + ' → <b>' + short(id) + '</b>' : '<b>' + short(id) + '</b>';
		var action = row.querySelector('.uil-action');
		action.textContent = from ? 'replace' : 'live';
		action.classList.toggle('is-live', !from);
		row.classList.toggle('is-switched', !from);
		vers[i].classList.toggle('is-switched', !from);
	}

	// Show one deployment's page. `staged` is the deployment that would go live, `live` the one
	// the views point at now.
	function page(scene, id, live) {
		win.dataset.scene = scene;
		k.heading.textContent = id;
		var staged = scene === 'staged';
		k.tag.textContent = staged ? 'staged' : 'superseded';
		k.tag.className = 'uil-tag ' + (staged ? 'warn' : '');
		k.note.textContent = staged ? 'nothing changes until this is promoted' : 'still on disk, a rollback target';
		k.created.textContent = staged ? '2026-11-14 18:11:04' : '2026-11-14 18:10:57';
		k.published.textContent = staged ? 'not promoted' : '2026-11-14 18:11:02';
		k.actcap.textContent = staged ? 'Promote' : 'Roll back';
		k.acttext.textContent = staged
			? 'Bindings change one at a time, not all together. This operation adds 0, replaces 2, and removes 0.'
			: 'Rolling back makes it live again; bindings change one at a time, not all together.';
		k.button.textContent = staged ? 'Promote' : 'Roll back';
		k.cmd.textContent = 'sqt deployment ' + (staged ? 'promote ' : 'rollback ') + id;
		// The staged build drops one row from each model; the previous one still has it.
		var counts = staged ? [3, 2, '−1'] : [2, 3, '+1'];
		MODELS.forEach(function (_, i) {
			bind(i, id, live);
			rows[i].querySelector('.uil-lrows').textContent = counts[0];
			rows[i].querySelector('.uil-srows').textContent = counts[1];
			rows[i].querySelector('.uil-delta').textContent = counts[2];
		});
		win.dataset.phase = 'idle';
	}

	// The deployment that just went live.
	function live(id) {
		win.dataset.phase = 'live';
		k.tag.textContent = 'active';
		k.tag.className = 'uil-tag ok';
		k.note.textContent = 'serving the stable views';
		k.published.textContent = id === NEW ? '2026-11-14 18:12:31' : '2026-11-14 18:12:48';
	}

	function reset() {
		page('staged', NEW, OLD);
		win.classList.remove('is-promoted');
		move(W + 40, H - 60, 0);
	}

	function move(x, y, ms) {
		cursor.style.transitionDuration = ms + 'ms';
		cursor.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
	}

	function at(el, fx) {
		var w = win.getBoundingClientRect();
		var r = el.getBoundingClientRect();
		var s = w.width / W;
		return [(r.left - w.left + r.width * (fx || 0.55)) / s, (r.top - w.top + r.height * 0.6) / s];
	}

	var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	reset();
	if (reduced) return;

	// The loop pauses while the window is off screen or the tab is hidden.
	var visible = false;
	var wake = null;
	function check() {
		if (wake && visible && !document.hidden) {
			wake();
			wake = null;
		}
	}
	new IntersectionObserver(function (entries) {
		visible = entries[0].isIntersecting;
		check();
	}).observe(root);
	document.addEventListener('visibilitychange', check);

	function sleep(ms) {
		return new Promise(function (done) {
			setTimeout(done, ms);
		});
	}
	function waitVisible() {
		if (visible && !document.hidden) return Promise.resolve();
		return new Promise(function (done) {
			wake = done;
		});
	}

	async function click(el, ms, fx) {
		var p = at(el, fx);
		move(p[0], p[1], ms);
		await sleep(ms + 120);
		el.classList.add('is-pressed');
		await sleep(180);
		el.classList.remove('is-pressed');
		return p;
	}

	// Switch the views one at a time, as the CLI and UI do.
	async function switchViews(id) {
		for (var i = 0; i < MODELS.length; i += 1) {
			await sleep(i ? 650 : 500);
			bind(i, id, null);
		}
		await sleep(350);
	}

	async function loop() {
		for (;;) {
			await waitVisible();
			reset();
			await sleep(1000);

			// Promote the staged deployment.
			var p = await click(k.button, 1300);
			win.dataset.phase = 'busy';
			k.button.textContent = 'promoting…';
			move(p[0] - 40, p[1] + 90, 1400);
			await switchViews(NEW);
			live(NEW);
			win.classList.add('is-promoted');
			await sleep(2400);

			// Back to the list, where the previous deployment waits as a rollback target.
			await click(k.back, 1100, 0.4);
			win.dataset.scene = 'list';
			k.heading.textContent = 'Deployments';
			await sleep(1300);
			await click(oldLink, 1000, 0.4);
			page('old', OLD, NEW);
			await sleep(900);

			// Roll back to it.
			p = await click(k.button, 1100);
			win.dataset.phase = 'busy';
			k.button.textContent = 'rolling back…';
			move(p[0] - 40, p[1] + 90, 1400);
			await switchViews(OLD);
			live(OLD);
			await sleep(3200);
			win.dataset.phase = 'fade';
			await sleep(500);
		}
	}
	loop();
})();
