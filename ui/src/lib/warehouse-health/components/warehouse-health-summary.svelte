<script lang="ts">
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import { base } from '$app/paths';
	import type { WarehouseHealth } from '$lib/warehouse-health/types';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatInteger } from '$lib/formatting/main/format-integer';
	import { formatWarehouseBytes } from '$lib/warehouse-health/main/_format-warehouse-bytes';
	import { warehouseHealthSummary } from '$lib/warehouse-health/main/_warehouse-health-summary';
	import WarehouseHealthStatus from './warehouse-health-status.svelte';

	type Props = {
		health: WarehouseHealth | null;
		referenceTime: string;
	};

	let { health, referenceTime }: Props = $props();
	const primaryDisk = $derived.by(() => {
		if (!health) return null;
		return (
			health.disks.find((disk) => disk.status === 'critical') ??
			health.disks.find((disk) => disk.status === 'warning') ??
			health.disks.find((disk) => disk.status === 'healthy') ??
			health.disks[0] ??
			null
		);
	});
</script>

<section data-testid="warehouse-health-summary">
	<Panel title="Warehouse" note={health ? `${health.adapter}${health.version ? ` ${health.version}` : ''} · ${formatAgo(health.measuredAt, referenceTime)}` : undefined}>
	{#snippet actions()}<a href="{base}/warehouse-health" class="text-primary text-[12.5px] font-medium whitespace-nowrap hover:underline">Open warehouse →</a>{/snippet}
	<div class="rounded-[4px] border border-border">
		<div class="flex items-center gap-3 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
			{#if health}
				<WarehouseHealthStatus status={health.status} />
				{#if health.stale || warehouseHealthSummary(health) !== null}
					<span class="text-muted-foreground text-[12px]">
						{health.stale ? 'Last usable evidence. ' : ''}{warehouseHealthSummary(health) ?? ''}
					</span>
				{/if}
			{:else}
				<span class="text-muted-foreground text-[11.5px]">No warehouse diagnostics in this snapshot.</span>
			{/if}
		</div>

		{#if health}
			<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
				<div class="border-b border-[var(--border-subtle)] px-3.5 py-2.5 sm:border-r xl:border-b-0">
					<div class="text-muted-foreground text-[12px] font-medium">Available</div>
					<div class="pt-0.5 font-mono text-[13px]">{formatWarehouseBytes(primaryDisk?.unreservedBytes ?? null)}</div>
					<div class="text-muted-foreground truncate font-mono text-[10.5px]">{primaryDisk?.name ?? 'No disk evidence'}</div>
				</div>
				<div class="border-b border-[var(--border-subtle)] px-3.5 py-2.5 xl:border-r xl:border-b-0">
					<div class="text-muted-foreground text-[12px] font-medium">Inodes free</div>
					<div class="pt-0.5 font-mono text-[13px]">{health.inodes.free === null ? '—' : formatInteger(health.inodes.free)}</div>
					<div class="text-muted-foreground font-mono text-[10.5px]">main data path</div>
				</div>
				<div class="border-b border-[var(--border-subtle)] px-3.5 py-2.5 sm:border-r sm:border-b-0 xl:border-r">
					<div class="text-muted-foreground text-[12px] font-medium">Server RSS</div>
					<div class="pt-0.5 font-mono text-[13px]">{formatWarehouseBytes(health.memory?.residentBytes ?? null)}</div>
					<div class="text-muted-foreground font-mono text-[10.5px]">{health.memory === null ? 'context unavailable' : health.memory.basis === 'cgroup' ? 'cgroup context' : 'host context'}</div>
				</div>
				<div class="px-3.5 py-2.5">
					<div class="text-muted-foreground text-[12px] font-medium">Active now</div>
					<div class="pt-0.5 font-mono text-[13px]">{health.activity?.activeQueries ?? '—'} queries</div>
					<div class="text-muted-foreground font-mono text-[10.5px]">{health.activity?.activeMerges ?? '—'} merges · {health.activity?.incompleteMutations ?? '—'} mutations</div>
				</div>
			</div>
		{/if}
	</div>
	</Panel>
</section>
