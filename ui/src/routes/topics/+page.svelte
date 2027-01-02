<script lang="ts">
	import { base } from '$app/paths';
	import { plural } from '@sqlstack/ui-kit/counts';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import ListTreeIcon from '@lucide/svelte/icons/list-tree';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatInteger } from '$lib/formatting/main/format-integer';
	import { createTopicBrowserState } from '$lib/topic-browser/main/create-topic-browser-state.svelte';
	import type { TopicItem } from '$lib/topic-browser/types';

	type TopicFilter = 'all' | 'managed' | 'unmanaged' | 'internal';

	const topicsStore = createTopicBrowserState();
	let query = $state<string>('');
	// Managed topics are the point of this page; the rest of the cluster's
	// topics are one tab away. Internal topics are a further cut of the unmanaged ones.
	let filter = $state<TopicFilter>('managed');

	const payload = $derived(topicsStore.payload);
	const error = $derived(topicsStore.error);
	const loading = $derived(topicsStore.loading);
	const pendingBrokers = $derived.by((): string[] => payload?.pendingBrokers ?? []);

	// The store keeps the last inventory across navigations, so this mount
	// renders instantly from cache and revalidates in place. While brokers are
	// still pending server-side, a short follow-up poll fills the gaps.
	$effect(() => topicsStore.start());

	function topicKind(topic: TopicItem): Exclude<TopicFilter, 'all'> {
		if (topic.sources.length > 0) return 'managed';
		return topic.internal ? 'internal' : 'unmanaged';
	}

	const allTopics = $derived.by((): TopicItem[] => payload?.topics ?? []);
	const kindCounts = $derived.by((): Record<TopicFilter, number> => {
		const counts: Record<TopicFilter, number> = { all: allTopics.length, managed: 0, unmanaged: 0, internal: 0 };
		for (const topic of allTopics) counts[topicKind(topic)] += 1;
		return counts;
	});
	const visibleTopics = $derived.by((): TopicItem[] => {
		const needle: string = query.trim().toLowerCase();
		return allTopics
			.filter((topic) => filter === 'all' || topicKind(topic) === filter)
			.filter((topic) => needle === '' || topic.name.toLowerCase().includes(needle));
	});
	const totalPartitions = $derived(
		visibleTopics.reduce((sum, topic) => sum + (topic.partitions ?? 0), 0)
	);
	const columns: TableColumn[] = [
		{ id: 'topic', label: 'Topic', minWidth: 320, truncate: false },
		{ id: 'partitions', label: 'Partitions', width: '100px', align: 'right' },
		{ id: 'replication', label: 'Replication', width: '100px', align: 'right' },
		{ id: 'source', label: 'Source', minWidth: 180, truncate: false },
		{ id: 'lag', label: 'Landing lag', width: '120px', title: 'From the warehouse; managed topics only' },
		{ id: 'rows', label: 'Retained rows', width: '130px', align: 'right', title: 'From the warehouse; managed topics only' },
		{ id: 'size', label: 'Retained size', width: '130px', align: 'right', title: 'From the warehouse; managed topics only' }
	];
</script>

<AppTopbar title="Topics" onrefresh={() => topicsStore.refresh()} />

{#if payload && !payload.available}
	<div class="unavailable">
		<PanelNote>{payload.reason}</PanelNote>
	</div>
{:else}
	<ListToolbar
		bind:query
		loading={payload === null}
		placeholder="Search topics"
		total="{visibleTopics.length} of {plural(allTopics.length, 'topic')} · {plural(totalPartitions, 'partition')}"
	>
		{#snippet filters()}
			<SegmentedFilter
				bind:value={filter}
				loading={payload === null}
				label="Filter topics"
				options={[
					{ value: 'all', label: 'All', count: kindCounts.all },
					{ value: 'managed', label: 'Managed', count: kindCounts.managed, title: 'Managed by SQLTide' },
					{ value: 'unmanaged', label: 'Unmanaged', count: kindCounts.unmanaged },
					{ value: 'internal', label: 'Internal', count: kindCounts.internal }
				]}
			/>
		{/snippet}
	</ListToolbar>

	{#if error || pendingBrokers.length > 0}
		<div class="notes">
			{#if error}<PanelNote error>{error}</PanelNote>{/if}
			{#if pendingBrokers.length > 0}<PanelNote>Reading {pendingBrokers.join(', ')}…</PanelNote>{/if}
		</div>
	{/if}

	<DataTable phone={{ topic: 'title', source: 'wide' }}
		{columns}
		rows={visibleTopics}
		key={(topic) => topic.name}
		loading={loading && !payload}
		empty="No topics match"
		label="Topics"
		class="static"
	>
		{#snippet row(topic)}
			<tr>
				<td>
					<div class="cell-name">
						<ListTreeIcon size={15} strokeWidth={1.75} />
						<div class="min-w-0">
							{#if topic.sources.length > 0}
								<a href="{base}/sources/{topic.sources[0].name}/messages" title="Browse landed messages">{topic.name}</a>
							{:else}
								<strong title={topic.name}>{topic.name}</strong>
							{/if}
						</div>
						{#if topic.internal}<span class="sb-tag">Internal</span>{/if}
					</div>
				</td>
				<td class="muted">{topic.partitions === null ? '—' : formatInteger(topic.partitions)}</td>
				<td class="muted">{topic.replicationFactor === null ? '—' : topic.replicationFactor}</td>
				<td>
					{#if topic.sources.length === 0}
						<span class="muted">Not managed</span>
					{:else}
						{#each topic.sources as sourceLink, index (sourceLink.name)}{#if index > 0},
							{/if}<a class="link" href="{base}/sources/{sourceLink.name}/messages" title="Browse landed messages">{sourceLink.name}</a>{/each}
					{/if}
				</td>
				<td>
					{#if topic.lagMessages === null}
						<span class="muted">—</span>
					{:else}
						<StatusLabel
							muted
							tone={topic.lagMessages > 0 ? 'var(--sb-warning)' : 'var(--sb-success)'}
							label="{formatCompact(topic.lagMessages)} msg"
						/>
					{/if}
				</td>
				<td class="muted">{topic.retainedRows === null ? '—' : formatCompact(topic.retainedRows)}</td>
				<td class="muted">{topic.retainedBytes === null ? '—' : formatBytes(topic.retainedBytes)}</td>
			</tr>
		{/snippet}
	</DataTable>
{/if}

<style>
	.notes {
		display: grid;
		gap: 4px;
		padding: 8px 20px;
		border-bottom: 1px solid var(--border);
	}
	.unavailable {
		padding: 24px 20px;
		text-align: center;
	}
</style>
