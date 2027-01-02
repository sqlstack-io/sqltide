<script lang="ts">
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import { base } from '$app/paths';
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import { modelStatusLabel, modelStatusTone } from '$lib/status/constants';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import Sparkline from '$lib/presentation/components/sparkline.svelte';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { formatTimestamp } from '$lib/formatting/main/format-timestamp';
	import type { Project, Source } from '$lib/domain/types';

	const project: Project = getProject();
	let query = $state<string>('');

	const throughputWindow = $derived(
		project.sources.find((source) => source.live.throughputWindowSeconds !== null)?.live
			.throughputWindowSeconds ?? null
	);
	const columns: TableColumn[] = $derived([
		{ id: 'source', label: 'Source', minWidth: 280, truncate: false },
		{ id: 'kind', label: 'Kind', width: '150px' },
		{ id: 'origin', label: 'Origin', minWidth: 200, truncate: false },
		{ id: 'boundary', label: 'Boundary', width: '110px' },
		{
			id: 'throughput',
			label: throughputWindow ? `Throughput (last ${formatDuration(throughputWindow)})` : 'Throughput',
			width: '190px'
		},
		{ id: 'lag', label: 'Kafka lag', width: '110px' },
		{ id: 'arrival', label: 'Last arrival', width: '110px' },
		{ id: 'retained', label: 'Retained', width: '100px', align: 'right' },
		{ id: 'horizon', label: 'Reconstruction horizon', width: '220px' }
	]);
	const filtered = $derived.by((): Source[] => {
		const text: string = query.trim().toLowerCase();
		if (!text) return project.sources;
		return project.sources.filter((source) =>
			[source.name, source.relationName, source.topic ?? '', SOURCE_KIND_LABEL[source.kind] ?? source.kind].some(
				(value) => value.toLowerCase().includes(text)
			)
		);
	});
</script>

<AppTopbar title="Sources" />

<ListToolbar
	bind:query
	placeholder="Search sources"
	total="{filtered.length} of {plural(project.sources.length, 'source')}"
/>

<DataTable phone={{ source: 'title', origin: 'wide', horizon: 'wide' }}
	{columns}
	rows={filtered}
	key={(source) => source.name}
	empty={project.sources.length ? 'No sources match the search.' : 'No sources.'}
	label="Sources"
	class="static"
>
	{#snippet row(source)}
		<tr>
			<td>
				<div class="cell-name">
					<RadioIcon size={15} strokeWidth={1.75} />
					<div class="min-w-0">
						<a href="{base}/sources/{source.name}" title={source.name}>{source.name}</a>
						<div class="cell-desc" title={source.relationName}>{source.relationName}</div>
					</div>
				</div>
			</td>
			<td>
				<span class="sb-tag">{SOURCE_KIND_LABEL[source.kind]}</span>
				{#if source.refresh !== null}<div class="cell-desc">Refresh every {source.refresh}</div>{/if}
			</td>
			<td class="code muted">{source.topic ?? source.relationName}</td>
			<td><span class="sb-tag code">{source.boundaryMode}</span></td>
			<td>
				<div class="throughput">
					<Sparkline values={source.live.throughput} width={92} height={20} />
					<span class="muted">{formatRate(source.live.rowsPerSecond)}</span>
				</div>
			</td>
			<td>
				{#if source.live.kafkaLagMessages === null}
					<span class="muted">—</span>
				{:else}
					<StatusLabel
						muted
						tone={source.live.kafkaLagMessages > 0 ? 'var(--sb-warning)' : 'var(--sb-success)'}
						label="{formatCompact(source.live.kafkaLagMessages)} msg"
					/>
				{/if}
			</td>
			<td title={source.live.freshness ? modelStatusLabel[source.live.freshness] : undefined}>
				{#if source.live.lastArrivalSeconds === null}
					<span class="muted">—</span>
				{:else}
					<StatusLabel
						muted
						tone={source.live.freshness ? modelStatusTone[source.live.freshness] : 'var(--sb-text-faint)'}
						label={formatDuration(source.live.lastArrivalSeconds)}
					/>
				{/if}
			</td>
			<td class="muted">{formatCompact(source.live.rows)}</td>
			<td>
				{#if source.retentionDays === null}
					<StatusLabel muted tone="var(--sb-success)" label="Unbounded · lossless rebuilds" />
				{:else}
					<span>{source.retentionDays}d</span>
					<div class="cell-desc">From {formatTimestamp(source.live.oldestEventAt).slice(0, 10)}</div>
				{/if}
			</td>
		</tr>
	{/snippet}
</DataTable>

<style>
	.throughput {
		display: flex;
		align-items: center;
		gap: 10px;
	}
</style>
