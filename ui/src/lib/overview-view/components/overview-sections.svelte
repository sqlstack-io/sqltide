<script lang="ts">
	// SQLTide's own sections of the Overview, under the shared view's pipeline panel: ingest by source, the warehouse,
	// expected freshness and quality, then the facts of the snapshot they were read from.
	import type { Snippet } from 'svelte';
	import { plural } from '@sqlstack/ui-kit/counts';
	import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import ExpectedFreshness from '$lib/overview-view/components/expected-freshness.svelte';
	import IngestBySource from '$lib/overview-view/components/ingest-by-source.svelte';
	import QualitySummary from '$lib/overview-view/components/quality-summary.svelte';
	import WarehouseHealthSummary from '$lib/warehouse-health/components/warehouse-health-summary.svelte';

	type Summary = ReturnType<typeof projectHealthSummary>;
	// `panel` is the shared view's own panel, so these sections look like the ones above them.
	let { project, summary, panel }: { project: Project; summary: Summary; panel: Snippet<[string, Snippet]> } = $props();
	const projectMode = $derived.by((): string => {
		const modes: Set<string> = new Set(project.pipelines.map((pipeline) => pipeline.mode));
		if (modes.size === 0) return 'no pipelines';
		return modes.size > 1 ? 'mixed modes' : `${[...modes][0]} mode`;
	});
</script>

{#snippet ingest()}<IngestBySource {project} ingest={summary.ingest} deadLetters={summary.deadLetters} />{/snippet}
{#snippet warehouse()}<WarehouseHealthSummary health={project.warehouseHealth} referenceTime={project.capturedAt} />{/snippet}
{#snippet freshness()}<ExpectedFreshness {project} freshness={summary.freshness} />{/snippet}
{#snippet quality()}<QualitySummary {project} />{/snippet}

{@render panel('Ingest by source', ingest)}
{@render panel('Warehouse', warehouse)}
<div class="grid grid-cols-1 items-start gap-[14px] xl:grid-cols-[minmax(0,1fr)_420px]">
	{@render panel('Expected freshness', freshness)}
	{@render panel('Quality', quality)}
</div>
<div class="text-[var(--sb-text-faint)] flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border pt-3 text-[12px]">
		<span>Snapshot {formatTimestamp(project.capturedAt)}</span>
		<span>Target {project.target} · database {project.database}</span>
		<span>Adapter {project.adapter}</span>
		<span>{projectMode}</span>
		<span class="ml-auto">{plural(project.pipelines.length, 'pipeline')} · {plural(project.models.length, 'model')} · {plural(project.sources.length, 'source')}</span>
</div>
