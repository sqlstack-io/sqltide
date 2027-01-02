import { PLAN_KIND_CHIPS } from '$lib/plan-view/constants';
import { summarizePlan } from '$lib/plan-view/_helpers/plan-presentation';
import { sharedReplay } from '$lib/planning/main/shared-replay';
import type { PlanChip, PlanSummary } from '$lib/plan-view/types';
import type { Plan } from '$lib/planning/types';

/**
 * A build's plan in two chips for the Plan page's toolbar: the kind of build, and how much every model replays.
 * `startTime` is the `--start-time` the command gives. A plan that changes nothing has no chips, and the replay
 * chip is left out when the models replay differently and no start time was given, since each row then says its own.
 */
export function planChips(plan: Plan, startTime: string | null): PlanChip[] {
	const summary: PlanSummary = summarizePlan(plan);
	if (summary.plannedModelNames.length === 0 && summary.sourceRecreations.length === 0) return [];
	const kind: PlanChip = { key: 'kind', ...PLAN_KIND_CHIPS[plan.mode] };
	// `replay <name>, <how much>`, as `sqt plan` says it once for the models that share it.
	const shared: string | null = sharedReplay(plan);
	const comma: number = shared === null ? -1 : shared.indexOf(', ');
	const extent: string | null = shared !== null && comma >= 0 ? shared.slice(comma + 2) : startTime === null ? null : `from ${startTime}`;
	if (extent === null) return [kind];
	const title: string = shared === null ? `--start-time ${startTime}` : `Replays ${shared.slice('replay '.length)}`;
	return [kind, { key: 'replay', text: extent[0].toUpperCase() + extent.slice(1), title }];
}
