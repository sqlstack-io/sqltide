import { describe, expect, it } from 'vitest';

import { browsedBuildPlan } from '$lib/plan-view/main/browsed-build-plan';
import type { BrowsedBuildPlan } from '$lib/plan-view/types';
import type { Plan, PlanChangeRow } from '$lib/planning/types';

const RECREATION: Plan['sourceRecreations'][number] = {
	sourceName: 'orders',
	relationName: 'kafka__orders',
	landingViewName: 'mv__orders',
	landingRelationName: 'raw__orders',
	stagedRelationName: '_sqltide_next__kafka__orders',
	consumerGroup: 'sqltide_orders_analytics',
	driftedSettings: ['kafka_max_block_size'],
	message: 'kafka__orders and mv__orders are recreated with the declared settings.',
	selectedPipeline: 'order_events',
	otherReaderPipelines: ['order_audit']
};

function row(name: string, action: string, rest: Partial<PlanChangeRow> = {}): PlanChangeRow {
	return { name, action, reason: null, warning: null, diffs: [], ...rest };
}

function planWith(parts: Partial<Plan['changes']>, rest: Partial<Plan> = {}): Plan {
	return {
		changes: { create: [], rebuild: [], supporting: [], ...parts },
		warnings: [],
		sourceRecreations: [],
		...rest
	} as unknown as Plan;
}

describe('a build plan as the plan browser reads it', () => {
	it('given created, rebuilt and supporting rows when read then each says what the plan text says', () => {
		const browsed: BrowsedBuildPlan = browsedBuildPlan(
			planWith({
				create: [row('orders_report', 'new, filled from orders_clean')],
				rebuild: [row('orders_clean', 'replay raw__orders, all retained history', { reason: 'query changed' })],
				supporting: [row('raw__orders_landing', 'new table')]
			})
		);

		expect(browsed.rows.create.map((entry) => [entry.name, entry.value, entry.detail])).toEqual([
			['orders_report', 'create', ['new, filled from orders_clean']]
		]);
		expect(browsed.rows.rebuild.map((entry) => [entry.name, entry.value, entry.detail])).toEqual([
			['orders_clean', 'rebuild', ['query changed · replay raw__orders, all retained history']]
		]);
		expect(browsed.rows.supporting.map((entry) => [entry.name, entry.value, entry.detail])).toEqual([
			['raw__orders_landing', 'supporting object', ['new table']]
		]);
	});

	it('given one replay shared by every model when read then rows say only why, and the start time only where it is the one reason', () => {
		const replay: string = 'replay raw__orders, from 2027-01-01 00:00:00.000';
		const browsed: BrowsedBuildPlan = browsedBuildPlan(
			planWith({
				rebuild: [
					row('orders_clean', replay, { reason: 'start time requested; query changed' }),
					row('orders_daily', replay, { reason: 'start time requested' }),
					row('orders_report', replay, { reason: 'view query changed' })
				],
				supporting: [row('raw__orders_landing', replay)]
			})
		);

		expect(browsed.rows.rebuild.map((entry) => [entry.name, entry.detail])).toEqual([
			['orders_clean', ['query changed']],
			['orders_daily', ['start time requested']],
			['orders_report', ['view query changed']]
		]);
		expect(browsed.rows.supporting[0].detail).toEqual([replay]);
	});

	it('given models that replay differently when read then each row keeps its replay and its whole reason', () => {
		const browsed: BrowsedBuildPlan = browsedBuildPlan(
			planWith({
				rebuild: [
					row('orders_clean', 'replay raw__orders, from 2027-01-01 00:00:00.000', { reason: 'start time requested; query changed' }),
					row('orders_daily', 'replay raw__orders, all retained history', { reason: 'query changed' })
				]
			})
		);

		expect(browsed.rows.rebuild.map((entry) => entry.detail)).toEqual([
			['start time requested; query changed · replay raw__orders, from 2027-01-01 00:00:00.000'],
			['query changed · replay raw__orders, all retained history']
		]);
	});

	it('given a diff of another object when read then its name opens the diff', () => {
		const own: PlanChangeRow = row('orders_clean', 'rebuild', { diffs: [{ name: 'orders_clean', lines: ['@@ -1 +1 @@', '-a', '+b', ' c'] }] });
		const others: PlanChangeRow = row('orders_daily', 'rebuild', {
			diffs: [
				{ name: 'mv__orders_daily', lines: ['-a'] },
				{ name: 'tbl__orders_daily', lines: ['+b'] }
			]
		});

		const browsed: BrowsedBuildPlan = browsedBuildPlan(planWith({ rebuild: [own, others, row('orders_summary', 'rebuild')] }));

		expect(browsed.rows.rebuild.map((entry) => entry.diff)).toEqual([
			[
				{ text: '@@ -1 +1 @@', cls: 'hunk' },
				{ text: '-a', cls: 'del' },
				{ text: '+b', cls: 'add' },
				{ text: ' c', cls: '' }
			],
			[
				{ text: 'mv__orders_daily', cls: 'hunk' },
				{ text: '-a', cls: 'del' },
				{ text: 'tbl__orders_daily', cls: 'hunk' },
				{ text: '+b', cls: 'add' }
			],
			null
		]);
	});

	it('given warnings when read then a listed model shows its own and the rest stand alone', () => {
		const browsed: BrowsedBuildPlan = browsedBuildPlan(
			planWith(
				{ rebuild: [row('orders_clean', 'rebuild', { warning: 'The last build recorded no SQL.' })] },
				{
					warnings: [
						{ code: 'bounded_replay', message: 'Replay is bounded.', relatedModel: 'orders_clean' },
						{ code: 'unbuilt_upstream_change', message: 'keeps its published version.', relatedModel: 'orders_kpis' },
						{ code: 'replay_gap', message: 'Sources differ in retention.', relatedModel: null }
					]
				}
			)
		);

		const mine: string[] = (browsed.rows.rebuild[0].warnings ?? []).map((warning) => warning.message);
		expect(mine).toEqual(['Replay is bounded.', 'The last build recorded no SQL.']);
		// The browser lists apart only the warnings no row holds, and tells them by identity.
		expect(browsed.rows.rebuild[0].warnings?.[0]).toBe(browsed.warnings[0]);
		expect(browsed.warnings.slice(1).map((warning) => [warning.message, warning.model_name])).toEqual([
			['orders_kpis keeps its published version.', undefined],
			['Sources differ in retention.', undefined]
		]);
	});

	it('given a recreated source when read then it is a row and its warning is not repeated', () => {
		const warning: Plan['warnings'][number] = { code: 'managed_source_recreated', message: RECREATION.message, relatedModel: null };

		const recreated: BrowsedBuildPlan = browsedBuildPlan(planWith({}, { sourceRecreations: [RECREATION], warnings: [warning] }));
		const older: BrowsedBuildPlan = browsedBuildPlan(planWith({}, { warnings: [warning] }));

		expect(recreated.warnings).toEqual([]);
		expect(recreated.rows.sources.map((entry) => [entry.name, entry.value, entry.detail])).toEqual([
			[
				'orders',
				'recreated',
				[
					'Kafka settings changed: kafka_max_block_size',
					'recreates kafka__orders and mv__orders',
					'keeps raw__orders and its rows',
					'rebuilds pipeline:order_events; order_audit keep reading raw__orders',
					'resumes from the committed offsets of consumer group sqltide_orders_analytics'
				]
			]
		]);
		// A server that sends only the warning still shows it.
		expect(older.warnings.map((one) => one.message)).toEqual([RECREATION.message]);
	});
});
