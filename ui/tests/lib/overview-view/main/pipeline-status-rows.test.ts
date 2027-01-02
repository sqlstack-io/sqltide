import type { FolderRows } from '@sqlstack/dagnet-ui/overview';
import { describe, expect, it } from 'vitest';
import type { Model, Project } from '$lib/domain/types';
import { pipelineStatusRows } from '$lib/overview-view/main/pipeline-status-rows';

function projectOf(pipelines: Record<string, Model['status'][]>): Project {
	const models: Model[] = Object.entries(pipelines).flatMap(([pipeline, statuses]) => statuses.map((status: Model['status'], index: number) => ({ name: `${pipeline}_${index}`, pipeline, status }) as unknown as Model));
	return { pipelines: Object.keys(pipelines).map((name: string) => ({ name })), models } as unknown as Project;
}

describe('pipelineStatusRows', () => {
	it('given models in every state, when a pipeline is counted, then each state has its count and unmonitored models count in the total only', () => {
		const rows: FolderRows = pipelineStatusRows(projectOf({ orders: ['fresh', 'fresh', 'fresh', 'drift', 'lagging', 'lagging', 'stalled', 'unknown', 'unknown'] }));

		expect(rows.rows).toEqual([{ group: 'orders', total: 9, current: 3, changed: 1, behind: 2, failed: 1, href: '/pipelines/orders' }]);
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
		expect([rows.statuses?.current.label, rows.statuses?.changed.label, rows.statuses?.behind.label, rows.statuses?.failed.label]).toEqual(['Fresh', 'Drift', 'Lagging', 'Stalled']);
	});
});
