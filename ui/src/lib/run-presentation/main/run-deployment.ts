import type { Deployment } from '$lib/domain/types';
import { deploymentStateTone } from '$lib/status/constants';
import { deploymentLabel } from '$lib/status/main/deployment-label';

export type RunDeployment = {
	deploymentId: string;
	/** The deployment's state now, when the warehouse still lists it. */
	state: { label: string; tone: string } | null;
	/** What a reader of the run needs to know about a deployment in this state. */
	note: string | null;
};

/**
 * The deployment a run staged, as its run page names it: the ID, the state the deployment is in now, and,
 * while it is only staged, that readers do not see it yet. Null for a run that staged none.
 */
export function runDeployment(deploymentId: string | null, deployments: Deployment[]): RunDeployment | null {
	if (deploymentId === null) return null;
	const deployment: Deployment | undefined = deployments.find((item: Deployment) => item.deploymentId === deploymentId);
	if (deployment === undefined) return { deploymentId, state: null, note: null };
	return {
		deploymentId,
		state: { label: deploymentLabel(deployment), tone: deploymentStateTone[deployment.state] ?? 'var(--sb-text-faint)' },
		note: deployment.state === 'staged' ? 'Readers see it after it is promoted' : null
	};
}
