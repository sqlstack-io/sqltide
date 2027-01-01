import { describe, expect, it } from 'vitest';
import { deploymentLabel } from '$lib/status/main/deployment-label';

describe('deploymentLabel', () => {
	it('given a deployment in the tables-missing state, when it names no missing table, then it reads No tables recorded', () => {
		expect(deploymentLabel({ state: 'physical_missing', missingRelationNames: ['tbl__orders__20270101T000000Z_abc123'] })).toBe('Tables missing');
		expect(deploymentLabel({ state: 'physical_missing', missingRelationNames: [] })).toBe('No tables recorded');
	});

	it('given a deployment in another state, when it is labelled, then what is missing does not change its words', () => {
		expect(deploymentLabel({ state: 'active', missingRelationNames: [] })).toBe('Live');
		expect(deploymentLabel({ state: 'superseded', missingRelationNames: ['tbl__orders__20270101T000000Z_abc123'] })).toBe('Superseded');
		expect(deploymentLabel({ state: 'metadata_missing', missingRelationNames: [] })).toBe('Metadata missing');
	});
});
