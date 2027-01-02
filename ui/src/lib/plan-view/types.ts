import type { CommonPlanSection, PlanEntry as BrowsedEntry, PlanSummary as BrowsedSummary } from '@sqlstack/dagnet-ui/plan';
import type { BrowsedPage, PlanBrowserHost } from '@sqlstack/dagnet-ui/plan-browser';
import type { DiffLine } from '@sqlstack/dagnet-ui/plan-index';
import type { Plan } from '$lib/planning/types';

export type PlanSummary = {
	readonly plannedModelNames: string[];
	readonly hasDirectPhase: boolean;
	readonly rowsToReplay: number | null;
	readonly riskyOwnership: Plan['entries'][number]['ownership'];
	readonly sourceRecreations: Plan['sourceRecreations'];
};

/** A fact of a build's plan as a chip in the Plan page's toolbar; `title` is what hovering it says. */
export type PlanChip = { readonly key: 'kind' | 'replay'; readonly text: string; readonly title: string };

export type PlanViewFacade = {
	summary(plan: Plan | null): PlanSummary;
	boundaryColumns(root: Plan['replayRoots'][number]): string | null;
	formatCompact(value: number): string;
	ownershipLabel: Readonly<Record<string, string>>;
};

/** The sections of a build's plan the shared plan browser lists, as `sqt plan` names them. */
export type BuildPlanSection = 'create' | 'rebuild' | 'supporting' | 'sources';

/** The groups the browser's index shows those sections in. */
export type BuildPlanGroup = 'changes' | 'sources' | 'warnings';

/** One row the browser lists, with the diff it opens. */
export type BuildPlanEntry = BrowsedEntry & { diff: DiffLine[] | null };

/** A build's plan as the shared plan browser reads it. */
export type BrowsedBuildPlan = BrowsedSummary<BuildPlanSection | CommonPlanSection> & {
	rows: Record<BuildPlanSection, BuildPlanEntry[]>;
};

/** What the shared plan browser takes of SQLTide. */
export type BuildPlanBrowserHost = PlanBrowserHost<
	BuildPlanSection,
	BuildPlanGroup,
	BrowsedBuildPlan,
	BuildPlanEntry,
	never,
	BrowsedPage
>;
