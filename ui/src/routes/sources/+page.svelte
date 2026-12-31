<script lang="ts">
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { base } from '$app/paths';
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import Sparkline from '$lib/presentation/components/sparkline.svelte';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import type { Project } from '$lib/domain/types';

	const project: Project = getProject();

	const throughputWindow = $derived(
		project.sources.find((source) => source.live.throughputWindowSeconds !== null)?.live
			.throughputWindowSeconds ?? null
	);
	const columns: TableColumn[] = $derived([
		{ id: 'source', label: 'Source', minWidth: 180 },
		{ id: 'kind', label: 'Kind', width: '120px' },
		{ id: 'origin', label: 'Origin', minWidth: 140 },
		{ id: 'boundary', label: 'Boundary', width: '110px' },
		{
			id: 'throughput',
			label: throughputWindow ? `Throughput (last ${formatDuration(throughputWindow)})` : 'Throughput',
			width: '190px'
		},
		{ id: 'lag', label: 'Kafka lag', width: '100px', align: 'right' },
		{ id: 'arrival', label: 'Last arrival', width: '110px', align: 'right' },
		{ id: 'retained', label: 'Retained', width: '100px', align: 'right' },
		{ id: 'horizon', label: 'Reconstruction horizon', width: '200px' }
	]);
</script>

<AppTopbar title="Sources" />

<DataTable
	{columns}
	rows={project.sources}
	key={(source) => source.name}
	empty="No sources."
	label="Sources"
>
			{#snippet row(source)}
				<tr>
					<td>
						<a
							href="{base}/sources/{source.name}"
							class="text-primary code text-[12.5px] font-medium hover:underline">{source.name}</a
						>
						<div class="text-[var(--sb-text-faint)] code pt-0.5 text-[10.5px]">
							{source.relationName}
						</div>
					</td>
					<td>
						<span class="sb-tag">{SOURCE_KIND_LABEL[source.kind]}</span>
						{#if source.refresh !== null}
							<div class="text-[var(--sb-text-faint)] code pt-0.5 text-[10.5px]">
								refresh every {source.refresh}
							</div>
						{/if}
					</td>
					<td class="text-muted-foreground code text-[11px]"
						>{source.topic ?? source.relationName}</td
					>
					<td><span class="sb-tag code">{source.boundaryMode}</span></td>
					<td>
						<div class="flex items-center gap-2.5">
							<Sparkline values={source.live.throughput} width={92} height={20} />
							<span class="code text-[11.5px]" style:color="var(--sb-secondary)"
								>{formatRate(source.live.rowsPerSecond)}</span
							>
						</div>
					</td>
					<td class="code text-[11.5px]">
						{#if source.live.kafkaLagMessages === null}
							<span class="text-[var(--sb-text-faint)]">—</span>
						{:else}
							<span
								style:color={source.live.kafkaLagMessages > 0
									? 'var(--sb-warning)'
									: 'var(--foreground)'}>{formatCompact(source.live.kafkaLagMessages)} msg</span
							>
						{/if}
					</td>
					<td class="code text-[11.5px]">
						{#if source.live.lastArrivalSeconds === null}
							<span class="text-[var(--sb-text-faint)]">—</span>
						{:else}
							<span
								style:color={source.live.freshness === 'stalled' ||
								source.live.freshness === 'lagging'
									? 'var(--sb-warning)'
									: 'var(--foreground)'}>{formatDuration(source.live.lastArrivalSeconds)}</span
							>
						{/if}
					</td>
					<td class="text-muted-foreground code text-[11.5px]"
						>{formatCompact(source.live.rows)}</td
					>
					<td>
						{#if source.retentionDays === null}
							<span class="code text-[11.5px]" style:color="var(--sb-success)"
								>unbounded — lossless rebuilds</span
							>
						{:else}
							<span class="code text-[11.5px]">{source.retentionDays}d</span>
							<div class="text-[var(--sb-text-faint)] pt-0.5 text-[10.5px]">
								from {formatTimestamp(source.live.oldestEventAt).slice(0, 10)}
							</div>
						{/if}
					</td>
				</tr>
			{/snippet}
</DataTable>
