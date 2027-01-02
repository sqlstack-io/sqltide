import { describe, expect, it } from 'vitest';

import { summarizePlan } from '$lib/plan-view/_helpers/plan-presentation';
import type { PlanSummary } from '$lib/plan-view/types';
import type { Plan } from '$lib/planning/types';

function planWith(replayRoots: { rowsToReplay: number | null }[], entries: unknown[]): Plan {
	return { mode: 'direct', deploymentId: null, entries, phases: [], replayRoots, sourceRecreations: [], warnings: [] } as unknown as Plan;
}

describe('plan summary', () => {
	it('given one replay root without a count when summarized then the rows to replay are unknown', () => {
		expect(summarizePlan(planWith([{ rowsToReplay: 40 }, { rowsToReplay: null }], [])).rowsToReplay).toBeNull();
		expect(summarizePlan(planWith([{ rowsToReplay: 40 }, { rowsToReplay: 2 }], [])).rowsToReplay).toBe(42);
	});

	it('given relations of mixed ownership when summarized then only those the build does not own are hazards', () => {
		const summary: PlanSummary = summarizePlan(
			planWith(
				[],
				[
					{
						modelName: 'orders_clean',
						ownership: [
							{ relation: 'tbl__orders_clean', ownership: 'direct' },
							{ relation: 'mv__orders_clean', ownership: 'unmanaged' },
							{ relation: 'tbl__orders_daily', ownership: 'absent' }
						]
					}
				]
			)
		);

		expect(summary.riskyOwnership).toEqual([{ relation: 'mv__orders_clean', ownership: 'unmanaged' }]);
	});

	it('given no plan when summarized then nothing is planned', () => {
		const summary: PlanSummary = summarizePlan(null);

		expect([summary.plannedModelNames, summary.sourceRecreations, summary.hasDirectPhase]).toEqual([[], [], false]);
	});
});
