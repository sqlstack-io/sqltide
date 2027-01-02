import type { Project } from '$lib/domain/types';
import type { PlanCheckRow, PlanVerb } from '$lib/plan-command/types';

/**
 * The tests or audits a command runs, as `sqt test` and `sqt audit` choose them: those attached to a model it
 * selects, or every one when the command selects and leaves out nothing (`selected` is null).
 */
export function planCheckRows(project: Project, verb: PlanVerb, selected: readonly string[] | null): PlanCheckRow[] {
	const chosen: Set<string> | null = selected && new Set(selected);
	if (verb === 'audit') {
		return project.audits
			.filter((audit) => chosen === null || audit.referencedModels.some((model) => chosen.has(model)))
			.map((audit) => ({
				name: audit.name,
				models: audit.referencedModels,
				outcome: audit.result === null ? 'not_run' : audit.result.passed ? 'passed' : 'failed',
				checkedAt: audit.result?.checkedAt ?? null
			}));
	}
	return project.tests
		.filter((test) => chosen === null || test.targets.some((model) => chosen.has(model)))
		.map((test) => ({
			name: test.name,
			models: test.targets,
			outcome: test.result === null ? 'not_run' : test.result.passed ? 'passed' : 'failed',
			checkedAt: test.result?.checkedAt ?? null
		}));
}
