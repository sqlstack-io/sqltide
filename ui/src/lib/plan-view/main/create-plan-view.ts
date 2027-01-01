import { OWNERSHIP_LABEL } from '$lib/domain/constants';
import { formatCompact } from '$lib/formatting/main/format-compact';
import { rootSourcesFor } from '$lib/domain/main/planning/root-sources-for';
import { replayStartToken } from '$lib/planning/main/replay-start-token';
import {
	planBoundaryColumns,
	planReasonBadge,
	summarizePlan
} from '$lib/plan-view/_helpers/plan-presentation';
import type { PlanViewFacade } from '$lib/plan-view/types';

export function createPlanView(): PlanViewFacade {
	return {
		replayStartToken,
		summary: summarizePlan,
		boundaryColumns: planBoundaryColumns,
		reasonBadge: planReasonBadge,
		rootSources: rootSourcesFor,
		formatCompact,
		sqlChangeLabel: {
			first_baseline: 'first build',
			query_changed: 'SQL changed',
			no_query_change: 'no SQL change',
			baseline_unavailable: 'baseline unavailable'
		},
		sqlChangeColour: {
			first_baseline: 'var(--primary)',
			query_changed: 'var(--sb-warning)',
			no_query_change: 'var(--sb-text-faint)',
			baseline_unavailable: 'var(--sb-warning)'
		},
		ownershipLabel: OWNERSHIP_LABEL
	};
}
