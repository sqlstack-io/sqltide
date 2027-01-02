import { deploymentStateLabel } from '../constants';
import { sentenceCase } from '../_helpers/sentence-case';

/**
 * A deployment's state, as the deployments list and a deployment's page show it. The warehouse reports a deployment
 * whose record names no tables at all, such as an empty build, in the same state as one with tables missing; with
 * nothing missing, "Tables missing" would be untrue, so that case has its own words.
 */
export function deploymentLabel(deployment: { state: string; missingRelationNames: string[] }): string {
	if (deployment.state === 'physical_missing' && deployment.missingRelationNames.length === 0) return 'No tables recorded';
	return deploymentStateLabel[deployment.state] ?? sentenceCase(deployment.state);
}
