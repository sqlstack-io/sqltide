import type { Pipeline, Project } from '$lib/domain/types';

/**
 * Protected pipelines touched by the same downstream closure as `sqt build`, from the models the
 * selection names as the server reads it; `null` when nothing is selected, which builds every model.
 */
export function protectedPipelinesForBuild(project: Project, selectedModels: readonly string[] | null): Pipeline[] {
	const executionModels = new Set<string>(selectedModels ?? project.models.map((model) => model.name));

	let changed = true;
	while (changed) {
		changed = false;
		for (const model of project.models) {
			if (
				!executionModels.has(model.name) &&
				model.refs.some((ref) => !ref.isSource && executionModels.has(ref.name))
			) {
				executionModels.add(model.name);
				changed = true;
			}
		}
	}

	return project.pipelines.filter(
		(pipeline) =>
			pipeline.protection !== null && pipeline.models.some((model) => executionModels.has(model))
	);
}
