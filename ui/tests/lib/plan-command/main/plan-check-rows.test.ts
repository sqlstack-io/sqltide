import { describe, expect, it } from 'vitest';
import type { Project } from '$lib/domain/types';
import { planCheckRows } from '$lib/plan-command/main/plan-check-rows';

const project = {
	audits: [
		{ name: 'orders_not_null', referencedModels: ['orders'], result: { passed: false, checkedAt: '2027-01-01 10:00:00.000' } },
		{ name: 'customers_unique', referencedModels: ['customers'], result: null },
		{ name: 'orders_match_customers', referencedModels: ['customers', 'orders'], result: { passed: true, checkedAt: '2027-01-01 09:00:00.000' } }
	],
	tests: [
		{ name: 'order_totals_add_up', targets: ['order_totals'], result: null },
		{ name: 'orders_chain', targets: ['orders', 'order_totals'], result: { passed: true, checkedAt: '2027-01-01 08:00:00.000' } }
	]
} as unknown as Project;

describe('planCheckRows', () => {
	it('given an audit command when listing then it lists the audits that read a selected model', () => {
		expect(planCheckRows(project, 'audit', ['orders'])).toEqual([
			{ name: 'orders_not_null', models: ['orders'], outcome: 'failed', checkedAt: '2027-01-01 10:00:00.000' },
			{ name: 'orders_match_customers', models: ['customers', 'orders'], outcome: 'passed', checkedAt: '2027-01-01 09:00:00.000' }
		]);
	});

	it('given a test command when listing then it lists the tests with a selected target', () => {
		expect(planCheckRows(project, 'test', ['order_totals']).map((row) => [row.name, row.outcome])).toEqual([
			['order_totals_add_up', 'not_run'],
			['orders_chain', 'passed']
		]);
	});

	it('given a command that selects nothing when listing then every check is listed, a test of a macro included', () => {
		const withMacroTest: Project = { ...project, tests: [...project.tests, { name: 'rates_are_safe', targets: ['macro rates_are_safe'], result: null }] } as unknown as Project;
		expect(planCheckRows(withMacroTest, 'test', null).map((row) => row.name)).toEqual(['order_totals_add_up', 'orders_chain', 'rates_are_safe']);
	});

	it('given a selection no check reads when listing then nothing is listed', () => {
		expect(planCheckRows(project, 'audit', ['order_report'])).toEqual([]);
	});
});
