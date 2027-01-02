import type { CatalogNode } from '@sqlstack/dagnet-ui/catalog/types';
import { auditCounts } from '$lib/domain/main/quality/audit-counts';
import { auditsForModel } from '$lib/domain/main/quality/audits-for-model';
import type { AnchorState, Model, Project } from '$lib/domain/types';
import { parseUtc } from '$lib/formatting/main/parse-utc';

/** A model as the shared catalog list draws it, with the replay state the page's own filter reads. */
export type CatalogListNode = CatalogNode & { anchor: AnchorState };

const KIND_NAME: Record<CatalogListNode['kind'], string> = { table: 'Streaming table', aggregate: 'Aggregate', view: 'Terminal view' };

function kindOf(model: Model): 'table' | 'aggregate' | 'view' {
	if (model.kind === 'view') return 'view';
	return model.isAggregate ? 'aggregate' : 'table';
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
			// The shared Kind column is 190px wide, which holds the kind alone; engine and replay state are on the model's page.
			kindLine: KIND_NAME[kind],
			icon: kind,
			folder: model.pipeline,
			group: model.pipeline,
			// The shared search reads a node's tags, and only there: what the search matched before besides the name.
			tags: [model.relationName, model.pipeline, model.storage.engine ?? ''].filter(Boolean),
			description: model.description ?? '',
			path: '',
			upstream: model.refs.map((ref) => ref.name),
			columnCount: model.columns.length,
			lastOutcome: null,
			stale: null,
			sourceFreshness: null,
			checks: project.checkResultsArrived ? { total: counts.total, passing: counts.passing, warning: counts.warning, failing: counts.failing } : null,
			status: null,
			// The warehouse writes its clock without a zone; the shared list reads ISO instants.
			statusAt: model.live.newestRowAt ? parseUtc(model.live.newestRowAt).toISOString() : null,
			anchor: model.anchor
		};
	});
}
