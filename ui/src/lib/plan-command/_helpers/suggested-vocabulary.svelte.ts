import type { Resource } from '@sqlstack/ui-kit/list/resource';
import type { SelectionVocabulary } from '@sqlstack/dagnet-ui/selection/types';
import { createPlanResource } from '$lib/plan-command/_helpers/create-plan-resource.svelte';
import type { PlanList } from '$lib/plan-command/types';
import { readSelectionVocabulary } from '$lib/selection/main/read-selection-vocabulary';

type Counted = { value: string; count: number }[];
type Listed = { snapshotId: string | null } & Record<PlanList, Counted>;
type Suggested = Listed & { tags: Counted; jobs: Counted; jobGroups: Counted };

/**
 * The pipelines and model kinds the command line suggests after `pipeline:` and `kind:`, with how many models
 * each names, read again when the project's version changes. `pending` is true until the first read settles.
 */
export function suggestedVocabulary(versionKey: () => string | null): { readonly value: Suggested | null; readonly pending: boolean } {
	const vocabulary: Resource<SelectionVocabulary | null> = createPlanResource(() => (versionKey() === null ? Promise.resolve(null) : readSelectionVocabulary()));
	const value: Suggested | null = $derived.by(() => {
		const listed: Listed | null | undefined = vocabulary.data as unknown as Listed | null | undefined;
		return listed ? { snapshotId: listed.snapshotId, tags: [], pipelines: listed.pipelines, kinds: listed.kinds, jobs: [], jobGroups: [] } : null;
	});
	return {
		get value() {
			return value;
		},
		get pending() {
			return vocabulary.data === undefined && !vocabulary.error;
		}
	};
}
