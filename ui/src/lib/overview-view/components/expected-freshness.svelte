<script lang="ts">
	// How many models meet their freshness policy, and the ones that do not.
	import { plural } from '@sqlstack/ui-kit/counts';
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import { base } from '$app/paths';
	import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import StatusPill from '$lib/presentation/components/status-pill.svelte';
	import { modelStatusTone } from '$lib/status/constants';

	type Summary = ReturnType<typeof projectHealthSummary>;
	let { project, freshness }: { project: Project; freshness: Summary['freshness'] } = $props();
	const monitoredSources = $derived(project.sources.filter((source) => source.live.freshness !== null).length);
	type Segment = { label: string; count: number; tone: string };
	const segments = $derived<Segment[]>([
		{ label: 'fresh', count: freshness.fresh, tone: modelStatusTone.fresh },
		{ label: 'lagging', count: freshness.lagging, tone: modelStatusTone.lagging },
		{ label: 'stalled', count: freshness.stalled, tone: modelStatusTone.stalled },
		{ label: 'not monitored', count: freshness.unmonitored, tone: modelStatusTone.unknown }
	]);
</script>

<Panel title="Expected freshness" note={plural(freshness.total, 'model')}>
	<div class="rounded-[4px] border border-border p-3.5">
		{#if freshness.monitored === 0}
			<div class="text-[13px] font-medium">Not configured</div>
			<div class="text-muted-foreground mt-1 text-[12px]">
				{monitoredSources} of {project.sources.length} source policies configured · {freshness.unmonitored}
				models not monitored
			</div>
			<div class="text-muted-foreground mt-2 text-[11.5px]">
				Live Kafka transport health remains measured in Ingest above.
			</div>
			<a href="{base}/sources" class="text-primary mt-2 inline-block text-[12.5px] font-medium hover:underline">Review sources →</a>
		{:else}
		<div class="flex h-3.5 gap-[2px] overflow-hidden rounded-[2px]" data-testid="freshness-strip">
			{#each segments as segment (segment.label)}
				{#if segment.count}<span class="min-w-[3px]" style:flex="{segment.count} 0 0" style:background={segment.tone} title="{segment.count} {segment.label}"></span>{/if}
			{/each}
		</div>
		<div class="flex flex-wrap gap-x-4 gap-y-1 pt-2.5 text-[12px]">
			{#each segments as segment (segment.label)}
				<span class="flex items-center gap-1.5"><span class="h-1.5 w-1.5 rounded-[2px]" style:background={segment.tone}></span>{segment.count} {segment.label}</span>
			{/each}
		</div>

		{#if freshness.offenders.length}
			<div class="@container mt-3 border-t border-[var(--border-subtle)] pt-2.5">
				{#each freshness.offenders as model (model.name)}
					<div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 border-b border-[var(--border-subtle)] py-1.5 last:border-b-0 @[500px]:grid-cols-[190px_84px_minmax(0,1fr)_auto]">
						<a
							href="{base}/catalog/{model.name}"
							class="text-primary code text-[12px] [overflow-wrap:anywhere] hover:underline"
							>{model.name}</a
						>
						<span><StatusPill status={model.status} /></span>
						<span class="text-muted-foreground text-[12px]">
							{#if model.status === 'drift'}
								changed since last build
							{:else}
								last row {formatAgo(model.live.newestRowAt, project.capturedAt)}
							{/if}
						</span>
						<span class="text-[var(--sb-text-faint)] text-right text-[12px] [overflow-wrap:anywhere]"
							>{model.pipeline}</span
						>
					</div>
				{/each}
			</div>
		{/if}
		{/if}
	</div>
</Panel>
