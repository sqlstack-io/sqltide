<script lang="ts">
	import { base } from '$app/paths';
	import Checkbox from '@sqlstack/ui-kit/checkbox/checkbox.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import { formatBytes } from '$lib/formatting/main/format-bytes';
	import { formatCompact } from '$lib/formatting/main/format-compact';
	import { formatInteger } from '$lib/formatting/main/format-integer';
	import { createTopicBrowserState } from '$lib/topic-browser/main/create-topic-browser-state.svelte';
	import type { TopicItem } from '$lib/topic-browser/types';

	const topicsStore = createTopicBrowserState();
	let query = $state<string>('');
	// Managed topics are the point of this page; the full cluster inventory is
	// opt-in noise. Internal topics are a further cut within unmanaged ones.
	let showUnmanaged = $state<boolean>(false);
	let showInternal = $state<boolean>(false);

	const payload = $derived(topicsStore.payload);
	const error = $derived(topicsStore.error);
	const loading = $derived(topicsStore.loading);

	// The store keeps the last inventory across navigations, so this mount
	// renders instantly from cache and revalidates in place. While brokers are
	// still pending server-side, a short follow-up poll fills the gaps.
	$effect(() => topicsStore.start());

	const visibleTopics = $derived.by((): TopicItem[] => {
		const topics: TopicItem[] = payload?.topics ?? [];
		const needle: string = query.trim().toLowerCase();
		return topics
			.filter((topic) => showUnmanaged || topic.sources.length > 0)
			.filter((topic) => showInternal || !topic.internal)
			.filter((topic) => needle === '' || topic.name.toLowerCase().includes(needle));
	});
	const unmanagedCount = $derived(
		(payload?.topics ?? []).filter((topic) => topic.sources.length === 0 && !topic.internal)
			.length
	);
	const totalPartitions = $derived(
		visibleTopics.reduce((sum, topic) => sum + (topic.partitions ?? 0), 0)
	);
	const columns: TableColumn[] = [
		{ id: 'topic', label: 'Topic', minWidth: 220 },
		{ id: 'partitions', label: 'Partitions', width: '100px', align: 'right' },
		{ id: 'replication', label: 'Replication', width: '100px', align: 'right' },
		{ id: 'source', label: 'Source', minWidth: 180 },
		{ id: 'lag', label: 'Landing lag', width: '120px', align: 'right', title: 'From the warehouse; managed topics only' },
		{ id: 'rows', label: 'Retained rows', width: '130px', align: 'right', title: 'From the warehouse; managed topics only' },
		{ id: 'size', label: 'Retained size', width: '130px', align: 'right', title: 'From the warehouse; managed topics only' }
	];
	const managedCount = $derived(
		visibleTopics.filter((topic) => topic.sources.length > 0).length
	);
</script>

<AppTopbar title="Topics" onrefresh={() => topicsStore.refresh()} />

<div class="min-h-0 flex-1 overflow-auto">
	<div class="flex flex-col gap-3 px-[18px] py-3">
		{#if payload && !payload.available}
			<div class="rounded-[4px] border border-border px-4 py-6 text-center">
				<p class="text-muted-foreground text-[13px]">{payload.reason}</p>
			</div>
		{:else}
			<!-- totals strip -->
			<div class="flex flex-wrap items-center gap-5 rounded-[4px] border border-border px-4 py-3">
				<div>
					<div class="font-display text-[20px] font-semibold leading-none">
						{formatInteger(visibleTopics.length)}
					</div>
					<div class="text-muted-foreground pt-1 text-[12px] font-medium">
						Topics
					</div>
				</div>
				<div>
					<div class="font-display text-[20px] font-semibold leading-none">
						{formatInteger(totalPartitions)}
					</div>
					<div class="text-muted-foreground pt-1 text-[12px] font-medium">
						Partitions
					</div>
				</div>
				<div>
					<div class="font-display text-[20px] font-semibold leading-none">
						{formatInteger(managedCount)}
					</div>
					<div class="text-muted-foreground pt-1 text-[12px] font-medium">
						Managed by SQLTide
					</div>
				</div>
				{#if payload && payload.pendingBrokers.length > 0}
					<span class="text-muted-foreground text-[12px]">
						Reading {payload.pendingBrokers.join(', ')}…
					</span>
				{/if}
			</div>

			{#if error}
				<div
					class="rounded-[4px] border px-3 py-2 font-mono text-[11.5px]"
					style:border-color="var(--sb-danger)"
					style:color="var(--sb-danger)"
				>
					{error}
				</div>
			{/if}

			<div class="flex flex-wrap items-center gap-3">
				<input
					bind:value={query}
					placeholder="Search topics"
					aria-label="Search topics"
					class="bg-[var(--sb-inset)] w-[240px] max-w-full rounded-[var(--radius)] border border-border px-2.5 py-1 text-[12.5px] outline-none focus:border-[var(--primary)]"
				/>
				<label class="text-muted-foreground flex items-center gap-2 text-[12.5px]">
					<Checkbox bind:checked={showUnmanaged} aria-label="Unmanaged topics ({formatInteger(unmanagedCount)})" />
					Unmanaged topics ({formatInteger(unmanagedCount)})
				</label>
				{#if showUnmanaged}
					<label class="text-muted-foreground flex items-center gap-2 text-[12.5px]">
						<Checkbox bind:checked={showInternal} aria-label="Internal topics" /> Internal topics
					</label>
				{/if}
			</div>

			<div class="overflow-hidden rounded-[var(--radius)] border border-border">
				<DataTable
					{columns}
					rows={visibleTopics}
					key={(topic) => topic.name}
					loading={loading && !payload}
					empty="No topics match"
					label="Topics"
					class="static"
					embedded
				>
					{#snippet row(topic)}
						<tr>
							<td class="code text-[11.5px]">
								{#if topic.sources.length > 0}
									<a
										href="{base}/sources/{topic.sources[0].name}/messages"
										class="text-primary hover:underline"
										title="Browse landed messages">{topic.name}</a
									>
								{:else}
									{topic.name}
								{/if}
								{#if topic.internal}<span class="sb-tag ml-1.5">Internal</span>{/if}
							</td>
							<td class="text-muted-foreground code text-[11.5px]"
								>{topic.partitions === null ? '—' : formatInteger(topic.partitions)}</td
							>
							<td class="text-muted-foreground code text-[11.5px]"
								>{topic.replicationFactor === null ? '—' : topic.replicationFactor}</td
							>
							<td>
								{#if topic.sources.length === 0}
									<span class="text-[var(--sb-text-faint)] text-[12px]">Not managed</span>
								{:else}
									{#each topic.sources as sourceLink (sourceLink.name)}
										<a
											href="{base}/sources/{sourceLink.name}/messages"
											class="text-primary code mr-2 text-[11.5px] hover:underline"
											title="Browse landed messages">{sourceLink.name}</a
										>
									{/each}
								{/if}
							</td>
							<td class="code text-[11.5px]">
								{#if topic.lagMessages === null}
									<span class="text-[var(--sb-text-faint)]">—</span>
								{:else}
									<span
										style:color={topic.lagMessages > 0
											? 'var(--sb-warning)'
											: 'var(--foreground)'}>{formatCompact(topic.lagMessages)} msg</span
									>
								{/if}
							</td>
							<td class="text-muted-foreground code text-[11.5px]"
								>{topic.retainedRows === null ? '—' : formatCompact(topic.retainedRows)}</td
							>
							<td class="text-muted-foreground code text-[11.5px]"
								>{topic.retainedBytes === null ? '—' : formatBytes(topic.retainedBytes)}</td
							>
						</tr>
					{/snippet}
				</DataTable>
			</div>
		{/if}
	</div>
</div>
