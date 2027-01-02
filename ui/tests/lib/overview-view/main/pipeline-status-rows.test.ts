import type { FolderRows } from '@sqlstack/dagnet-ui/overview';
import { describe, expect, it } from 'vitest';
import type { Model, Project } from '$lib/domain/types';
import { pipelineStatusRows } from '$lib/overview-view/main/pipeline-status-rows';

function projectOf(pipelines: Record<string, Model['status'][]>): Project {
	const models: Model[] = Object.entries(pipelines).flatMap(([pipeline, statuses]) => statuses.map((status: Model['status'], index: number) => ({ name: `${pipeline}_${index}`, pipeline, status }) as unknown as Model));
	return { pipelines: Object.keys(pipelines).map((name: string) => ({ name })), models } as unknown as Project;
}

describe('pipelineStatusRows', () => {
	it('given models in every state, when a pipeline is counted, then each state has its count and unmonitored models are named outside the total', () => {
		const rows: FolderRows = pipelineStatusRows(projectOf({ orders: ['fresh', 'fresh', 'fresh', 'drift', 'lagging', 'lagging', 'stalled', 'unknown', 'unknown'] }));

		expect(rows.rows).toEqual([{ group: 'orders', total: 7, current: 3, changed: 1, behind: 2, failed: 1, excluded: { count: 2, label: 'not monitored' }, href: '/pipelines/orders' }]);
	});

	it('given a pipeline whose monitored models are all fresh, when it is counted, then fresh equals the total', () => {
		const [row] = pipelineStatusRows(projectOf({ orders: ['fresh', 'fresh', 'unknown'] })).rows;

		expect([row.current, row.total, row.excluded?.count]).toEqual([2, 2, 1]);
	});

	it('given unmonitored models that changed, when their pipeline is counted, then they count in the total as drift and the columns add up', () => {
		const healthy: FolderRows = pipelineStatusRows(projectOf({ orders: ['fresh', 'fresh', 'fresh', 'unknown', 'unknown'] }));
		const changed: FolderRows = pipelineStatusRows(projectOf({ orders: ['fresh', 'fresh', 'fresh', 'drift', 'drift'] }));

		expect(healthy.rows[0]).toMatchObject({ current: 3, total: 3, changed: 0, excluded: { count: 2 } });
		expect(changed.rows[0]).toMatchObject({ current: 3, total: 5, changed: 2, excluded: { count: 0 } });
	});

	it('given some pipelines with late or changed models, when they are listed, then those come first, worst first, and the rest by name', () => {
		const rows: FolderRows = pipelineStatusRows(projectOf({ zeta: ['fresh'], beta: ['fresh', 'drift'], alpha: ['fresh', 'unknown'], gamma: ['stalled', 'lagging', 'fresh'] }));

		expect(rows.rows.map((row) => row.group)).toEqual(['gamma', 'beta', 'alpha', 'zeta']);
		expect(rows.attention).toBe(2);
	});

	it('given eleven pipelines, when they are listed, then eight show and the counts still cover all eleven', () => {
		const pipelines: Record<string, Model['status'][]> = Object.fromEntries(Array.from({ length: 11 }, (_, index: number) => [`pipeline_${String(index).padStart(2, '0')}`, ['fresh'] as Model['status'][]]));
		const rows: FolderRows = pipelineStatusRows(projectOf(pipelines));

		expect(rows.rows).toHaveLength(8);
		expect(rows.total).toBe(11);
		expect(rows.allHref).toBe('/pipelines');
	});

	it('given a pipeline name with a slash, when its row links to the pipeline, then the name is one path part', () => {
		const rows: FolderRows = pipelineStatusRows(projectOf({ 'sales/orders': ['fresh'] }));

		expect(rows.rows[0].href).toBe('/pipelines/sales%2Forders');
	});

	it('given the status panel, when its columns are named, then they use the status words of the other pages', () => {
		const rows: FolderRows = pipelineStatusRows(projectOf({ orders: ['fresh'] }));

		expect(rows.by).toBe('Pipeline');
		expect(rows.headingLink).toEqual({ href: '/pipelines', label: 'Open pipelines' });
		expect(rows.rowTitle?.(rows.rows[0])).toBe('Open orders');
		expect([rows.statuses?.current.label, rows.statuses?.changed.label, rows.statuses?.behind.label, rows.statuses?.failed.label]).toEqual(['Fresh', 'Drift', 'Lagging', 'Stalled']);
	});
});
