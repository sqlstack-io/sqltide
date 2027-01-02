import type { Deployment } from '$lib/domain/types';

/** The deployment readers of a relation see, and how many other deployments still keep a copy of it on disk. */
export type ModelBacking = { deploymentId: string; shortId: string; otherCopies: number };

/** A physical relation's name ends with its deployment's suffix; without it the name is the logical one. */
function logicalNameOf(physicalName: string): string {
	const parts: string[] = physicalName.split('__');
	return parts.length > 2 ? parts.slice(0, -1).join('__') : physicalName;
}

/**
 * Which deployment backs a relation, for a model built virtually. Null when no deployment binds it, as for a
 * model built directly into the live database.
 */
export function modelBacking(deployments: Pick<Deployment, 'deploymentId' | 'activeBindingNames' | 'physicalRelationNames'>[], relationName: string): ModelBacking | null {
	const active: (typeof deployments)[number] | undefined = deployments.findLast((deployment) => deployment.activeBindingNames.includes(relationName));
	if (!active) return null;
	const copies: number = deployments.reduce((count: number, deployment) => count + deployment.physicalRelationNames.filter((name: string) => logicalNameOf(name) === relationName).length, 0);
	return { deploymentId: active.deploymentId, shortId: active.deploymentId.split('_').at(-1) ?? active.deploymentId, otherCopies: Math.max(0, copies - 1) };
}
