// The copy check over the UI's source, copied from SQLBuild's. Rules: "UI copy" in ui/README.md.
// It logs every finding and fails only on a finding missing from src/lib/copy-style/baseline.txt,
// or a baseline entry that no longer occurs, so the baseline can only shrink.
// `COPY_BASELINE=write npx vitest run tests/lib/copy-style` rewrites it.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baselineKey, findings, type Finding } from '$lib/copy-style/check';

const SRC = new URL('../../../src/', import.meta.url).pathname;
const BASELINE = join(SRC, 'lib/copy-style/baseline.txt');
const DAGNET_UI = join(SRC, '../node_modules/@sqlstack/dagnet-ui/src');

/** Source the copy check reads: routes, lib and the views in dagnet-ui, without tests, mocks, the API layer or UI kit primitives. */
function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		const rel = relative(SRC, path);
		if (statSync(path).isDirectory()) return /^lib\/(api|ui-kit|copy-style)$|\/mock$/.test(rel) ? [] : files(path);
		return /\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
	});
}

const isLabelFile = (rel: string) => /(^|\/)labels\.ts$|^lib\/status\.ts$/.test(rel);

function scan(): { all: Finding[]; allowed: number } {
	let allowed = 0;
	const roots = [SRC, ...(existsSync(DAGNET_UI) ? [DAGNET_UI] : [])];
	const all = roots.flatMap(files).flatMap((path) => {
		const rel = relative(SRC, path);
		const result = findings(rel, readFileSync(path, 'utf8'), isLabelFile(rel));
		allowed += result.allowed;
		return result.findings;
	});
	return { all, allowed };
}

describe('copy', () => {
	const { all, allowed } = scan();
	const keys = [...new Set(all.map(baselineKey))].sort();

	it('has no finding outside the baseline, and the baseline only shrinks', () => {
		if (process.env.COPY_BASELINE === 'write') writeFileSync(BASELINE, keys.length ? `${keys.join('\n')}\n` : '');
		const baseline = new Set(readFileSync(BASELINE, 'utf8').split('\n').filter(Boolean));
		console.info(`copy check: ${keys.length} findings, ${allowed} allowed by copy-allow`);
		for (const f of all) console.info(`  ${f.file}:${f.line}  [${f.kind}] ${f.rule}: ${f.text}`);
		expect(keys.filter((k) => !baseline.has(k)), 'New copy findings: fix them, or mark a deliberate exception with copy-allow: <reason>').toEqual([]);
		expect([...baseline].filter((k) => !keys.includes(k)), 'Fixed findings still in baseline.txt: remove them so the baseline shrinks').toEqual([]);
	});
});
