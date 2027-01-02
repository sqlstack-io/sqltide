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
	import { wrappingFactRows } from '$lib/warehouse-health/main/wrapping-fact-rows';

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
				<div class="top">
					<Panel title="Capacity" note="Measured {formatAgo(health.measuredAt, project.capturedAt)} · {health.collectionDurationMs} ms" help={warehouseCapacityHelp(health)}>
						{#snippet actions()}<WarehouseHealthStatus status={health.status} />{/snippet}
						{#each warehouseHealthNotes(health) as note (note)}
							<div class="note"><PanelNote>{note}</PanelNote></div>
						{/each}
						<WarehouseCapacityTable rows={warehouseCapacityRows(health)} />
					</Panel>
					<Panel title="Server"><KeyValues rows={wrappingFactRows(facts.server)} /></Panel>
					<Panel title="Activity now"><KeyValues rows={wrappingFactRows(facts.activity)} /></Panel>
				</div>

				<div class="tables" class:single={tables.internal.length === 0}>
					<Panel title="Largest tables" note="Among the 10 largest on disk">
						<WarehouseTableList rows={tables.project} label="Largest tables" empty={health.tables === null ? 'The warehouse did not report table sizes.' : 'No project table is among the largest.'} />
					</Panel>
					{#if tables.internal.length > 0}
						<Panel title="SQLTide's own tables" note="Run history, check results, sensor state">
							<WarehouseTableList rows={tables.internal} label="SQLTide's own tables" empty="" />
						</Panel>
					{/if}
				</div>
			</div>
		{/if}
	</PageBody>
</div>

<style>
	/* The page is as wide as the window gives it, like the list pages. Its blocks sit side by side where they fit
	   and stack as the page narrows, by the page's own width. */
	.page {
		container-type: inline-size;
	}
	.top,
	.tables {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0 48px;
	}
	.top > :global(:first-child) {
		grid-column: 1 / -1;
	}
	@container (min-width: 720px) {
		.top {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@container (min-width: 1100px) {
		.tables:not(.single) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	/* Three across only where a fact list keeps a version or a memory reading on one line. */
	@container (min-width: 1400px) {
		/* Four equal columns, Capacity over two, so its edge lines up with the first table's under it. */
		.top {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
		.top > :global(:first-child) {
			grid-column: span 2;
		}
	}
	.note {
		margin-bottom: 8px;
	}
</style>
