import { describe, expect, it } from 'vitest';

import type { Project } from '$lib/domain/types';
import { warehouseTableGroups } from '$lib/warehouse-health/main/warehouse-table-groups';
import type { WarehouseTableGroups } from '$lib/warehouse-health/types';

const PROJECT = {
	models: [
		{ name: 'orders', relationName: 'tbl__orders', mvRelationName: 'mv__orders' },
		{ name: 'order_totals', relationName: 'view__order_totals', mvRelationName: null }
	],
	sources: [{ name: 'order_stream', relationName: 'raw__order_stream' }]
} as unknown as Pick<Project, 'models' | 'sources'>;

function table(name: string): { name: string; rows: number | null; bytesOnDisk: number | null; activeParts: number | null } {
	return { name, rows: 10, bytesOnDisk: 2048, activeParts: 1 };
}

describe('the largest tables, named for a reader', () => {
	it('given a staged table of a model when grouped then the row names the model and the deployment it was built for', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('tbl__orders__20270101T185121Z_85021b')], PROJECT);

		expect(groups.project).toEqual([{ key: 'tbl__orders__20270101T185121Z_85021b', name: 'orders', href: '/catalog/orders', detail: 'deployment 20270101T185121Z_85021b', rows: '10', size: '2.0 KiB', parts: '1 part' }]);
		expect(groups.internal).toEqual([]);
	});

	it('given the same model in two deployments when grouped then each row keeps its own deployment, so the two are told apart', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('tbl__orders__20270101T185121Z_85021b'), table('tbl__orders__20270102T010000Z_0a1b2c')], PROJECT);

		expect(groups.project.map((row) => `${row.name} · ${row.detail}`)).toEqual(['orders · deployment 20270101T185121Z_85021b', 'orders · deployment 20270102T010000Z_0a1b2c']);
	});

	it('given a table built in place when grouped then the model is named with the table under it', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('tbl__orders')], PROJECT);

		expect(groups.project[0]).toMatchObject({ name: 'orders', detail: 'tbl__orders', href: '/catalog/orders' });
	});

	it('given a source table when grouped then the row names the source', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('raw__order_stream')], PROJECT);

		expect(groups.project[0]).toMatchObject({ name: 'order_stream', detail: 'source table raw__order_stream', href: '/sources/order_stream' });
	});

	it('given tables SQLTide keeps its records in when grouped then they are apart from the project tables, in the order given', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('_sqltide_run_events'), table('tbl__orders'), table('_sqltide_invocations')], PROJECT);

		expect(groups.project.map((row) => row.name)).toEqual(['orders']);
		expect(groups.internal.map((row) => row.name)).toEqual(['_sqltide_run_events', '_sqltide_invocations']);
	});

	it('given a table no model or source owns when grouped then it keeps its own name, even when it has two separators', () => {
		const groups: WarehouseTableGroups = warehouseTableGroups([table('scratch__orders__copy')], PROJECT);

		expect(groups.project[0]).toMatchObject({ name: 'scratch__orders__copy', detail: null, href: null });
	});
});
