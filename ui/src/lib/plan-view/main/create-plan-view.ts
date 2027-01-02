import { OWNERSHIP_LABEL } from '$lib/domain/constants';
import { formatCompact } from '$lib/formatting/main/format-compact';
import {
	planBoundaryColumns,
	summarizePlan
} from '$lib/plan-view/_helpers/plan-presentation';
import type { PlanViewFacade } from '$lib/plan-view/types';

export function createPlanView(): PlanViewFacade {
	return {
		summary: summarizePlan,
		boundaryColumns: planBoundaryColumns,
		formatCompact,
		ownershipLabel: OWNERSHIP_LABEL
	};
}
