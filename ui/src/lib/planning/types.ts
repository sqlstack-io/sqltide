import type { ReplayRole } from '$lib/domain/types';

type ReplayBoundaryMode = 'offsets' | 'timestamp' | 'landed_at' | 'cursor';
type OwnershipState = 'direct' | 'unmanaged' | 'conflicted' | 'absent' | 'virtual_environment';
type PlanEntryReason =
	| 'selected'
	| 'changed'
	| 'source_drift'
	| 'downstream_of_selected'
	| 'missing_upstream'
	| 'all_models';
type PlanSqlChange = {
	status: PlanSqlChangeStatus;
	unifiedDiff: string | null;
	warning: string | null;
};
type PlanEntry = {
	modelName: string;
	pipeline: string;
	reason: PlanEntryReason;
	relationNames: string[];
	resourceKinds: ('table' | 'materialized_view' | 'view')[];
	ownership: { relation: string; ownership: OwnershipState }[];
	drivingInput: string | null;
	isReplayRoot: boolean;
	sqlChange: PlanSqlChange | null;
};
type PlanAction = {
	relationName: string;
	action: 'drop' | 'create';
	modelName: string;
	resourceKind: 'table' | 'materialized_view' | 'view';
};
type PlanReplayRoot = {
	modelName: string;
	drivingInputName: string;
	drivingInputRelationName: string;
	boundaryMode: ReplayBoundaryMode;
	replayColumns: Partial<Record<ReplayRole, string>>;
	propagatedModelNames: string[];
	hasAggregateSemantics: boolean;
	rowsToReplay: number | null;
	settings: Record<string, string>;
};
type PlanWarning = { code: string; message: string; relatedModel: string | null };
type PlanSourceRecreation = {
	sourceName: string;
	relationName: string;
	landingViewName: string;
	landingRelationName: string;
	stagedRelationName: string;
	consumerGroup: string;
	driftedSettings: string[];
	message: string;
	selectedPipeline: string | null;
	otherReaderPipelines: string[];
};
type PlanProtection = { pipelineName: string; warning: string; confirmation: string };
/** One row of the plan as `sqt plan` lists it: what is done to `name`, why, and the diffs behind it. */
export type PlanChangeRow = {
	name: string;
	action: string;
	reason: string | null;
	warning: string | null;
	diffs: { name: string; lines: string[] }[];
};
type PlanPrerequisite = {
	name: string;
	type: 'source' | 'model';
	relationNames: string[];
	present: boolean;
	frameworkManaged: boolean;
};
type PlanExecutionMode = 'direct' | 'virtual';
type PlanPhase = {
	mode: PlanExecutionMode;
	effect: 'applied_immediately' | 'staged';
	deploymentId: string | null;
	modelNames: string[];
	contextModelNames: string[];
	relationNames: string[];
	actions: {
		phase: string;
		action: string;
		logicalName: string;
		physicalName: string | null;
	}[];
	startTime: string | null;
};

/** One `--select` selector, as written: a name, `pipeline:`, `model:` or `kind:`, with `+` markers. */
export type Selector = string;
export type PlanSqlChangeStatus =
	| 'first_baseline'
	| 'query_changed'
	| 'no_query_change'
	| 'baseline_unavailable';
export type ReplayWindow = { mode: 'full' } | { mode: 'from'; startTime: string };
export type BuildReview = {
	allModels: boolean;
	mixed: boolean;
	fingerprint: string;
	mixedDeploymentId: string | null;
};
type PlanBase = {
	fingerprint?: string;
	pipelineCount?: number;
	adapter: string;
	database: string;
	userScope: Selector[];
	entries: PlanEntry[];
	prerequisites: PlanPrerequisite[];
	teardown: PlanAction[];
	creation: PlanAction[];
	replayRoots: PlanReplayRoot[];
	warnings: PlanWarning[];
	sourceRecreations: PlanSourceRecreation[];
	/** The rows of `sqt plan`'s Create, Rebuild and Supporting objects sections. */
	changes: { create: PlanChangeRow[]; rebuild: PlanChangeRow[]; supporting: PlanChangeRow[] };
	protections: PlanProtection[];
	replayWindow: ReplayWindow;
	plannedAt: string;
	command: string;
	executionOrder: PlanExecutionMode[];
	phases: PlanPhase[];
	upperBoundary: {
		mode: 'captured_at_execution';
		continuesLive: boolean;
	};
};
export type Plan = PlanBase &
	(
		| { mode: 'direct'; deploymentId: null }
		| { mode: 'virtual' | 'mixed'; deploymentId: string }
	);
