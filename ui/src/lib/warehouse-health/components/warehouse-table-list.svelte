<script lang="ts">
	// Some of the warehouse's largest tables: the model or source a table belongs to, its rows and its size on disk.
	import { base } from '$app/paths';
	import BreakableName from '@sqlstack/ui-kit/breakable-name.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { WarehouseTableRow } from '$lib/warehouse-health/types';
	import { warehouseTableColumns } from '$lib/warehouse-health/main/_warehouse-table-columns';

	let { rows, label, empty }: { rows: WarehouseTableRow[]; label: string; empty: string } = $props();

	// The list's own width decides its columns: numbers beside the names on a wide list, names flexing on a narrow one.
	let available = $state<number>(0);
	const columns = $derived(warehouseTableColumns(rows, available));
</script>

<div bind:clientWidth={available}>
<DataTable {columns} {rows} key={(table: WarehouseTableRow) => table.key} {empty} {label} embedded class="static compact framed">
	{#snippet row(table: WarehouseTableRow)}
		<tr>
			<td>
				{#if table.href}<a class="link" href="{base}{table.href}"><BreakableName text={table.name} /></a>{:else}<span class="code"><BreakableName text={table.name} /></span>{/if}
				{#if table.detail}<div class="cell-desc wrap"><BreakableName text={table.detail} /></div>{/if}
			</td>
			<td class="num">{table.rows}</td>
			<td class="num">
				{table.size}
				{#if table.parts}<div class="cell-desc">{table.parts}</div>{/if}
			</td>
			{#if columns.length > 3}<td></td>{/if}
		</tr>
	{/snippet}
</DataTable>
</div>

<style>
	/* A name breaks onto the next line; it is never cut. */
	/* Two classes, so this beats the shared list's one-line rule whichever stylesheet loads last. */
	.cell-desc.wrap {
		white-space: normal;
	}
</style>
