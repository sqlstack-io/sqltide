// The words and colours for every status the UI shows, so one state reads the same on every page.
import type { ModelStatus } from '$lib/domain/types';
import type { WarehouseHealthStatus } from '$lib/warehouse-health/types';

export type StatusTone = string;

const SUCCESS = 'var(--sb-success)';
const WARNING = 'var(--sb-warning)';
const ERROR = 'var(--sb-error)';
const ACTIVE = 'var(--sb-secondary)';
const NEUTRAL = 'var(--sb-text-faint)';

/** A run's status, as the runs list, a run page and its timeline show it. */
export const runStatusLabel: Record<string, string> = {
	running: 'Running',
	succeeded: 'Succeeded',
	failed: 'Failed',
	cancelled: 'Cancelled',
	cancelling: 'Cancelling',
	cancellation_failed: 'Cancel failed',
	unresponsive: 'Unresponsive',
	presumed_failed: 'Presumed failed'
};

export const runStatusTone: Record<string, StatusTone> = {
	running: ACTIVE,
	succeeded: SUCCESS,
	failed: ERROR,
	cancelled: WARNING,
	cancelling: WARNING,
	cancellation_failed: ERROR,
	unresponsive: WARNING,
	presumed_failed: WARNING
};

/** An audit's or test's latest result. */
export type CheckResult = 'passed' | 'failed' | 'warning' | 'warming_up' | 'not_run';

export const checkResultLabel: Record<CheckResult, string> = {
	passed: 'Passed',
	failed: 'Failed',
	warning: 'Warning',
	warming_up: 'Warming up',
	not_run: 'Not run'
};

export const checkResultTone: Record<CheckResult, StatusTone> = {
	passed: SUCCESS,
	failed: ERROR,
	warning: WARNING,
	warming_up: WARNING,
	not_run: NEUTRAL
};

export const warehouseHealthLabel: Record<WarehouseHealthStatus, string> = {
	healthy: 'Healthy',
	warning: 'Warning',
	critical: 'Critical',
	unknown: 'Unknown'
};

/** A run status the map does not know, such as one a newer server sends, in sentence case. */
export const fallbackLabel = (status: string) => {
	const words = status.replace(/_/g, ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
};

export const runLabel = (status: string) => runStatusLabel[status] ?? fallbackLabel(status);
export const runTone = (status: string) => runStatusTone[status] ?? WARNING;

/** A model's freshness, with what each state means as its tooltip. */
export const modelStatusLabel: Record<ModelStatus, string> = {
	fresh: 'Fresh',
	lagging: 'Lagging',
	stalled: 'Stalled',
	drift: 'Drift',
	unknown: '—',
	source: 'Source'
};

export const modelStatusTone: Record<ModelStatus, StatusTone> = {
	fresh: SUCCESS,
	lagging: WARNING,
	stalled: ERROR,
	drift: 'var(--sb-stale)',
	unknown: NEUTRAL,
	source: NEUTRAL
};

export const modelStatusHelp: Record<ModelStatus, string> = {
	fresh: 'Keeping up with its source',
	lagging: 'Behind its source but still moving',
	stalled: 'No new rows for an extended period',
	drift: 'Definition changed since the last applied build; a rebuild is needed',
	unknown: 'No freshness policy',
	source: 'Stream source'
};

/** Audits as SQLBuild counts them: how many pass, of how many there are. */
export const auditsPassing = (counts: { passing: number; total: number }) =>
	`${counts.passing} passing of ${counts.total}`;

/** A deployment's state in the deployments list and on its page. */
export const deploymentStateLabel: Record<string, string> = {
	active: 'Live',
	staged: 'Staged',
	superseded: 'Superseded',
	incomplete: 'Incomplete',
	metadata_missing: 'Metadata missing',
	physical_missing: 'Tables missing'
};

export const deploymentStateTone: Record<string, StatusTone> = {
	active: ACTIVE,
	staged: WARNING,
	superseded: NEUTRAL,
	incomplete: ERROR,
	metadata_missing: ERROR,
	physical_missing: ERROR
};

/** A sensor's status and its ticks' results. */
export const sensorStatusLabel: Record<string, string> = {
	running: 'Running',
	stopped: 'Stopped'
};

export const tickStatusLabel: Record<string, string> = {
	succeeded: 'Succeeded',
	skipped: 'Skipped',
	failed: 'Failed',
	dead_lettered: 'Dead-lettered',
	started: 'Started'
};

export const tickLabel = (status: string) => tickStatusLabel[status] ?? fallbackLabel(status);
