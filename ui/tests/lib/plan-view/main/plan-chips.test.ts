import { describe, expect, it } from 'vitest';

import { planChips } from '$lib/plan-view/main/plan-chips';
import type { PlanChip } from '$lib/plan-view/types';
import type { Plan, PlanChangeRow } from '$lib/planning/types';

function row(name: string, action: string): PlanChangeRow {
	return { name, action, reason: null, warning: null, diffs: [] };
}

function planWith(mode: Plan['mode'], parts: Partial<Plan['changes']>): Plan {
	const changes: Plan['changes'] = { create: [], rebuild: [], supporting: [], ...parts };
	const modelNames: string[] = [...changes.create, ...changes.rebuild].map((changed) => changed.name);
	return { mode, changes, phases: [{ mode: mode === 'direct' ? 'direct' : 'virtual', modelNames }], entries: [], replayRoots: [], sourceRecreations: [] } as unknown as Plan;
}

const texts = (chips: PlanChip[]): string[] => chips.map((chip) => `${chip.key}: ${chip.text}`);

describe('the chips that say what kind of build a plan is and how much it replays', () => {
	it('given every model replays all retained history when read then the kind and the range are each one chip, and hovering the range names what is replayed', () => {
		const replay: string = 'replay orders, all retained history';
		const chips: PlanChip[] = planChips(planWith('virtual', { rebuild: [row('order_facts', replay), row('order_kpis', replay)] }), null);

		expect(texts(chips)).toEqual(['kind: Virtual', 'replay: All retained history']);
		expect(chips[1].title).toBe('Replays orders, all retained history');
	});

	it('given every model replays from one time when read then the range is the time the plan states, to the millisecond', () => {
		const replay: string = 'replay orders_stream, from 2027-01-01 19:00:00.271';
		const chips: PlanChip[] = planChips(planWith('virtual', { rebuild: [row('orders', replay)] }), '2027-01-01T19:00:00.271Z');

		expect(texts(chips)).toEqual(['kind: Virtual', 'replay: From 2027-01-01 19:00:00.271']);
	});

	it('given a source that keeps less than a bounded replay asks for when read then the range says what is lost', () => {
		const replay: string = 'replay orders_stream, the last 2h only; older rows are not kept';
		const chips: PlanChip[] = planChips(planWith('direct', { rebuild: [row('orders', replay)] }), null);

		expect(texts(chips)).toEqual(['kind: Direct', 'replay: The last 2h only; older rows are not kept']);
	});

	it('given models that replay differently and no start time when read then only the kind is a chip', () => {
		const chips: PlanChip[] = planChips(planWith('mixed', { create: [row('refunds', 'replay refunds_stream, all retained history')], rebuild: [row('orders', 'replay orders_stream, the last 2h, keeping older rows')] }), null);

		expect(texts(chips)).toEqual(['kind: Mixed']);
	});

	it('given models that replay differently and a start time when read then the range is the time as typed', () => {
		const chips: PlanChip[] = planChips(planWith('virtual', { create: [row('refunds', 'replay refunds_stream, from 2027-01-01 19:00:00.000')], rebuild: [row('orders', 'replay orders_stream, all retained history')] }), '2027-01-01T19:00:00Z');

		expect(texts(chips)).toEqual(['kind: Virtual', 'replay: From 2027-01-01T19:00:00Z']);
		expect(chips[1].title).toBe('--start-time 2027-01-01T19:00:00Z');
	});

	it('given a plan that changes nothing when read then there are no chips', () => {
		expect(planChips(planWith('virtual', {}), '2027-01-01T19:00:00Z')).toEqual([]);
	});
});
