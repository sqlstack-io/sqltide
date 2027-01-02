import { describe, expect, it } from 'vitest';
import type { AttentionRow } from '@sqlstack/dagnet-ui/overview';
import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
import type { Audit, Model, Project } from '$lib/domain/types';
import { overviewAttention, type OverviewAlert } from '$lib/overview-view/main/overview-attention';

type Summary = ReturnType<typeof projectHealthSummary>;
type Row = AttentionRow<OverviewAlert>;

const PLAN_HREF: string = '/plan?cmd=sqt+plan+--changed';

function model(name: string, status: Model['status'], freshness: Model['live']['freshness']): Model {
	return { name, status, pipeline: 'orders', live: { freshness } } as unknown as Model;
}

function audit(name: string, severity: Audit['severity'], passed: boolean, deferredUntil: string | null = null): Audit {
	return { name, severity, result: { passed, deferredUntil } } as unknown as Audit;
}

function summaryOf(parts: { offenders?: Model[]; drifted?: Model[]; stuck?: Summary['ingest']['stuckConsumers']; deadLetters?: Summary['deadLetters'] }): Summary {
	return {
		ingest: { stuckConsumers: parts.stuck ?? [] },
		freshness: { offenders: parts.offenders ?? [] },
		deadLetters: parts.deadLetters ?? { state: 'none', total: 0, models: [] },
		drifted: parts.drifted ?? []
	} as unknown as Summary;
}

const projectWith = (audits: Audit[]): Project => ({ audits, capturedAt: '2027-01-01 12:00:00.000' }) as unknown as Project;

describe('overviewAttention', () => {
	it('given a project with nothing wrong, when its attention rows are read, then there are none', () => {
		const passing: Audit[] = [audit('order ids are set', 'error', true)];
		expect(overviewAttention(projectWith(passing), summaryOf({}), PLAN_HREF)).toEqual([]);
	});

	it('given rows of every kind, when they are read, then errors come before warnings and changed models last', () => {
		const stalled: Model = model('order_totals', 'stalled', 'stalled');
		const lagging: Model = model('order_items', 'lagging', 'lagging');
		const changed: Model = model('customers', 'drift', 'fresh');
		const audits: Audit[] = [audit('quantity is positive', 'warning', false), audit('order ids are set', 'error', false)];
		const summary: Summary = summaryOf({
			offenders: [lagging, stalled, changed],
			drifted: [changed],
			stuck: [{ table: 'kafka__orders', stuckSeconds: 754, recentErrors: 1, latestError: 'Cannot parse input' }],
			deadLetters: { state: 'present', total: 42, models: [{ modelName: 'order_items', rowCount: 42, latestFailedColumns: ['quantity'], latestPayload: '{}', latestQuarantinedAt: '2027-01-01 11:59:00.000' }] } as unknown as Summary['deadLetters']
		});

		const titles: string[] = overviewAttention(projectWith(audits), summary, PLAN_HREF).map((row) => `${row.view.tone}: ${row.view.title}`);

		expect(titles).toEqual([
			'error: kafka__orders is stuck',
			'error: 1 model stalled',
			'error: 1 audit failing',
			'warning: 1 audit warning',
			'warning: 1 model lagging',
			'warning: 42 dead letters in 24h',
			'stale: 1 model changed since the last applied build'
		]);
	});

	it('given a stuck consumer, when its row is read, then it says for how long and how many errors', () => {
		const summary: Summary = summaryOf({ stuck: [{ table: 'kafka__orders', stuckSeconds: 754, recentErrors: 12, latestError: 'Cannot parse input' }, { table: 'kafka__returns', stuckSeconds: null, recentErrors: 1, latestError: 'Broker unavailable' }] });

		const [orders, returns]: Row[] = overviewAttention(projectWith([]), summary, PLAN_HREF);

		expect(orders.view).toMatchObject({ since: 'stuck for 12m 34s', detail: '12 recent errors · Cannot parse input', href: '/sources' });
		expect(returns.view).toMatchObject({ since: 'no offset committed', detail: '1 recent error · Broker unavailable' });
	});

	it('given a model that changed and is also stalled, when the rows are read, then it is named in both', () => {
		const both: Model = model('order_totals', 'drift', 'stalled');
		const rows: Row[] = overviewAttention(projectWith([]), summaryOf({ offenders: [both], drifted: [both] }), PLAN_HREF);

		expect(rows.map((row) => [row.view.key, row.view.detail])).toEqual([['stalled', 'order_totals'], ['drift', 'order_totals']]);
	});

	it('given an audit whose failure is deferred, when the rows are read, then it is not failing yet', () => {
		const audits: Audit[] = [audit('late rows settle', 'error', false, '2027-01-01 13:00:00.000'), audit('never run', 'error', false)];
		audits[1] = { ...audits[1], result: null } as unknown as Audit;

		expect(overviewAttention(projectWith(audits), summaryOf({}), PLAN_HREF)).toEqual([]);
	});

	it('given 30 changed models, when their row is read, then it names 24, counts the rest and carries the plan link', () => {
		const changed: Model[] = Array.from({ length: 30 }, (_, index: number) => model(`model_${index}`, 'drift', 'fresh'));
		const lagging: Model = model('order_items', 'lagging', 'lagging');

		const rows: Row[] = overviewAttention(projectWith([]), summaryOf({ offenders: [lagging, ...changed], drifted: changed }), PLAN_HREF);
		const drift: Row | undefined = rows.find((row) => row.view.key === 'drift');

		expect(drift?.view.title).toBe('30 models changed since the last applied build');
		expect(drift?.view.detail.split(' · ')).toHaveLength(25);
		expect(drift?.view.detail.endsWith('model_23 · +6 more')).toBe(true);
		expect(drift?.item.planHref).toBe(PLAN_HREF);
		expect(rows.find((row) => row.view.key === 'lagging')?.item.planHref).toBeUndefined();
	});
});
