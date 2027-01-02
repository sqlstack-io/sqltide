<script lang="ts">
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import PanelNote from '@sqlstack/ui-kit/panel-note.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { plural } from '@sqlstack/ui-kit/counts';
	import { auditsPassing } from '$lib/status/main/audits-passing';
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import WorkflowIcon from '@lucide/svelte/icons/workflow';
	import { getProject } from '$lib/api/main/project/get-project';
	import { can } from '$lib/auth/main/can';
	import { modelsInPipeline } from '$lib/domain/main/lookups/models-in-pipeline';
	import { sourceByName } from '$lib/domain/main/lookups/source-by-name';
	import { anchorCount } from '$lib/domain/main/pipelines/anchor-count';
	import { pipelineFreshness } from '$lib/domain/main/pipelines/pipeline-freshness';
	import { auditCounts } from '$lib/domain/main/quality/audit-counts';
	import { auditsForModel } from '$lib/domain/main/quality/audits-for-model';
	import { formatRate } from '$lib/formatting/main/format-rate';
	import { filterPipelineRows } from '$lib/pipeline-view/main/filter-pipeline-rows';
	import type { Project } from '$lib/domain/types';
	import DestructionDialog from './destruction-dialog.svelte';
	import DestructiveActionsDrawer from './destructive-actions-drawer.svelte';
	import { createDestructionState } from './state.svelte';
	import type { PipelineModeFilter } from './types';

	const project: Project = getProject();
	const destruction = createDestructionState();
	const modeFilters: { value: PipelineModeFilter; label: string }[] = [
		{ value: 'all', label: 'All' },
		{ value: 'virtual', label: 'Virtual' },
		{ value: 'direct', label: 'Direct' }
	];
	let modeFilter = $state<PipelineModeFilter>('all');
	let searchQuery = $state<string>('');
	let selected = $state<ReadonlySet<string>>(new Set());
	let destructiveActionsOpen = $state<boolean>(false);
	let showInactivePipelines = $state<boolean>(false);

	// A pipeline is the project's real top-level unit: `sqt discover` returns
	// nothing but pipeline names, and `pipeline:<name>` is one of only two
	// selector forms. It is not a folder convention.
	const rows = $derived(
		project.pipelines.map((pipeline) => {
			const models: ReturnType<typeof modelsInPipeline> = modelsInPipeline(project, pipeline.name);
			const audits: ReturnType<typeof auditsForModel> = models.flatMap((model) => auditsForModel(project, model.name));
			return {
				pipeline,
				models,
				source: pipeline.sourceName ? sourceByName(project, pipeline.sourceName) : undefined,
				anchors: anchorCount(project, pipeline.name),
				audits: auditCounts(audits),
				freshness: pipelineFreshness(project, pipeline.name)
			};
		})
	);
	const modeFilteredRows = $derived(
		modeFilter === 'all' ? rows : rows.filter((row) => row.pipeline.mode === modeFilter)
	);
	const filteredRows = $derived(filterPipelineRows(modeFilteredRows, searchQuery));
	const filteredInactivePipelines = $derived(
		showInactivePipelines && modeFilter === 'all'
			? destruction.inactivePipelines.filter((pipeline) =>
					pipeline.name.toLowerCase().includes(searchQuery.trim().toLowerCase())
				)
			: []
	);
	const modeCounts = $derived({
		all: rows.length,
		direct: rows.filter((row) => row.pipeline.mode === 'direct').length,
		virtual: rows.filter((row) => row.pipeline.mode === 'virtual').length
	});
	const buildablePipelineNames = $derived(
		rows
			.filter((row) =>
				can(row.pipeline.mode === 'direct' ? 'build.direct.run' : 'deployment.create', row.pipeline.name)
			)
			.map((row) => row.pipeline.name)
	);
	const destroyablePipelineNames = $derived(
		[
			...rows.map((row) => row.pipeline.name),
			...destruction.inactivePipelines.map((pipeline) => pipeline.name)
		].filter((name) => can('pipeline.destroy', name))
	);
	const selectablePipelineNames = $derived(
		[
			...filteredRows
				.filter(
					(row) =>
						buildablePipelineNames.includes(row.pipeline.name) ||
						destroyablePipelineNames.includes(row.pipeline.name)
				)
				.map((row) => row.pipeline.name),
			...filteredInactivePipelines
				.filter((pipeline) => destroyablePipelineNames.includes(pipeline.name))
				.map((pipeline) => pipeline.name)
		]
	);
	const selectedBuildableNames = $derived(
		buildablePipelineNames.filter((name) => selected.has(name))
	);
	const selectedDestroyableNames = $derived(
		destroyablePipelineNames.filter((name) => selected.has(name))
	);
	const visiblePipelineNames = $derived([
		...filteredRows.map((row) => row.pipeline.name),
		...filteredInactivePipelines.map((pipeline) => pipeline.name)
	]);
	const hiddenSelectedCount = $derived(
		[...selected].filter((name) => !visiblePipelineNames.includes(name)).length
	);
	const allCurrentSelected = $derived(
		selectablePipelineNames.length > 0 &&
			selectablePipelineNames.every((name) => selected.has(name))
	);
	const someCurrentSelected = $derived(
		!allCurrentSelected && selectablePipelineNames.some((name) => selected.has(name))
	);
	const resetAllowed = $derived(can('target.reset'));
	const dependentPermissionsAvailable = $derived(
		destruction.plan?.requiredDependentPipelines.every((name) => can('pipeline.destroy', name)) ??
			true
	);

	function togglePipeline(name: string): void {
		const next: Set<string> = new Set(selected);
		if (next.has(name)) next.delete(name);
		else next.add(name);
		selected = next;
	}

	function setCurrentPipelines(names: string[], checked: boolean): void {
		const next: Set<string> = new Set(selected);
		for (const name of names) {
			if (checked) next.add(name);
			else next.delete(name);
		}
		selected = next;
	}

	function openBuildPlan(): void {
		void goto(planCommandHref({ select: [...selectedBuildableNames].sort().map((name) => `pipeline:${name}`) }));
	}

	function openDestroyPlan(): void {
		destructiveActionsOpen = false;
		void destruction.start('destroy_pipelines', selectedDestroyableNames);
	}

	function openResetPlan(): void {
		destructiveActionsOpen = false;
		void destruction.start('reset_target');
	}

	const columns: TableColumn[] = [
		{ id: 'select', label: '', width: '40px', class: 'sel', truncate: false },
		{ id: 'pipeline', label: 'Pipeline', minWidth: 240, truncate: false },
		{ id: 'source', label: 'Source', minWidth: 180, truncate: false },
		{ id: 'models', label: 'Models', width: '80px', align: 'right' },
		{ id: 'anchors', label: 'Anchors', width: '80px', align: 'right' },
		{ id: 'audits', label: 'Audits', width: '150px' },
		{ id: 'ingest', label: 'Ingest', width: '110px', align: 'right' },
		{ id: 'freshness', label: 'Freshness', width: '230px', title: 'Models by expected freshness' }
	];
	const listedCount = $derived(rows.length + (showInactivePipelines ? destruction.inactivePipelines.length : 0));
	const tableRows = $derived([
		...filteredRows.map((row) => ({ name: row.pipeline.name, row, inactive: null })),
		...filteredInactivePipelines.map((pipeline) => ({ name: pipeline.name, row: null, inactive: pipeline }))
	]);

	function setShowInactivePipelines(checked: boolean): void {
		showInactivePipelines = checked;
		if (checked) void destruction.loadInactivePipelines();
	}

	function auditTone(counts: ReturnType<typeof auditCounts>): string {
		if (counts.failing) return 'var(--sb-error)';
		if (counts.warning) return 'var(--sb-warning)';
		return counts.passing === counts.total ? 'var(--sb-success)' : 'var(--sb-text-faint)';
	}
</script>

<AppTopbar title="Pipelines" />

<div class="flex min-h-0 flex-1 flex-col">
	<ListToolbar
		bind:query={searchQuery}
		placeholder="Search pipelines"
		total="{filteredRows.length + filteredInactivePipelines.length} of {plural(listedCount, 'pipeline')}"
	>
		{#snippet filters()}
			<SegmentedFilter
				bind:value={modeFilter}
				options={modeFilters.map((filter) => ({ ...filter, count: modeCounts[filter.value] }))}
				label="Filter pipelines by mode"
			/>
			<label class="inactive-toggle">
				<input
					type="checkbox"
					class="sb-check"
					checked={showInactivePipelines}
					aria-label="Show inactive pipelines"
					onchange={(event) => setShowInactivePipelines(event.currentTarget.checked)}
				/>
				Show inactive
				{#if destruction.loadingInactivePipelines}<span class="faint">Loading…</span>{/if}
			</label>
		{/snippet}
		{#snippet actions()}
			<span class="selection" data-testid="pipeline-filter-summary">
				{#if selected.size > 0}
					{selected.size} selected{#if hiddenSelectedCount > 0} · {hiddenSelectedCount} outside filter{/if}
				{/if}
			</span>
			<Button
				variant="default"
				disabled={selectedBuildableNames.length === 0}
				title={selectedBuildableNames.length === 0
					? 'Select pipelines you have permission to build'
					: 'Review the selected pipelines in Plan'}
				onclick={openBuildPlan}
			>
				Build{selectedBuildableNames.length > 0 ? ` (${selectedBuildableNames.length})` : ''}
			</Button>
			<Button aria-label="Destructive actions…" onclick={() => (destructiveActionsOpen = true)}>
				<span class="max-md:hidden">Destructive actions…</span><span class="md:hidden">…</span>
			</Button>
		{/snippet}
	</ListToolbar>
	{#if showInactivePipelines && destruction.inactivePipelinesError}
		<div class="notes"><PanelNote error>{destruction.inactivePipelinesError}</PanelNote></div>
	{/if}
	<DataTable phone={{ select: 'select', pipeline: 'title', source: 'wide', freshness: 'wide' }}
		{columns}
		rows={tableRows}
		key={(entry) => entry.name}
		empty="No pipelines match the current filters"
		label="Pipelines"
		class="static"
	>
		{#snippet head()}
			<input
				type="checkbox"
				class="sb-check"
				checked={allCurrentSelected}
				indeterminate={someCurrentSelected}
				disabled={selectablePipelineNames.length === 0}
				aria-label="Select all actionable pipelines in the current table"
				onchange={(event) => setCurrentPipelines(selectablePipelineNames, event.currentTarget.checked)}
			/>
		{/snippet}
		{#snippet row(entry)}
			{#if entry.row}
				{@const row = entry.row}
				<tr>
					<td>
						<input
							type="checkbox"
							class="sb-check"
							checked={selected.has(row.pipeline.name)}
							disabled={!selectablePipelineNames.includes(row.pipeline.name)}
							aria-label="Select {row.pipeline.name} for an action"
							title={selectablePipelineNames.includes(row.pipeline.name)
								? undefined
								: 'Requires build or pipeline.destroy permission for this pipeline'}
							onchange={() => togglePipeline(row.pipeline.name)}
						/>
					</td>
					<td>
						<div class="cell-name">
							<WorkflowIcon size={15} strokeWidth={1.75} />
							<div class="min-w-0">
								<a href="{base}/pipelines/{row.pipeline.name}" title={row.pipeline.name}>{row.pipeline.name}</a>
								<div class="cell-desc" title={row.pipeline.directory}>{row.pipeline.directory}</div>
							</div>
						</div>
					</td>
					<td>
						{#if row.source}
							<a class="link" href="{base}/sources/{row.source.name}">{row.source.name}</a>
							<div class="cell-desc">{SOURCE_KIND_LABEL[row.source.kind]}</div>
						{:else}
							<span class="muted">View only</span>
						{/if}
					</td>
					<td class="muted">{row.models.length}</td>
					<td class="muted">{row.anchors || '—'}</td>
					<td>
						{#if row.audits.total === 0}
							<span class="muted">—</span>
						{:else if !project.checkResultsArrived}
							<span class="muted">{plural(row.audits.total, 'audit')}</span>
						{:else}
							<StatusLabel muted tone={auditTone(row.audits)} label={auditsPassing(row.audits)} />
						{/if}
					</td>
					<td class="muted">{row.source ? formatRate(row.source.live.rowsPerSecond) : '—'}</td>
					<td>
						{#if row.freshness.monitored === 0}
							<span class="muted">Not monitored</span>
						{:else}
							<div class="freshness">
								<div class="bar">
									{#each Array(row.freshness.fresh) as _, index (`f${index}`)}<i style:background="var(--sb-success)"></i>{/each}
									{#each Array(row.freshness.lagging) as _, index (`l${index}`)}<i style:background="var(--sb-warning)"></i>{/each}
									{#each Array(row.freshness.stalled) as _, index (`s${index}`)}<i style:background="var(--sb-error)"></i>{/each}
									{#each Array(row.freshness.unknown) as _, index (`u${index}`)}<i style:background="var(--sb-border-strong)" title="not monitored"></i>{/each}
								</div>
								<span class="muted"
									>{row.freshness.fresh} fresh{row.freshness.lagging ? ` · ${row.freshness.lagging} late` : ''}{row
										.freshness.stalled
										? ` · ${row.freshness.stalled} stale`
										: ''}</span
								>
							</div>
						{/if}
					</td>
				</tr>
			{:else if entry.inactive}
				{@const pipeline = entry.inactive}
				<tr class="inactive">
					<td>
						<input
							type="checkbox"
							class="sb-check"
							checked={selected.has(pipeline.name)}
							disabled={!can('pipeline.destroy', pipeline.name)}
							aria-label="Select inactive {pipeline.name} for destruction"
							onchange={() => togglePipeline(pipeline.name)}
						/>
					</td>
					<td>
						<div class="cell-name">
							<WorkflowIcon size={15} strokeWidth={1.75} />
							<div class="min-w-0">
								<strong title={pipeline.name}>{pipeline.name}</strong>
								<div class="cell-desc">Last published {pipeline.lastPublishedAt}</div>
							</div>
							<span class="sb-tag">Inactive</span>
						</div>
					</td>
					<td><span class="muted">Retained manifest</span></td>
					<td class="muted">{pipeline.modelCount}</td>
					<td class="muted">—</td>
					<td class="muted">—</td>
					<td class="muted">{pipeline.resourceCount} resources</td>
					<td><span class="muted">Not active</span></td>
				</tr>
			{/if}
		{/snippet}
	</DataTable>
</div>

<DestructiveActionsDrawer
	open={destructiveActionsOpen}
	selectedPipelineNames={selectedDestroyableNames}
	{resetAllowed}
	target={project.target}
	database={project.database}
	onOpenChange={(open) => (destructiveActionsOpen = open)}
	onReviewDestroy={openDestroyPlan}
	onReviewReset={openResetPlan}
/>

<DestructionDialog
	state={destruction}
	{dependentPermissionsAvailable}
/>

<style>
	/* The tick-box column's padding, as the shared Runs list sets it. */
	:global(.sb-list .sel) {
		padding-right: 4px !important;
		padding-left: 14px !important;
		text-align: center;
	}
	.inactive-toggle {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		margin-left: 8px;
		color: var(--muted-foreground);
		font-size: 12.5px;
	}
	.faint {
		color: var(--sb-text-faint);
	}
	.selection {
		color: var(--muted-foreground);
		font-size: 12.5px;
	}
	.notes {
		padding: 8px 20px;
		border-bottom: 1px solid var(--border);
	}
	.inactive {
		background: color-mix(in srgb, var(--destructive) 2.5%, transparent);
	}
	/* One segment per monitored model, coloured by its expected freshness. */
	.freshness {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.bar {
		display: flex;
		width: 86px;
		height: 12px;
		flex: 0 0 86px;
		gap: 2px;
		overflow: hidden;
		border-radius: 2px;
	}
	.bar i {
		flex: 1;
	}
</style>
