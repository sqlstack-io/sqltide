<script lang="ts">
	// Is the warehouse healthy, and what is using it: what can fill up, the server's own facts, and its largest tables.
	import KeyValues from '@sqlstack/ui-kit/key-values.svelte';
	import PageBody from '@sqlstack/ui-kit/page-body.svelte';
	import Panel from '@sqlstack/ui-kit/panel.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import type { Project } from '$lib/domain/types';
	import type { WarehouseHealth } from '$lib/warehouse-health/types';
	import { getProject } from '$lib/api/main/project/get-project';
	import { formatAgo } from '$lib/formatting/main/format-ago';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import WarehouseCapacityTable from '$lib/warehouse-health/components/warehouse-capacity-table.svelte';
	import WarehouseHealthStatus from '$lib/warehouse-health/components/warehouse-health-status.svelte';
	import WarehouseTableList from '$lib/warehouse-health/components/warehouse-table-list.svelte';
	import { warehouseCapacityHelp } from '$lib/warehouse-health/main/warehouse-capacity-help';
	import { warehouseCapacityRows } from '$lib/warehouse-health/main/warehouse-capacity-rows';
	import { warehouseHealthNotes } from '$lib/warehouse-health/main/warehouse-health-notes';
	import { warehouseServerFacts } from '$lib/warehouse-health/main/warehouse-server-facts';
	import { warehouseTableGroups } from '$lib/warehouse-health/main/warehouse-table-groups';

	const project: Project = getProject();
	const health = $derived<WarehouseHealth | null>(project.warehouseHealth);
	const tables = $derived(warehouseTableGroups(health?.tables ?? [], project));
</script>

<AppTopbar title="Warehouse" />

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
			{@const facts = warehouseServerFacts(health)}
			<div class="page">
				<Panel title="Capacity" note="Measured {formatAgo(health.measuredAt, project.capturedAt)} · {health.collectionDurationMs} ms" help={warehouseCapacityHelp(health)}>
					{#snippet actions()}<WarehouseHealthStatus status={health.status} />{/snippet}
					{#each warehouseHealthNotes(health) as note (note)}
						<div class="note"><PanelNote>{note}</PanelNote></div>
					{/each}
					<WarehouseCapacityTable rows={warehouseCapacityRows(health)} />
				</Panel>

				<div class="pair">
					<Panel title="Server"><KeyValues rows={facts.server} /></Panel>
					<Panel title="Activity now"><KeyValues rows={facts.activity} /></Panel>
				</div>

				<Panel title="Largest tables" note="Among the 10 largest on disk">
					<WarehouseTableList rows={tables.project} label="Largest tables" empty={health.tables === null ? 'The warehouse did not report table sizes.' : 'No project table is among the largest.'} />
				</Panel>

				{#if tables.internal.length > 0}
					<Panel title="SQLTide's own tables" note="Run history, check results, sensor state">
						<WarehouseTableList rows={tables.internal} label="SQLTide's own tables" empty="" />
					</Panel>
				{/if}
			</div>
		{/if}
	</PageBody>
</div>

<style>
	/* The page keeps a reading width, so a number stays near the name it belongs to on a wide screen. */
	.page {
		max-width: 820px;
	}
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 0 48px;
	}
	.note {
		margin-bottom: 8px;
	}
</style>
