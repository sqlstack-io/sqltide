<script lang="ts">
	// SQLTide's own sections of the Overview, under the shared view's pipeline panel: ingest by source, the warehouse,
	// expected freshness and quality, then the facts of the snapshot they were read from.
	import { plural } from '@sqlstack/ui-kit/counts';
	import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import ExpectedFreshness from '$lib/overview-view/components/expected-freshness.svelte';
	import IngestBySource from '$lib/overview-view/components/ingest-by-source.svelte';
	import QualitySummary from '$lib/overview-view/components/quality-summary.svelte';
	import WarehouseHealthSummary from '$lib/warehouse-health/components/warehouse-health-summary.svelte';

	type Summary = ReturnType<typeof projectHealthSummary>;
	let { project, summary }: { project: Project; summary: Summary } = $props();
	const projectMode = $derived.by((): string => {
		const modes: Set<string> = new Set(project.pipelines.map((pipeline) => pipeline.mode));
		if (modes.size === 0) return 'no pipelines';
		return modes.size > 1 ? 'mixed modes' : `${[...modes][0]} mode`;
	});
</script>

<div class="pt-3">
	<IngestBySource {project} ingest={summary.ingest} deadLetters={summary.deadLetters} />
	<WarehouseHealthSummary health={project.warehouseHealth} referenceTime={project.capturedAt} />
	<div class="grid grid-cols-1 gap-x-5 xl:grid-cols-[minmax(0,1fr)_420px]">
		<ExpectedFreshness {project} freshness={summary.freshness} />
		<QualitySummary {project} />
	</div>
	<div class="text-[var(--sb-text-faint)] flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border pt-3 text-[12px]">
		<span>Snapshot {formatTimestamp(project.capturedAt)}</span>
		<span>Target {project.target} · database {project.database}</span>
		<span>Adapter {project.adapter}</span>
		<span>{projectMode}</span>
		<span class="ml-auto">{plural(project.pipelines.length, 'pipeline')} · {plural(project.models.length, 'model')} · {plural(project.sources.length, 'source')}</span>
	</div>
</div>
