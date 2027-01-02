import { planIndex, type PlanIndex, type PlanRow } from '@sqlstack/dagnet-ui/plan-index';
import type { PlanSection } from '@sqlstack/dagnet-ui/plan';
import {
	BUILD_PLAN_GROUPS,
	BUILD_PLAN_PARTS,
	BUILD_PLAN_SECTION_TITLES,
	BUILD_PLAN_SECTIONS
} from '$lib/plan-view/constants';
import type {
	BrowsedBuildPlan,
	BuildPlanBrowserHost,
	BuildPlanEntry,
	BuildPlanGroup,
	BuildPlanSection
} from '$lib/plan-view/types';

/**
 * SQLTide's side of the shared plan browser: its sections and groups, a changed row with the diff it
 * opens, and a model's link to the catalog. `to` builds the app's links.
 */
export function buildPlanBrowserHost(to: (path: string) => string): BuildPlanBrowserHost {
	const index: PlanIndex<BuildPlanSection, BuildPlanGroup, BrowsedBuildPlan, BuildPlanEntry> = planIndex<
		BuildPlanSection,
		BuildPlanGroup,
		BrowsedBuildPlan,
		BuildPlanEntry
	>({
		groups: BUILD_PLAN_GROUPS,
		sections: BUILD_PLAN_SECTIONS,
		planSections: (plan: BrowsedBuildPlan): PlanSection<BuildPlanSection, BuildPlanEntry>[] =>
			BUILD_PLAN_SECTION_TITLES.filter(([section]) => plan.rows[section].length > 0).map(([section, title]) => ({
				title,
				section,
				entries: plan.rows[section],
				changed: section !== 'sources'
			})),
		changes: {
			group: 'changes',
			row: (entry: BuildPlanEntry, _kind: string | undefined, linked: boolean): PlanRow => ({
				name: entry.name,
				action: entry.value,
				detail: entry.detail[0] ?? '',
				notes: entry.detail.slice(1),
				diff: entry.diff,
				diffOf: entry.diff ? 'query' : null,
				warnings: entry.warnings ?? [],
				linked,
				fetch: null
			})
		},
		parts: BUILD_PLAN_PARTS
	});
	return {
		binary: 'sqt',
		to,
		index,
		// The browser holds the whole plan, so it filters rows itself and reads no pages.
		withoutRows: (plan: BrowsedBuildPlan): BrowsedBuildPlan => plan,
		mergePage: (plan: BrowsedBuildPlan): BrowsedBuildPlan => plan,
		rowLink: (row: PlanRow): string | null => (row.linked ? to(`/catalog/${encodeURIComponent(row.name)}`) : null)
	};
}
