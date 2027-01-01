import type { Project, Source } from '$lib/domain/types';
import type { Plan, PlanSqlChangeStatus, ReplayWindow } from '$lib/planning/types';

export type PlanSummary = {
	readonly planEntries: Plan['entries'];
	readonly plannedModelNames: string[];
	readonly plannedRelationNames: string[];
	readonly hasDirectPhase: boolean;
	readonly rowsToReplay: number | null;
	readonly selectedCount: number;
	readonly changedCount: number;
	readonly sourceDriftCount: number;
	readonly downstreamCount: number;
	readonly missingUpstreamCount: number;
	readonly riskyOwnership: Plan['entries'][number]['ownership'];
	readonly sourceRecreations: Plan['sourceRecreations'];
	readonly plannerWarnings: Plan['warnings'];
};

export type PlanViewFacade = {
	replayStartToken(replayWindow: ReplayWindow): string | null;
	summary(plan: Plan | null): PlanSummary;
	boundaryColumns(root: Plan['replayRoots'][number]): string | null;
	reasonBadge(reason: Plan['entries'][number]['reason']): string;
	rootSources(project: Project, modelNames: string[]): Source[];
	formatCompact(value: number): string;
	sqlChangeLabel: Readonly<Record<PlanSqlChangeStatus, string>>;
	sqlChangeColour: Readonly<Record<PlanSqlChangeStatus, string>>;
	ownershipLabel: Readonly<Record<string, string>>;
};
