import { OWNERSHIP_LABEL } from '$lib/domain/constants';
import { formatCompact } from '$lib/formatting/main/format-compact';
import { rootSourcesFor } from '$lib/domain/main/planning/root-sources-for';
import { replayStartToken } from '$lib/planning/main/replay-start-token';
import {
	planBoundaryColumns,
	summarizePlan
} from '$lib/plan-view/_helpers/plan-presentation';
import type { PlanViewFacade } from '$lib/plan-view/types';

export function createPlanView(): PlanViewFacade {
	return {
		replayStartToken,
		summary: summarizePlan,
		boundaryColumns: planBoundaryColumns,
		rootSources: rootSourcesFor,
		formatCompact,
		ownershipLabel: OWNERSHIP_LABEL
	};
}
