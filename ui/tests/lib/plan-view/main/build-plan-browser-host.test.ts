import type { PlanRow } from '@sqlstack/dagnet-ui/plan-index';
import { describe, expect, it } from 'vitest';

import { browsedBuildPlan } from '$lib/plan-view/main/browsed-build-plan';
import { buildPlanBrowserHost } from '$lib/plan-view/main/build-plan-browser-host';
import type { BrowsedBuildPlan, BuildPlanBrowserHost } from '$lib/plan-view/types';
import type { Plan, PlanChangeRow } from '$lib/planning/types';

function row(name: string, action: string, reason: string | null = null): PlanChangeRow {
	return { name, action, reason, warning: null, diffs: name === 'orders_clean' ? [{ name, lines: ['-a', '+b'] }] : [] };
}

const PLAN: Plan = {
	changes: {
		create: [row('orders_report', 'new')],
		rebuild: [row('orders_clean', 'replay raw__orders, all retained history', 'query changed'), row('orders_daily', 'redeploy, no replay')],
		supporting: [row('raw__orders_landing', 'new table')]
	},
	warnings: [
		{ code: 'bounded_replay', message: 'Replay is bounded.', relatedModel: 'orders_clean' },
		{ code: 'replay_gap', message: 'Sources differ in retention.', relatedModel: null }
	],
	sourceRecreations: []
} as unknown as Plan;

describe('the plan browser host', () => {
	const host: BuildPlanBrowserHost = buildPlanBrowserHost((path: string) => `/ui${path}`);
	const browsed: BrowsedBuildPlan = browsedBuildPlan(PLAN);

	it('given a plan when indexed then models count once and supporting objects are listed apart', () => {
		const groups: { key: string; count: number; subtitle: string; names: string[] }[] = host.index
			.planGroups(browsed)
			.map((group) => ({ key: group.key, count: group.count, subtitle: group.subtitle, names: group.rows.map((one) => one.name) }));
		const counts: ReturnType<BuildPlanBrowserHost['index']['planSectionCounts']> = host.index.planSectionCounts(browsed);

		expect(groups).toEqual([
			{
				key: 'changes',
				count: 4,
				subtitle: '2 rebuilt · 1 new · 1 supporting object',
				names: ['orders_report', 'orders_clean', 'orders_daily', 'raw__orders_landing']
			},
			{ key: 'warnings', count: 1, subtitle: '1 kind', names: [] }
		]);
		expect(host.index.planTotals(counts, 0).run).toBe(3);
		expect(host.index.planTotals(counts, 0).warnings).toBe(1);
	});

	it('given a changed row when listed then it carries its reason, what happens and its diff', () => {
		const rows: PlanRow[] = host.index.planGroups(browsed)[0].rows;
		const changed: PlanRow = rows[1];

		expect([changed.action, changed.detail, changed.diff?.length, changed.warnings.map((one) => one.message)]).toEqual([
			'rebuild',
			'query changed · replay raw__orders, all retained history',
			2,
			['Replay is bounded.']
		]);
		expect(rows.map((one) => host.rowLink(one))).toEqual([
			'/ui/catalog/orders_report',
			'/ui/catalog/orders_clean',
			'/ui/catalog/orders_daily',
			null
		]);
	});
});
