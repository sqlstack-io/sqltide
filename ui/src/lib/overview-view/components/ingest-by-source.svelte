<script lang="ts">
	// Ingest, source by source: what is not moving first. Stuck consumers and dead letters sit above the sources.
	import { plural } from '@sqlstack/ui-kit/counts';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import { base } from '$app/paths';
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import type { projectHealthSummary } from '$lib/domain/main/summaries/project-health-summary';
	import type { Project } from '$lib/domain/types';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { INGEST_STATE_LABEL, INGEST_STATE_TONE } from '$lib/overview-view/constants';
	import Sparkline from '$lib/presentation/components/sparkline.svelte';

	type Summary = ReturnType<typeof projectHealthSummary>;
	let { project, ingest, deadLetters }: { project: Project; ingest: Summary['ingest']; deadLetters: Summary['deadLetters'] } = $props();

	// The list must survive a project with 20+ sources, so it is sorted oldest-arrival-first and capped.
	const SOURCE_VISIBLE_LIMIT: number = 6;
	const PARTITION_TICK_LIMIT: number = 12;
	let showAllSources = $state<boolean>(false);
	const sortedSources = $derived([...project.sources].sort((a, b) => (b.live.lastArrivalSeconds ?? -1) - (a.live.lastArrivalSeconds ?? -1)));
	const visibleSources = $derived(showAllSources ? sortedSources : sortedSources.slice(0, SOURCE_VISIBLE_LIMIT));
	const hiddenSourceCount = $derived(sortedSources.length - visibleSources.length);
	const totalThroughput = $derived(project.sources.reduce((sum, source) => sum + source.live.rowsPerSecond, 0));
	const ingestLabel = $derived(INGEST_STATE_LABEL[ingest.state]);
	const ingestTone = $derived(INGEST_STATE_TONE[ingest.state]);
</script>

<section data-testid="ingest-by-source">
<Panel title="Ingest by source">
	{#snippet actions()}
		<span class="text-muted-foreground flex flex-wrap items-center justify-end gap-x-2 text-[12px]">
		<strong class="font-medium" style:color={ingestTone}>{ingestLabel}</strong>
		<span>{formatRate(totalThroughput)}</span>
		{#if ingest.polling !== null}<span>{ingest.polling}/{ingest.materialized} live polling</span>{/if}
		{#if ingest.notBuilt}<span>{ingest.notBuilt} not built</span>{/if}
		{#if ingest.exceptions}<span style:color="var(--sb-error)">{plural(ingest.exceptions, 'error')}</span>{/if}
		{#if ingest.stuckConsumers.length}<span style:color="var(--sb-error)">{ingest.stuckConsumers.length} stuck</span>{/if}
		{#if ingest.behind}<span>{ingest.behind} behind</span>{/if}
		{#if ingest.lagUnavailable}<span>{ingest.lagUnavailable} lag unavailable</span>{/if}
		{#if deadLetters.state === 'unavailable'}
			<span>dead letters unavailable</span>
		{:else if deadLetters.state === 'present'}
			<span>{deadLetters.total} dead letters 24h</span>
		{/if}
		</span>
	{/snippet}
	{#if deadLetters.state === 'present'}
		<ul class="mb-2 space-y-1 text-[12px]" data-testid="dead-letters">
			{#each deadLetters.models as model (model.modelName)}
				<li class="flex flex-col gap-0.5">
					<span>
						{model.modelName}: {model.rowCount} in 24h, latest failed
						{model.latestFailedColumns.join(', ')}
					</span>
					<code class="break-all text-[11.5px] text-[var(--sb-text-faint)]">{model.latestPayload}</code>
				</li>
			{/each}
		</ul>
	{/if}

	{#if ingest.stuckConsumers.length}
		<div class="mb-2 overflow-hidden rounded-[4px] border border-[var(--sb-error)]">
			{#each ingest.stuckConsumers as consumer (consumer.table)}
				<div class="border-b border-[var(--border-subtle)] px-3.5 py-2 last:border-b-0">
					<div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[12px]">
						<span class="code font-medium [overflow-wrap:anywhere]">{consumer.table}</span>
						<span style:color="var(--sb-error)">
							{consumer.stuckSeconds === null
								? 'no offset committed'
								: `stuck for ${formatDuration(consumer.stuckSeconds)}`}
						</span>
						<span class="text-muted-foreground">{plural(consumer.recentErrors, 'recent error')}</span>
					</div>
					<div class="text-muted-foreground code mt-1 text-[11.5px] [overflow-wrap:anywhere]">
						{consumer.latestError}
					</div>
				</div>
			{/each}
		</div>
	{/if}

	<!-- Sorted oldest-arrival-first and capped, so this holds up at 20+ sources:
	     the question is "what is not moving", not "list everything". -->
	<div class="@container overflow-hidden rounded-[4px] border border-border">
		{#each visibleSources as source (source.name)}
			<div
				class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--border-subtle)] px-3.5 py-2 last:border-b-0"
			>
				<div class="w-[168px] shrink-0">
					<a
						href="{base}/sources/{source.name}"
						class="text-primary code block w-full truncate text-[12px] font-medium hover:underline"
						title={source.name}
						>{source.name}</a
					>
					<div class="text-[var(--sb-text-faint)] font-mono text-[10px]">
						{SOURCE_KIND_LABEL[source.kind]} · {source.boundaryMode}
					</div>
				</div>

				<div class="shrink-0"><Sparkline values={source.live.throughput} width={110} height={22} /></div>

				<div class="w-[70px] shrink-0 font-mono text-[12px] @[800px]:text-right" style:color="var(--sb-secondary)">
					{formatRate(source.live.rowsPerSecond)}
				</div>

				<div
					class="w-[76px] shrink-0 font-mono text-[12px] @[800px]:text-right"
					style:color={source.live.freshness === 'stalled'
						? 'var(--sb-error)'
						: source.live.freshness === 'lagging'
							? 'var(--sb-warning)'
							: 'var(--muted-foreground)'}
				>
					{source.live.lastArrivalSeconds === null
						? '—'
						: formatDuration(source.live.lastArrivalSeconds)}
				</div>

				<!-- Per-partition ticks only while they stay legible; beyond that a
				     count plus the worst offender, since some topics have thousands. -->
				<div class="w-[186px] shrink-0">
					{#if source.live.partitions.length === 0}
						<span class="text-[var(--sb-text-faint)] font-mono text-[10px]">no partitions</span>
					{:else if source.live.partitions.length <= PARTITION_TICK_LIMIT}
						<div class="flex items-end gap-[3px]">
							{#each source.live.partitions as partition (partition.partition)}
								<span
									class="w-2.5 rounded-[1px]"
								style:height="{partition.kafkaLagMessages !== null &&
								partition.kafkaLagMessages > 0
									? 7
									: 14}px"
								style:background={partition.kafkaLagMessages === null
									? 'var(--sb-text-faint)'
									: partition.kafkaLagMessages > 0
										? 'var(--sb-warning)'
										: 'var(--sb-secondary)'}
								title="p{partition.partition} · Kafka lag {partition.kafkaLagMessages === null
									? 'unavailable'
									: `${formatCompact(partition.kafkaLagMessages)} messages`}"
								></span>
							{/each}
						</div>
					{:else}
						{@const behind = source.live.partitions.filter(
							(partition) => partition.kafkaLagMessages !== null && partition.kafkaLagMessages > 0
						).length}
						<span class="text-muted-foreground whitespace-nowrap font-mono text-[10.5px]">
							{source.live.partitions.length} partitions
							{#if behind}<span style:color="var(--sb-warning)"> · {behind} behind</span>{/if}
						</span>
					{/if}
					{#if source.live.partitions.length > 0 && source.live.partitions.length <= PARTITION_TICK_LIMIT}
						{@const behind = source.live.partitions.filter(
							(partition) => partition.kafkaLagMessages !== null && partition.kafkaLagMessages > 0
						).length}
						<div class="text-muted-foreground pt-1 font-mono text-[10px]">
							{source.live.partitions.length - behind}/{source.live.partitions.length} caught up
							{#if behind}<span style:color="var(--sb-warning)"> · {behind} behind</span>{/if}
						</div>
					{/if}
				</div>

				<div class="ml-auto shrink-0 text-right">
					<div class="font-mono text-[11px]">{formatCompact(source.live.rows)} rows</div>
					<div
						class="font-mono text-[10px]"
						style:color={source.retentionDays === null
							? 'var(--sb-success)'
							: 'var(--muted-foreground)'}
					>
						{source.retentionDays === null ? 'no TTL' : `${source.retentionDays}d horizon`}
					</div>
				</div>
			</div>
		{/each}

		{#if sortedSources.length > SOURCE_VISIBLE_LIMIT}
			<div class="px-2 py-1.5">
				<Button variant="ghost" size="sm" onclick={() => (showAllSources = !showAllSources)}>{showAllSources ? 'Show fewer' : `Show ${hiddenSourceCount} more sources`}</Button>
			</div>
		{/if}
	</div>
</Panel>
</section>
