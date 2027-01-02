import type { AttentionRow, AttentionView } from '@sqlstack/dagnet-ui/overview';
import { plural } from '@sqlstack/ui-kit/counts';
import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
import type { Audit, Model, Project } from '$lib/domain/types';
import { formatDuration } from '$lib/formatting/main/format-duration';
import { ATTENTION_TONES, DRIFT_NAMES_SHOWN } from '$lib/overview-view/constants';

type Summary = ReturnType<typeof projectHealthSummary>;

/** What an attention row carries for the page's own action: the plan of the changed models, on the row that lists them. */
export type OverviewAlert = { planHref?: string };

type Row = AttentionRow<OverviewAlert>;

function row(view: Omit<AttentionView, 'consequences' | 'since' | 'detail'> & Partial<Pick<AttentionView, 'consequences' | 'since' | 'detail'>>, item: OverviewAlert = {}): Row {
	return { item, view: { consequences: [], since: '', detail: '', ...view } };
}

const names = (models: Model[]): string => models.map((model: Model) => model.name).join(' · ');

function auditRows(audits: Audit[]): Row[] {
	const failing: Audit[] = audits.filter((audit: Audit) => audit.result && !audit.result.passed && !audit.result.deferredUntil);
	const errors: Audit[] = failing.filter((audit: Audit) => audit.severity !== 'warning');
	const warnings: Audit[] = failing.filter((audit: Audit) => audit.severity === 'warning');
	const rows: Row[] = [];
	if (errors.length) rows.push(row({ key: 'audits-failing', tone: 'error', title: `${plural(errors.length, 'audit')} failing`, detail: errors.map((audit: Audit) => audit.name).join(' · '), href: '/quality', action: 'Open Quality' }));
	if (warnings.length) rows.push(row({ key: 'audits-warning', tone: 'warning', title: `${plural(warnings.length, 'audit')} warning`, detail: warnings.map((audit: Audit) => audit.name).join(' · '), href: '/quality', action: 'Open Quality' }));
	return rows;
}

/**
 * What needs attention on the Overview, worst first: consumers that stopped, models past their freshness policy,
 * failing audits, dead letters, and models whose definition changed since the last build. Each row links to the
 * page that shows the detail; `planHref` opens the plan of the changed models.
 */
export function overviewAttention(project: Project, summary: Summary, planHref: string): Row[] {
	const rows: Row[] = [];
	for (const consumer of summary.ingest.stuckConsumers) {
		rows.push(row({
			key: `stuck:${consumer.table}`,
			tone: 'error',
			title: `${consumer.table} is stuck`,
			detail: `${plural(consumer.recentErrors, 'recent error')} · ${consumer.latestError}`,
			since: consumer.stuckSeconds === null ? 'no offset committed' : `stuck for ${formatDuration(consumer.stuckSeconds)}`,
			href: '/sources',
			action: 'Open sources'
		}));
	}
	// By measured freshness, not by the model's one status: a model that is both changed and stalled is still stalled.
	const stalled: Model[] = summary.freshness.offenders.filter((model: Model) => model.live.freshness === 'stalled');
	const lagging: Model[] = summary.freshness.offenders.filter((model: Model) => model.live.freshness === 'lagging');
	if (stalled.length) rows.push(row({ key: 'stalled', tone: 'error', title: `${plural(stalled.length, 'model')} stalled`, detail: names(stalled), href: '/catalog?status=stalled', action: 'Open catalog' }));
	rows.push(...auditRows(project.audits));
	if (lagging.length) rows.push(row({ key: 'lagging', tone: 'warning', title: `${plural(lagging.length, 'model')} lagging`, detail: names(lagging), href: '/catalog?status=lagging', action: 'Open catalog' }));
	if (summary.deadLetters.state === 'present') {
		rows.push(row({
			key: 'dead-letters',
			tone: 'warning',
			title: `${plural(summary.deadLetters.total, 'dead letter')} in 24h`,
			href: '/sources',
			action: 'Open sources',
			consequences: summary.deadLetters.models.map((model) => ({ text: `${model.modelName}: ${model.rowCount} in 24h, latest failed ${model.latestFailedColumns.join(', ')}`, href: `/catalog/${model.modelName}` }))
		}));
	}
	if (summary.drifted.length) {
		const hidden: number = summary.drifted.length - DRIFT_NAMES_SHOWN;
		rows.push(row({
			key: 'drift',
			tone: 'stale',
			title: `${summary.drifted.length === 1 ? '1 model' : `${summary.drifted.length} models`} changed since the last applied build`,
			detail: `${names(summary.drifted.slice(0, DRIFT_NAMES_SHOWN))}${hidden > 0 ? ` · +${hidden} more` : ''}`,
			href: '/lineage?status=drift',
			action: 'Review all'
		}, { planHref }));
	}
	return rows.sort((left: Row, right: Row) => ATTENTION_TONES.indexOf(left.view.tone) - ATTENTION_TONES.indexOf(right.view.tone));
}
