import { describe, expect, it } from 'vitest';

import type { Source } from '$lib/domain/types';
import { replayFacts } from '$lib/plan-view/main/replay-facts';
import type { ReplayFacts } from '$lib/plan-view/types';
import type { Plan, PlanChangeRow } from '$lib/planning/types';

const CAPTURED = '2027-01-02T00:00:00Z';

function row(name: string, action: string): PlanChangeRow {
	return { name, action, reason: null, warning: null, diffs: [] };
}

function planWith(parts: Partial<Plan['changes']>): Plan {
	return { changes: { create: [], rebuild: [], supporting: [], ...parts } } as unknown as Plan;
}

function source(name: string, oldestEventAt: string): Source {
	return { name, live: { oldestEventAt } } as unknown as Source;
}

describe('the line above a plan that says what is replayed', () => {
	it('given every model replays the same source from one time when read then the source is named once and the retention is said to the millisecond', () => {
		const replay: string = 'replay orders_stream, from 2027-01-01 19:00:00.000';
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('orders', replay), row('order_facts', replay)] }), [source('orders_stream', '2026-12-31T18:00:00.271Z')], CAPTURED);

		expect(facts).toEqual({
			replays: 'source orders_stream from 2027-01-01 19:00:00.000',
			retains: 'It retains 1d 6h, since 2026-12-31 18:00:00.271 UTC'
		});
	});

	it('given every model replays from a model when read then the sentences keep their shape and say which is the model and which the source', () => {
		const replay: string = 'replay orders, all retained history';
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('order_facts', replay)] }), [source('orders_stream', '2026-12-31T18:00:00Z')], CAPTURED);

		expect(facts).toEqual({ replays: 'model orders, all retained history', retains: 'Source orders_stream retains 1d 6h, since 2026-12-31 18:00:00.000 UTC' });
	});

	it('given a source replayed whole when read then it is named once and the amount keeps its comma', () => {
		const replay: string = 'replay orders_stream, all retained history';
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('orders', replay)] }), [source('orders_stream', '2026-12-31T18:00:00Z')], CAPTURED);

		expect(facts).toEqual({ replays: 'source orders_stream, all retained history', retains: 'It retains 1d 6h, since 2026-12-31 18:00:00.000 UTC' });
	});

	it('given one of two sources replayed when read then the retention still speaks of both', () => {
		const replay: string = 'replay orders_stream, from 2027-01-01 19:00:00.000';
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('orders', replay)] }), [source('orders_stream', '2027-01-01T12:00:00Z'), source('refunds_stream', '2026-12-30T00:00:00Z')], CAPTURED);

		expect(facts).toEqual({ replays: 'source orders_stream from 2027-01-01 19:00:00.000', retains: 'The 2 sources retain up to 3d, since 2026-12-30 00:00:00.000 UTC' });
	});

	it('given models that replay differently when read then only the retention is said, from the source that reaches back furthest', () => {
		const facts: ReplayFacts = replayFacts(
			planWith({ create: [row('refunds', 'replay refunds_stream, all retained history')], rebuild: [row('orders', 'replay orders_stream, the last 2h only; older rows are not kept')] }),
			[source('orders_stream', '2027-01-01T12:00:00Z'), source('refunds_stream', '2026-12-30T00:00:00Z')],
			CAPTURED
		);

		expect(facts).toEqual({ replays: null, retains: 'The 2 sources retain up to 3d, since 2026-12-30 00:00:00.000 UTC' });
	});

	it('given a source that holds no rows yet when read then nothing is said of retention', () => {
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('orders', 'replay orders_stream, all retained history')] }), [source('orders_stream', '')], CAPTURED);

		expect(facts).toEqual({ replays: 'source orders_stream, all retained history', retains: null });
	});

	it('given rows that are not replays when read then no replay is said', () => {
		const facts: ReplayFacts = replayFacts(planWith({ rebuild: [row('orders', 'drop and recreate')] }), [], CAPTURED);

		expect(facts).toEqual({ replays: null, retains: null });
	});
});
