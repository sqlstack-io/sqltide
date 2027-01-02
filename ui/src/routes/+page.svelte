<script lang="ts">
	// TRIAL, not for a pull request: the Overview on DagNet main's shared view. The page's own sections
	// (Ingest per source, Warehouse, Expected freshness, Quality) have no place in it; see overview-own.svelte.
	import Overview from '@sqlstack/dagnet-ui/overview.svelte';
	import type { AttentionRow, AttentionView, FolderRows } from '@sqlstack/dagnet-ui/overview';
	import { plural } from '@sqlstack/ui-kit/counts';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import { getProject } from '$lib/api/main/project/get-project';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { testCounts } from '$lib/domain/main/quality/test-counts';
	import { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { modelStatusLabel, modelStatusTone } from '$lib/status/constants';

	type Item = { plan?: string };
	const project: Project = getProject();
	const summary = $derived(projectHealthSummary(project));
	const audits = $derived(auditCounts(project.audits));
	const tests = $derived(testCounts(project.tests));
	const rate = $derived(project.sources.reduce((sum, source) => sum + source.live.rowsPerSecond, 0));

	const issues = $derived.by((): AttentionRow<Item>[] => {
		const rows: AttentionRow<Item>[] = [];
		const add = (view: Omit<AttentionView, 'consequences'> & { consequences?: AttentionView['consequences'] }, item: Item = {}): void => {
			rows.push({ item, view: { consequences: [], ...view } });
		};
		for (const consumer of summary.ingest.stuckConsumers) {
			add({ key: `stuck:${consumer.table}`, tone: 'error', title: `${consumer.table} is stuck`, detail: consumer.latestError, since: consumer.stuckSeconds === null ? 'no offset committed' : formatDuration(consumer.stuckSeconds), href: '/sources', action: 'Open sources' });
		}
		for (const model of summary.freshness.offenders.filter((offender) => offender.status !== 'drift')) {
			add({ key: `fresh:${model.name}`, tone: model.status === 'stalled' ? 'error' : 'warning', title: `${model.name} is ${model.status}`, detail: `Pipeline ${model.pipeline}`, since: formatAgo(model.live.newestRowAt, project.capturedAt), href: `/catalog/${model.name}`, action: 'Open model' });
		}
		if (audits.failing) {
			add({ key: 'audits', tone: 'error', title: `${plural(audits.failing, 'audit')} failing`, detail: project.audits.filter((audit) => audit.result && !audit.result.passed).map((audit) => audit.name).join(' · '), since: '', href: '/quality', action: 'Open Quality' });
		}
		if (summary.deadLetters.state === 'present') {
			add({ key: 'dead', tone: 'warning', title: `${summary.deadLetters.total} dead letters in 24h`, detail: '', since: '', href: '/sources', action: 'Open sources', consequences: summary.deadLetters.models.map((model) => ({ text: `${model.modelName}: ${model.rowCount}, latest failed ${model.latestFailedColumns.join(', ')}`, href: `/catalog/${model.modelName}` })) });
		}
		if (summary.drifted.length) {
			add({ key: 'drift', tone: 'stale', title: `${plural(summary.drifted.length, 'model')} changed since the last applied build`, detail: summary.drifted.map((model) => model.name).join(' · '), since: '', href: '/lineage?status=drift', action: 'Review all' }, { plan: planCommandHref({ flags: ['--changed', '--include-missing-upstream'] }) });
		}
		// TRIAL: `/?try-attention` adds one made-up row of each kind, to see the panel with this project's long names.
		if (page.url.searchParams.has('try-attention')) {
			add({ key: 't1', tone: 'error', title: 'tbl__customers_enriched_with_region_and_segment_3 is stuck', detail: 'Code: 210. DB::NetException: Connection refused (broker-1.example.com:9092), while reading the topic customers_events_partitioned', since: '2h 14m', href: '/sources', action: 'Open sources' });
			add({ key: 't2', tone: 'warning', title: 'customers_weekly_2 is lagging', detail: 'Pipeline pl__customers', since: '14m ago', href: '/catalog/customers_weekly_2', action: 'Open model' });
			add({ key: 't3', tone: 'warning', title: '42 dead letters in 24h', detail: '', since: '', href: '/sources', action: 'Open sources', consequences: [{ text: 'customers_cleaned_4: 40, latest failed quantity, unit_price_cents', href: '/catalog/customers_cleaned_4' }, { text: 'order_events: 2, latest failed event_timestamp', href: '/catalog/order_events' }] });
			add({ key: 't4', tone: 'stale', title: '12 models changed since the last applied build', detail: project.models.slice(0, 12).map((model) => model.name).join(' · '), since: '', href: '/lineage?status=drift', action: 'Review all' }, { plan: planCommandHref({ flags: ['--changed', '--include-missing-upstream'] }) });
		}
		return rows;
	});
	const tones: Record<string, string> = { error: 'var(--sb-error)', warning: 'var(--sb-warning)', stale: 'var(--sb-stale)', info: 'var(--sb-info)' };
	const worst = $derived(tones[(['error', 'warning', 'stale', 'info'] as const).find((tone) => issues.some((row) => row.view.tone === tone)) ?? 'info']);

	const folders = $derived.by((): FolderRows => {
		const rows: FolderRows['rows'] = project.pipelines.map((pipeline) => {
			const models = project.models.filter((model) => model.pipeline === pipeline.name);
			const count = (status: string): number => models.filter((model) => model.status === status).length;
			return { group: pipeline.name, total: models.length, current: count('fresh'), changed: count('drift'), behind: count('lagging'), failed: count('stalled'), href: `/pipelines/${pipeline.name}` };
		});
		const needing: number = rows.filter((row) => row.changed || row.behind || row.failed).length;
		return {
			rows: [...rows].sort((a, b) => b.failed + b.behind + b.changed - (a.failed + a.behind + a.changed)).slice(0, 8),
			total: rows.length,
			attention: needing,
			allHref: '/pipelines',
			by: 'Pipeline',
			statuses: {
				current: { label: modelStatusLabel.fresh, tone: modelStatusTone.fresh },
				changed: { label: modelStatusLabel.drift, tone: modelStatusTone.drift },
				behind: { label: modelStatusLabel.lagging, tone: modelStatusTone.lagging },
				failed: { label: modelStatusLabel.stalled, tone: modelStatusTone.stalled }
			}
		};
	});
</script>

<AppTopbar title="Overview" />

<Overview
	error={null}
	partial={null}
	pending={false}
	to={(path: string) => (path.startsWith(base) && base ? path : `${base}${path}`)}
	now={Date.parse(project.capturedAt)}
	name={project.name}
	loaded
	{issues}
	handled={[]}
	healthTone={worst}
	latestText={`Snapshot ${formatTimestamp(project.capturedAt)}`}
	latestHref={null}
	canAck={() => false}
	ackHelp={() => ''}
	lapsedOf={() => null}
	acknowledgedLine={() => ''}
	acknowledging={null}
	acknowledgeError={null}
	onacknowledge={() => {}}
	metricColumns={4}
	{folders}
	timeline={null}
>
	{#snippet actions(item: Item)}
		{#if item.plan}<a href={item.plan}>Plan changed →</a>{/if}
	{/snippet}
	{#snippet metrics()}
		<div class="metric">
			<span class="metric-label">Models</span>
			<div><strong>{project.models.length}</strong><small>in {plural(project.pipelines.length, 'pipeline')}</small></div>
			<span>{plural(project.sources.length, 'source')}</span>
		</div>
		<div class="metric">
			<span class="metric-label">Ingest</span>
			<div><strong>{formatRate(rate)}</strong></div>
			<span>{summary.ingest.polling === null ? 'No Kafka' : `${summary.ingest.polling}/${summary.ingest.materialized} live polling`}</span>
		</div>
		<div class="metric">
			<span class="metric-label">Audits</span>
			{#if project.checkResultsArrived}
				<div><strong>{audits.passing}</strong><small>passing of {audits.total}</small></div>
				<span class={audits.failing ? 'warning-note' : 'success-note'}>{audits.failing ? `${audits.failing} failing` : 'None failing'}</span>
			{:else}
				<div><strong>{audits.total}</strong><small>configured</small></div>
				<span>Results not read yet</span>
			{/if}
		</div>
		<div class="metric">
			<span class="metric-label">Tests</span>
			{#if project.checkResultsArrived && tests.executed > 0}
				<div><strong>{tests.passing}</strong><small>passing of {tests.total}</small></div>
				<span class={tests.failing ? 'warning-note' : 'success-note'}>{tests.failing ? `${tests.failing} failing` : 'None failing'}</span>
			{:else}
				<div><strong>{tests.total}</strong><small>configured</small></div>
				<span>{project.checkResultsArrived ? `Not run on ${project.target}` : 'Results not read yet'}</span>
			{/if}
		</div>
	{/snippet}
</Overview>
