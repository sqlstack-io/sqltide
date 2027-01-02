import { describe, expect, it } from 'vitest';
import { catalogListNodes, type CatalogListNode } from '$lib/catalog-view/main/catalog-list-nodes';
import type { Project } from '$lib/domain/types';

function model(name: string, kind: string, isAggregate: boolean): unknown {
	return {
		name,
		pipeline: 'pl__orders',
		kind,
		isAggregate,
		description: `${name} described`,
		relationName: `tbl__${name}`,
		storage: { engine: 'MergeTree()' },
		refs: [{ name: 'order_events', type: 'driving_input', isSource: false }],
		columns: [{ name: 'order_id' }, { name: 'quantity' }],
		anchor: isAggregate ? 'aggregate' : 'eligible',
		live: { newestRowAt: '2027-01-01 10:00:00.250' }
	};
}

function project(checkResultsArrived: boolean): Project {
	return {
		checkResultsArrived,
		models: [model('orders', 'table', false), model('orders_daily', 'table', true), model('orders_report', 'view', false)],
		audits: [
			{ name: 'orders_not_null', referencedModels: ['orders'], severity: 'error', result: { passed: true, failingRowCount: 0 } },
			{ name: 'orders_positive', referencedModels: ['orders'], severity: 'error', result: { passed: false, failingRowCount: 3 } }
		]
	} as unknown as Project;
}

describe('catalogListNodes', () => {
	it('given tables, an aggregate and a view, when they are listed, then each has its kind, its pipeline as group and its newest row as the time', () => {
		const nodes: CatalogListNode[] = catalogListNodes(project(true));
		expect(nodes.map((node) => [node.key, node.kind, node.kindLine])).toEqual([
			['orders', 'table', 'Streaming table'],
			['orders_daily', 'aggregate', 'Aggregate'],
			['orders_report', 'view', 'Terminal view']
		]);
		expect(nodes[0]).toMatchObject({ group: 'pl__orders', statusAt: '2027-01-01T10:00:00.250Z', columnCount: 2, upstream: ['order_events'], anchor: 'eligible' });
	});

	it('given a model, when it is listed, then the search can find it by its relation, pipeline and engine', () => {
		expect(catalogListNodes(project(true))[0].tags).toEqual(['tbl__orders', 'pl__orders', 'MergeTree()']);
	});

	it('given audit results that have not arrived, when models are listed, then no check count is drawn', () => {
		expect(catalogListNodes(project(false)).map((node) => node.checks)).toEqual([null, null, null]);
	});

	it('given audit results, when models are listed, then a model counts only its own audits', () => {
		const nodes: CatalogListNode[] = catalogListNodes(project(true));
		expect(nodes[0].checks).toMatchObject({ total: 2, passing: 1, failing: 1 });
		expect(nodes[1].checks).toMatchObject({ total: 0, passing: 0, failing: 0 });
	});
});
