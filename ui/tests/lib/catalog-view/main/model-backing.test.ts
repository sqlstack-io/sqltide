import { describe, expect, it } from 'vitest';
import { modelBacking } from '$lib/catalog-view/main/model-backing';

const live = { deploymentId: '20270101T100000Z_aaa111', activeBindingNames: ['tbl__orders'], physicalRelationNames: ['tbl__orders__20270101T100000Z_aaa111', 'tbl__customers__20270101T100000Z_aaa111'] };
const older = { deploymentId: '20261231T090000Z_bbb222', activeBindingNames: [], physicalRelationNames: ['tbl__orders__20261231T090000Z_bbb222'] };
const oldest = { deploymentId: '20261230T080000Z_ccc333', activeBindingNames: [], physicalRelationNames: ['tbl__orders__20261230T080000Z_ccc333'] };

describe('modelBacking', () => {
	it('given a relation a deployment binds, when older deployments still hold it, then it names the live one and counts the others', () => {
		expect(modelBacking([oldest, older, live], 'tbl__orders')).toEqual({ deploymentId: '20270101T100000Z_aaa111', shortId: 'aaa111', otherCopies: 2 });
	});

	it('given a relation only its live deployment holds, when it is read, then no other copy is counted', () => {
		expect(modelBacking([live], 'tbl__orders')).toEqual({ deploymentId: '20270101T100000Z_aaa111', shortId: 'aaa111', otherCopies: 0 });
	});

	it('given a relation no deployment binds, when it is read, then nothing backs it even where copies remain', () => {
		expect(modelBacking([oldest, older, live], 'tbl__customers')).toBeNull();
		expect(modelBacking([], 'tbl__orders')).toBeNull();
	});
});
