import type { SelectionState } from '@sqlstack/dagnet-ui/selection/state.svelte';
import type { Audit, SqlTest } from '$lib/domain/types';

export type AuditScheduleState =
	| 'disabled'
	| 'idle'
	| 'due'
	| 'scheduled'
	| 'warming_up'
	| 'not_materialized'
	| 'running'
	| 'blocked'
	| 'backing_off';

export type AuditScheduleItem = {
	name: string;
	state: AuditScheduleState;
	scheduledFor: string | null;
	eligibleAt: string | null;
	anchor: string | null;
	cadenceSeconds: number | null;
	warmupSeconds: number;
	lastStatus: string;
	referencedModels: string[];
	missingRelations: string[];
	blockedReason?: 'failed_build';
};

export type AuditSchedulerHealth = {
	state: AuditScheduleState;
	consecutiveErrors: number;
	latestError: string | null;
	backoffSeconds: number;
	nextTickSeconds: number;
	lastSuccessfulTick: string | null;
	/** Since when the scheduler has been working, backing off, blocked or off; absent from a server that does not report it. */
	since?: string | null;
	runningAuditCount: number;
};

export type AuditSchedulerPayload = {
	enabled: boolean;
	state: AuditScheduleState;
	warehouseNow: string | null;
	dueCount: number;
	audits: AuditScheduleItem[];
	health: AuditSchedulerHealth;
};

export type AuditSchedulerState = {
	readonly payload: AuditSchedulerPayload | null;
	readonly error: string | null;
	readonly loading: boolean;
	start(): () => void;
};

export type AuditSchedulerPollingResource = {
	start(): () => void;
	stop(): void;
};

export type CheckResultFilter = 'all' | 'failing' | 'passing';

/** The Quality toolbar's filters and the checks they leave. `models` and `results` count the open tab's checks. */
export type CheckFilter = {
	readonly selection: SelectionState;
	query: string;
	result: CheckResultFilter;
	attached: string[];
	readonly audits: Audit[];
	readonly tests: SqlTest[];
	readonly models: { value: string; count: number }[];
	readonly results: { value: CheckResultFilter; label: string; count?: number }[];
	/** The recorded results have been read, so passing and failing can be counted. */
	readonly resultsArrived: boolean;
};
