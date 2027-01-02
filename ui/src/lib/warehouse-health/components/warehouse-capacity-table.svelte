<script lang="ts">
	// What can fill up: a row per disk and one for its file entries, each with a bar that fills with what is in use.
	import BreakableName from '@sqlstack/ui-kit/breakable-name.svelte';
	import HelpTip from '@sqlstack/ui-kit/help-tip.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import type { WarehouseCapacityRow } from '$lib/warehouse-health/types';
	import WarehouseHealthStatus from '$lib/warehouse-health/components/warehouse-health-status.svelte';
	import { warehouseHealthTone } from '$lib/warehouse-health/main/_warehouse-health-tone';

	let { rows }: { rows: WarehouseCapacityRow[] } = $props();

	const columns: TableColumn[] = [
		{ id: 'name', label: 'Part', width: '38%', minWidth: 120, truncate: false },
		{ id: 'used', label: 'In use and free', minWidth: 170, truncate: false }
	];
</script>

<DataTable {columns} {rows} key={(part: WarehouseCapacityRow) => part.key} empty="The warehouse reported no disks." label="Capacity" embedded class="static compact framed">
	{#snippet row(part: WarehouseCapacityRow)}
		<tr data-testid="warehouse-capacity-row">
			<td>
				<span class="part">{part.name}{#if part.help}<HelpTip text={part.help} label="About {part.name}" />{/if}</span>
				{#if part.status !== 'healthy'}<WarehouseHealthStatus status={part.status} />{/if}
				{#if part.where}<div class="cell-desc wrap"><BreakableName text={part.where} /></div>{/if}
			</td>
			<td>
				<!-- The bar fills with what is in use, in the part's status colour. An unknown share draws no bar: an empty one would read as nothing in use. -->
				{#if part.usedShare !== null}
					<div class="bar" role="meter" aria-label="{part.name} in use" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part.usedShare * 100)}>
						<div style:width={`${part.usedShare * 100}%`} style:background={warehouseHealthTone(part.status)}></div>
					</div>
				{/if}
				<span class="reading">{part.reading}</span>
				{#if part.reserved}<div class="cell-desc wrap">includes {part.reserved} reserved for writes under way</div>{/if}
			</td>
		</tr>
	{/snippet}
</DataTable>

<style>
	.part {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-right: 10px;
		font-weight: 500;
	}
	/* The bar is as wide as its column, so it ends where the reading under it may end. */
	.bar {
		height: 6px;
		margin: 3px 0 5px;
		overflow: hidden;
		border-radius: 2px;
		background: var(--sb-hover);
	}
	.bar > div {
		height: 100%;
	}
	.reading {
		font-variant-numeric: tabular-nums;
	}
	/* A path breaks onto the next line at a slash; it is never cut. */
	/* Two classes, so this beats the shared list's one-line rule whichever stylesheet loads last. */
	.cell-desc.wrap {
		white-space: normal;
	}
</style>
