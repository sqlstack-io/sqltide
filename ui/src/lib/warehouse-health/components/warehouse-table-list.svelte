<script lang="ts">
	// Some of the warehouse's largest tables: the model or source a table belongs to, its rows and its size on disk.
	import { base } from '$app/paths';
	import BreakableName from '@sqlstack/ui-kit/breakable-name.svelte';
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import type { WarehouseTableRow } from '$lib/warehouse-health/types';

	let { rows, label, empty }: { rows: WarehouseTableRow[]; label: string; empty: string } = $props();

	// Three columns, so the list fits a phone: the count of data parts sits under the size they hold.
	const columns: TableColumn[] = [
		{ id: 'table', label: 'Table', minWidth: 130, truncate: false },
		{ id: 'rows', label: 'Rows', width: '92px', align: 'right' },
		{ id: 'disk', label: 'On disk', width: '92px', align: 'right', title: 'Size on disk, and the active data parts that hold it' }
	];
</script>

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
		</tr>
	{/snippet}
</DataTable>

<style>
	/* A name breaks onto the next line; it is never cut. */
	.wrap {
		white-space: normal;
	}
</style>
