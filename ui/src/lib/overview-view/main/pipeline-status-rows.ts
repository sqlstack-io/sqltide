import type { FolderRow, FolderRows } from '@sqlstack/dagnet-ui/overview';
import type { Model, Project } from '$lib/domain/types';
import { PIPELINES_SHOWN } from '$lib/overview-view/constants';
import { modelStatusLabel, modelStatusTone } from '$lib/status/constants';

const needs = (row: FolderRow): number => row.failed + row.behind + row.changed;

/**
 * Each pipeline's models by state, as the shared Overview's status panel lists them: the pipelines that need
 * attention first, then by name. A model without a freshness policy is outside the counts and named beside them.
 */
export function pipelineStatusRows(project: Project): FolderRows {
	const rows: FolderRow[] = project.pipelines.map((pipeline): FolderRow => {
		const models: Model[] = project.models.filter((model: Model) => model.pipeline === pipeline.name);
		const count: (status: Model['status']) => number = (status: Model['status']): number => models.filter((model: Model) => model.status === status).length;
		const unmonitored: number = count('unknown');
		return { group: pipeline.name, total: models.length - unmonitored, current: count('fresh'), changed: count('drift'), behind: count('lagging'), failed: count('stalled'), excluded: { count: unmonitored, label: 'not monitored' }, href: `/pipelines/${encodeURIComponent(pipeline.name)}` };
	});
	rows.sort((left: FolderRow, right: FolderRow) => needs(right) - needs(left) || left.group.localeCompare(right.group));
	return {
		rows: rows.slice(0, PIPELINES_SHOWN),
		total: rows.length,
		attention: rows.filter((row: FolderRow) => needs(row) > 0).length,
		allHref: '/pipelines',
		headingLink: { href: '/pipelines', label: 'Open pipelines' },
		rowTitle: (row: FolderRow): string => `Open ${row.group}`,
		by: 'Pipeline',
		statuses: {
			current: { label: modelStatusLabel.fresh, tone: modelStatusTone.fresh },
			changed: { label: modelStatusLabel.drift, tone: modelStatusTone.drift },
			behind: { label: modelStatusLabel.lagging, tone: modelStatusTone.lagging },
			failed: { label: modelStatusLabel.stalled, tone: modelStatusTone.stalled }
		}
	};
}
