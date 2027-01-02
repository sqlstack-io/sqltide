import type { PagePlan } from '@sqlstack/dagnet-ui/plan-page/host';
import type { Plan } from '$lib/planning/types';

/** The `sqt` commands the Plan page takes. */
export type PlanVerb = 'build' | 'test' | 'audit';

/** What the Plan page asks permission for. */
export type PlanAction = 'run.adhoc';

/** The vocabulary lists the command line takes selector values from. */
export type PlanList = 'pipelines' | 'kinds';

/** A build's plan as the shared Plan page holds it. */
export type CommandPlan = Plan & PagePlan;

/** What a command asks `sqt dev` for, read from its words. */
export type PlanCommandRequest = {
	readonly verb: PlanVerb;
	readonly allModels: boolean;
	readonly mixed: boolean;
	readonly selectors: string[];
	readonly exclude: string[];
	readonly changed: boolean;
	readonly includeMissingUpstream: boolean;
	readonly startTime: string | null;
	readonly deploymentId: string | null;
};

/** A word of the command the page can't take, and why. */
export type PlanCommandProblem = {
	readonly message: string;
	/** The refused word's place among the command's words after `sqt`; null when the problem names none. */
	readonly word: number | null;
	readonly token: string;
};

/** A test or audit a command would run. */
export type PlanCheckRow = {
	readonly name: string;
	readonly models: string[];
	readonly outcome: 'passed' | 'failed' | 'not_run';
	readonly checkedAt: string | null;
};
