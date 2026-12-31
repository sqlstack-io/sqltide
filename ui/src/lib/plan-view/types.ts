import type { RunRecord } from '$lib/api/types';
import type { Project, Source } from '$lib/domain/types';
import type { Plan, PlanSqlChangeStatus, ReplayWindow, Selector } from '$lib/planning/types';

export type PlanStatus = 'error' | 'loading' | 'ready' | 'empty';

export type PlanStatusInput = {
	readonly planError: string | null;
	readonly planLoading: boolean;
	readonly plan: Plan | null;
};

export type BuildCommandParts = {
	readonly allModels?: boolean;
	readonly mixed?: boolean;
	readonly selectors: Selector[];
	readonly exclude: string[];
	readonly changed: boolean;
	readonly includeMissingUpstream: boolean;
	readonly replayWindow: ReplayWindow;
	readonly acceptedConfirmations: string[];
	readonly plan: Plan | null;
	readonly planLoading: boolean;
};

export type ParsedPlanLocation = {
	readonly selectors: Selector[];
	/** `--exclude` tokens; empty without a selection. */
	readonly exclude: string[];
	readonly changed: boolean;
	readonly includeMissingUpstream: boolean;
	readonly replayWindow: ReplayWindow;
	readonly deploymentId: string | null;
};

export type ParsedPlanCommand = {
	readonly allModels: boolean;
	readonly mixed: boolean;
	readonly selectors: Selector[];
	readonly exclude: string[];
	readonly changed: boolean;
	readonly includeMissingUpstream: boolean;
	readonly replayWindow: ReplayWindow;
	readonly deploymentId: string | null;
};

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

export type PlanViewTypes = {
	project: Project;
	source: Source;
	plan: Plan;
	runRecord: RunRecord;
	selector: Selector;
	replayWindow: ReplayWindow;
};

export type PlanViewFacade = {
	readLocation(url: URL): ParsedPlanLocation;
	locationRequestKey(url: URL): string;
	shouldClearReplayStart(url: URL): boolean;
	selectionUrl(
		url: URL,
		selectors: Selector[],
		replayWindow?: ReplayWindow,
		deploymentId?: string | null,
		changed?: boolean,
		includeMissingUpstream?: boolean
	): URL;
	deploymentUrl(url: URL, deploymentId: string): URL;
	replayStartToken(replayWindow: ReplayWindow): string | null;
	parseCommand(command: string): ParsedPlanCommand;
	buildCommand(parts: BuildCommandParts): string;
	status(input: PlanStatusInput): PlanStatus;
	summary(plan: Plan | null): PlanSummary;
	boundaryColumns(root: Plan['replayRoots'][number]): string | null;
	reasonBadge(reason: Plan['entries'][number]['reason']): string;
	rootSources(project: Project, modelNames: string[]): Source[];
	selectorToken(selector: Selector): string;
	formatAgo(value: string | null, now: string): string;
	formatClock(value: string): string;
	formatCompact(value: number): string;
	formatDuration(value: number): string;
	sqlChangeLabel: Readonly<Record<PlanSqlChangeStatus, string>>;
	sqlChangeColour: Readonly<Record<PlanSqlChangeStatus, string>>;
	ownershipLabel: Readonly<Record<string, string>>;
};
