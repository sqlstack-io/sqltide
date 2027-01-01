<script lang="ts">
	import KeyValues from '@sqlstack/ui-kit/key-values.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import PageBody from '@sqlstack/ui-kit/page-body.svelte';
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import type { Project } from '$lib/domain/types';
	import type { WarehouseDiskHealth, WarehouseHealth } from '$lib/warehouse-health/types';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import { formatDuration } from '$lib/formatting/main/format-duration';
	import { formatInteger } from '$lib/formatting/main/format-integer';
	import { formatPercent } from '$lib/formatting/main/format-percent';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import WarehouseHealthStatus from '$lib/warehouse-health/components/warehouse-health-status.svelte';
	import { formatWarehouseBytes } from '$lib/warehouse-health/main/format-warehouse-bytes';
	import { warehouseHealthTone } from '$lib/warehouse-health/main/warehouse-health-tone';
	import { warehouseHealthSummary } from '$lib/warehouse-health/main/warehouse-health-summary';

	const project: Project = getProject();
	const health = $derived<WarehouseHealth | null>(project.warehouseHealth);

	const tableColumns: TableColumn[] = [
		{ id: 'table', label: 'Table', minWidth: 240, truncate: false },
		{ id: 'rows', label: 'Rows', width: '140px', align: 'right' },
		{ id: 'disk', label: 'Disk', width: '120px', align: 'right' },
		{ id: 'parts', label: 'Active parts', width: '120px', align: 'right' }
	];

	function availableFraction(disk: WarehouseDiskHealth): number | null {
		return disk.totalBytes !== null && disk.totalBytes > 0 && disk.unreservedBytes !== null
			? disk.unreservedBytes / disk.totalBytes
			: null;
	}

	function count(value: number | null | undefined): string {
		return value === null || value === undefined ? '—' : formatInteger(value);
	}
</script>

<AppTopbar title="Warehouse" />

{#snippet finding()}<span class="wrap">{health === null ? '' : warehouseHealthSummary(health)}</span>{/snippet}

<div class="min-h-0 flex-1 flex flex-col" data-testid="warehouse-health-page">
	<PageBody>
		{#if health === null}
			<Panel title="Diagnostics unavailable">
				<PanelNote>
					The current state snapshot does not contain warehouse diagnostics. Refresh the snapshot or check whether
					this adapter supports operational health reads.
				</PanelNote>
			</Panel>
		{:else}
			{@const summary = warehouseHealthSummary(health)}
			<Panel
				title="Status"
				help="Read-only diagnostics from the warehouse's system tables, measured once per snapshot. SQLTide keeps no metric history and changes nothing."
			>
				{#snippet actions()}<WarehouseHealthStatus status={health.status} />{/snippet}
				<KeyValues
					rows={[
						{ label: 'Measured', value: `${formatAgo(health.measuredAt, project.capturedAt)} · ${health.collectionDurationMs} ms`, title: health.measuredAt },
						...(summary !== null ? [{ label: 'Finding', title: summary, content: finding }] : []),
						...(health.stale ? [{ label: 'Evidence', value: 'Showing the last usable evidence', tone: 'var(--sb-warning)' }] : [])
					]}
				/>
				{#each health.warnings as warning, i (i)}
					<div class="note"><PanelNote>{warning}</PanelNote></div>
				{/each}
			</Panel>

			<Panel title="Capacity">
				{#if health.disks.length === 0}
					<PanelNote>No usable disk evidence was returned.</PanelNote>
				{:else}
					<div class="grid" style:--min="260px">
						{#each health.disks as disk (disk.name)}
							{@const available = availableFraction(disk)}
							{#snippet status()}<WarehouseHealthStatus status={disk.status} />{/snippet}
							{#snippet path()}<span class="wrap">{disk.path ?? 'path unavailable'}</span>{/snippet}
							<div class="block">
								<div class="bar">
									<div
										style:width={`${Math.max(0, Math.min(1, available ?? 0)) * 100}%`}
										style:background={warehouseHealthTone(disk.status)}
									></div>
								</div>
								<KeyValues
									rows={[
										{ label: 'Disk', value: disk.name, mono: true },
										{ label: 'Type', value: disk.type ?? 'Unknown type', mono: true },
										{ label: 'Status', content: status },
										{
											label: 'Available',
											value: `${formatWarehouseBytes(disk.unreservedBytes)} · ${available === null ? 'unknown share' : formatPercent(available)}`,
											mono: true
										},
										{ label: 'Free', value: formatWarehouseBytes(disk.freeBytes), mono: true },
										{ label: 'Total', value: formatWarehouseBytes(disk.totalBytes), mono: true },
										{ label: 'Path', title: disk.path ?? undefined, mono: true, content: path }
									]}
								/>
							</div>
						{/each}
					</div>
				{/if}
			</Panel>

			<div class="grid" style:--min="220px">
				<Panel title="Main-path inodes">
					{#snippet actions()}<WarehouseHealthStatus status={health.inodes.status} />{/snippet}
					<div class="figure">{count(health.inodes.free)} <span>free</span></div>
					<KeyValues rows={[{ label: 'Total', value: count(health.inodes.total), mono: true }]} />
				</Panel>

				<Panel title="Memory context">
					<div class="figure">{formatWarehouseBytes(health.memory?.residentBytes ?? null)} <span>ClickHouse server RSS</span></div>
					<KeyValues
						rows={[
							health.memory === null
								? { label: 'Context', value: 'Memory context unavailable' }
								: health.memory.basis === 'cgroup'
									? { label: 'Cgroup', value: `${formatWarehouseBytes(health.memory.cgroupUsedBytes)} / ${formatWarehouseBytes(health.memory.cgroupLimitBytes)}`, mono: true }
									: { label: 'Host memory', value: formatWarehouseBytes(health.memory.hostTotalBytes), mono: true }
						]}
					/>
				</Panel>

				<Panel title="Current activity">
					<KeyValues
						rows={[
							{ label: 'Active queries', value: count(health.activity?.activeQueries), mono: true },
							{ label: 'Active merges', value: count(health.activity?.activeMerges), mono: true },
							{ label: 'Pending mutations', value: count(health.activity?.incompleteMutations), mono: true }
						]}
					/>
				</Panel>

				<Panel title="Server">
					<div class="figure">{health.uptimeSeconds === null ? '—' : formatDuration(health.uptimeSeconds)} <span>uptime</span></div>
					<KeyValues
						rows={[
							{ label: 'Adapter', value: `${health.adapter}${health.version ? ` ${health.version}` : ''}`, mono: true },
							{ label: 'Database', value: health.database, mono: true }
						]}
					/>
				</Panel>
			</div>

			<Panel title="Largest tables" note="Active parts in {health.database}">
				<DataTable
					columns={tableColumns}
					rows={health.tables ?? []}
					key={(table) => table.name}
					empty={health.tables === null ? 'Project table footprint is unavailable.' : 'No active MergeTree parts in this database.'}
					label="Largest tables"
					embedded
					class="static framed"
				>
					{#snippet row(table)}
						<tr>
							<td class="code">{table.name}</td>
							<td class="code">{count(table.rows)}</td>
							<td class="code">{formatWarehouseBytes(table.bytesOnDisk)}</td>
							<td class="code">{count(table.activeParts)}</td>
						</tr>
					{/snippet}
				</DataTable>
			</Panel>
		{/if}
	</PageBody>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(var(--min), 1fr));
		gap: 0 32px;
	}
	.block {
		margin-bottom: 16px;
	}
	/* The share of the disk still available, in the disk's status colour. */
	.bar {
		height: 8px;
		margin-bottom: 10px;
		overflow: hidden;
		border-radius: 2px;
		background: var(--sb-hover);
	}
	.bar > div {
		height: 100%;
	}
	/* The panel's headline number, with its unit beside it. */
	.figure {
		margin-bottom: 8px;
		font-family: var(--font-mono);
		font-size: 20px;
	}
	.figure span {
		color: var(--muted-foreground);
		font-family: var(--font-sans);
		font-size: 12px;
	}
	/* Long values, such as paths and findings, wrap rather than ending in an ellipsis. */
	.wrap {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.note {
		margin-top: 8px;
	}
</style>
