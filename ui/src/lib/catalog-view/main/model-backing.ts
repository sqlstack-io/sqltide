import { logicalRelationName } from '$lib/domain/main/lookups/logical-relation-name';
import type { Deployment } from '$lib/domain/types';

/** The deployment readers of a relation see, and how many other deployments still keep a copy of it on disk. */
export type ModelBacking = { deploymentId: string; shortId: string; otherCopies: number };

/**
 * Which deployment backs a relation, for a model built virtually. Null when no deployment binds it, as for a
 * model built directly into the live database.
 */
export function modelBacking(deployments: Pick<Deployment, 'deploymentId' | 'activeBindingNames' | 'physicalRelationNames'>[], relationName: string): ModelBacking | null {
	const active: (typeof deployments)[number] | undefined = deployments.findLast((deployment) => deployment.activeBindingNames.includes(relationName));
	if (!active) return null;
	const copies: number = deployments.reduce((count: number, deployment) => count + deployment.physicalRelationNames.filter((name: string) => logicalRelationName(name) === relationName).length, 0);
	return { deploymentId: active.deploymentId, shortId: active.deploymentId.split('_').at(-1) ?? active.deploymentId, otherCopies: Math.max(0, copies - 1) };
}
