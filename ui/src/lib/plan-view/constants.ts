import type { CommonPlanSection } from '@sqlstack/dagnet-ui/plan';
import type { PlanSectionSpec } from '@sqlstack/dagnet-ui/plan-index';
import type { BuildPlanGroup, BuildPlanSection, PlanChip } from '$lib/plan-view/types';
import type { Plan } from '$lib/planning/types';

/** The plan browser's groups in the order its index lists them. */
export const BUILD_PLAN_GROUPS: [BuildPlanGroup, string][] = [
	['changes', 'Changes'],
	['sources', 'Sources recreated'],
	['warnings', 'Warnings']
];

/** The plan's sections in the order `sqt plan` prints them, each with its heading there. */
export const BUILD_PLAN_SECTION_TITLES: [BuildPlanSection, string][] = [
	['create', 'Create'],
	['rebuild', 'Rebuild'],
	['supporting', 'Supporting objects'],
	['sources', 'Sources']
];

/**
 * Each section's group, its rows in words, and whether they count as models the build runs. A created
 * or rebuilt model counts once; a supporting object and a recreated source are listed, not counted.
 */
export const BUILD_PLAN_SECTIONS: PlanSectionSpec<BuildPlanSection | CommonPlanSection, BuildPlanGroup>[] = [
	{ section: 'create', group: 'changes', changeKind: 'new', linked: true, counts: 'run' },
	{ section: 'rebuild', group: 'changes', changeKind: 'rebuilt', linked: true, counts: 'run' },
	{
		section: 'supporting',
		group: 'changes',
		changeKind: 'supporting objects',
		word: 'supporting objects',
		singular: 'supporting object',
		lists: 'supporting object'
	},
	{ section: 'sources', group: 'sources', lists: 'source' },
	{ section: 'warnings', group: 'warnings' }
];

/** The totals' parts, each the sections it counts and the group it opens. */
export const BUILD_PLAN_PARTS: { key: string; group: BuildPlanGroup; label: string; sections: BuildPlanSection[] }[] = [
	{ key: 'create', group: 'changes', label: 'new', sections: ['create'] },
	{ key: 'rebuild', group: 'changes', label: 'rebuilt', sections: ['rebuild'] }
];

/** Each kind of build as the Plan page's chip names it, with what hovering the chip says. */
export const PLAN_KIND_CHIPS: Record<Plan['mode'], Pick<PlanChip, 'text' | 'title'>> = {
	virtual: { text: 'Virtual', title: 'Stages a deployment. Readers see it after you promote it.' },
	mixed: { text: 'Mixed', title: 'Stages the virtual pipelines first, then rebuilds the direct pipelines in the live database.' },
	direct: { text: 'Direct', title: 'Drops and recreates tables in the live database. Readers see each model as soon as it finishes.' }
};
