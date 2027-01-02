import type { CatalogNode } from '@sqlstack/dagnet-ui/catalog/types';
import { auditCounts } from '$lib/domain/main/quality/audit-counts';
import { auditsForModel } from '$lib/domain/main/quality/audits-for-model';
import type { AnchorState, Model, Project } from '$lib/domain/types';

/** A model as the shared catalog list draws it, with the replay state the page's own filter reads. */
export type CatalogListNode = CatalogNode & { anchor: AnchorState };

const KIND_NAME: Record<CatalogListNode['kind'], string> = { table: 'Streaming table', aggregate: 'Aggregate', view: 'Terminal view' };

function kindOf(model: Model): 'table' | 'aggregate' | 'view' {
	if (model.kind === 'view') return 'view';
	return model.isAggregate ? 'aggregate' : 'table';
}

/** `Streaming table · ReplacingMergeTree · replay anchor`: what the model is, its engine, and whether a replay can start at it. */
function kindLine(model: Model): string {
	const kind: 'table' | 'aggregate' | 'view' = kindOf(model);
	const engine: string | null = kind === 'view' ? null : model.storage.engine;
	return [KIND_NAME[kind], engine, model.anchor === 'eligible' ? 'replay anchor' : null].filter((part) => part !== null && part !== '').join(' · ');
}

/**
 * The project's models as the shared catalog list takes them. A model's pipeline is its group, its newest row is
 * the list's time, and its audits are counted only once their results have arrived, so no "0 passing" is drawn early.
 */
export function catalogListNodes(project: Project): CatalogListNode[] {
	return project.models.map((model: Model): CatalogListNode => {
		const kind: 'table' | 'aggregate' | 'view' = kindOf(model);
		const counts: ReturnType<typeof auditCounts> = auditCounts(auditsForModel(project, model.name));
		return {
			key: model.name,
			kind,
			kindLine: kindLine(model),
			icon: kind,
			folder: model.pipeline,
			group: model.pipeline,
			tags: [],
			description: model.description ?? '',
			path: '',
			upstream: model.refs.map((ref) => ref.name),
			columnCount: model.columns.length,
			lastOutcome: null,
			stale: null,
			sourceFreshness: null,
			checks: project.checkResultsArrived ? { total: counts.total, passing: counts.passing, warning: counts.warning, failing: counts.failing } : null,
			status: null,
			statusAt: model.live.newestRowAt,
			anchor: model.anchor
		};
	});
}
