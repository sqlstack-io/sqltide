import type { Plan } from '$lib/planning/types';

/**
 * The replay every created and rebuilt model shares, such as `replay orders_stream, from 2027-01-01 00:00:00.000`,
 * which `sqt plan` says once in its Rebuild heading. Null when the models differ, so each row keeps its own.
 */
export function sharedReplay(plan: Plan): string | null {
	const actions: Set<string> = new Set([...plan.changes.create, ...plan.changes.rebuild].map((row) => row.action));
	const [only] = actions;
	return actions.size === 1 && only.startsWith('replay ') ? only : null;
}
