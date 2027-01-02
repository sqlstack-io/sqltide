<script lang="ts">
	// The four figures in the shared Overview's strip: models, ingest, freshness and audits. Each is the headline of a section below.
	import { plural } from '@sqlstack/ui-kit/counts';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { testCounts } from '$lib/domain/main/quality/test-counts';
	import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { INGEST_STATE_LABEL } from '$lib/overview-view/constants';

	type Summary = ReturnType<typeof projectHealthSummary>;
	let { project, summary }: { project: Project; summary: Summary } = $props();
	const ingest = $derived(summary.ingest);
	const freshness = $derived(summary.freshness);
	const audits = $derived(auditCounts(project.audits));
	const tests = $derived(testCounts(project.tests));
	const rate = $derived(project.sources.reduce((sum, source) => sum + source.live.rowsPerSecond, 0));
	const late = $derived(freshness.lagging + freshness.stalled);
	const auditsBad = $derived(audits.failing + audits.warning);
</script>

<div class="metric">
	<span class="metric-label">Models</span>
	<div><strong>{project.models.length}</strong><small>in {plural(project.pipelines.length, 'pipeline')}</small></div>
	<span>{plural(project.sources.length, 'source')}</span>
</div>
<div class="metric">
	<span class="metric-label">Ingest</span>
	<div><strong>{formatRate(rate)}</strong><small>{INGEST_STATE_LABEL[ingest.state]}</small></div>
	<span class={ingest.state === 'healthy' || ingest.state === 'no_kafka' ? '' : 'warning-note'}>{ingest.polling === null ? 'No Kafka sources' : `${ingest.polling}/${ingest.materialized} live polling`}</span>
</div>
<div class="metric">
	<span class="metric-label">Fresh models</span>
	{#if freshness.monitored === 0}
		<div><strong>—</strong><small>not configured</small></div>
		<span>{plural(freshness.unmonitored, 'model')} not monitored</span>
	{:else}
		<div><strong>{freshness.fresh}</strong><small>of {freshness.monitored} monitored</small></div>
		<span class={late ? 'warning-note' : 'success-note'}>{late ? `${freshness.lagging} lagging · ${freshness.stalled} stalled` : 'None late'}{freshness.unmonitored ? ` · ${freshness.unmonitored} not monitored` : ''}</span>
	{/if}
</div>
<div class="metric">
	<span class="metric-label">Audits</span>
	{#if project.checkResultsArrived}
		<div><strong>{audits.passing}</strong><small>passing of {audits.total}</small></div>
		<span class={auditsBad ? 'warning-note' : ''}>{auditsBad ? `${audits.failing} failing · ${audits.warning} warning · ` : ''}{tests.executed === 0 && tests.total > 0 ? `tests not run on ${project.target}` : `${tests.passing}/${tests.total} tests passing`}</span>
	{:else}
		<div><strong>{audits.total}</strong><small>audits</small></div>
		<span>{plural(tests.total, 'test')}</span>
	{/if}
</div>
