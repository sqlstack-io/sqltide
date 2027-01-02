import { describe, expect, it } from 'vitest';

import type { Deployment } from '$lib/domain/types';
import { runDeployment } from '$lib/run-presentation/main/run-deployment';

interface RunDeploymentTestCase {
	readonly description: string;
	readonly deploymentId: string | null;
	readonly expectedLabel: string | null;
	readonly expectedNote: string | null;
}

function deployment(deploymentId: string, state: Deployment['state'], missingRelationNames: string[] = []): Deployment {
	return {
		deploymentId,
		state,
		createdAt: '2027-03-01T10:00:00Z',
		publishedAt: null,
		persistedStatus: null,
		rootNames: ['orders'],
		physicalRelationNames: [],
		activeBindingNames: [],
		missingRelationNames,
		modelCount: 1,
		relationCount: 1,
		rows: 0,
		bytes: 0
	};
}

const DEPLOYMENTS: Deployment[] = [
	deployment('20270301T100000Z_aaaaaa', 'staged'),
	deployment('20270301T090000Z_bbbbbb', 'active'),
	deployment('20270301T080000Z_cccccc', 'incomplete'),
	deployment('20270301T070000Z_dddddd', 'physical_missing')
];

describe('the deployment a run staged', () => {
	it.each<RunDeploymentTestCase>([
		{
			description: 'a staged deployment says readers wait for its promotion',
			deploymentId: '20270301T100000Z_aaaaaa',
			expectedLabel: 'Staged',
			expectedNote: 'Readers see it after it is promoted'
		},
		{
			description: 'a promoted deployment is live and says nothing about waiting',
			deploymentId: '20270301T090000Z_bbbbbb',
			expectedLabel: 'Live',
			expectedNote: null
		},
		{
			description: 'a cancelled build names the incomplete deployment it left',
			deploymentId: '20270301T080000Z_cccccc',
			expectedLabel: 'Incomplete',
			expectedNote: null
		},
		{
			description: 'a deployment that records no tables is not called missing tables',
			deploymentId: '20270301T070000Z_dddddd',
			expectedLabel: 'No tables recorded',
			expectedNote: null
		},
		{
			description: 'a deployment the warehouse no longer lists keeps its ID and claims no state',
			deploymentId: '20270301T060000Z_eeeeee',
			expectedLabel: null,
			expectedNote: null
		}
	])('$description', (testCase: RunDeploymentTestCase) => {
		const staged: ReturnType<typeof runDeployment> = runDeployment(testCase.deploymentId, DEPLOYMENTS);

		expect(staged?.deploymentId).toBe(testCase.deploymentId);
		expect(staged?.state?.label ?? null).toBe(testCase.expectedLabel);
		expect(staged?.note ?? null).toBe(testCase.expectedNote);
	});

	it('given a run that staged nothing when naming its deployment then there is none', () => {
		expect(runDeployment(null, DEPLOYMENTS)).toBeNull();
	});
});
