import { protectedPipelinesForBuild as resolveProtectedPipelines } from '$lib/domain/_helpers/protection';
import type { Pipeline, Project } from '$lib/domain/types';

export function protectedPipelinesForBuild(project: Project, selectedModels: readonly string[] | null): Pipeline[] {
	return resolveProtectedPipelines(project, selectedModels);
}
