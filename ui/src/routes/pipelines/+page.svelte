<script lang="ts">
	import DataTable from '@sqlstack/ui-kit/list/data-table.svelte';
	import ListToolbar from '@sqlstack/ui-kit/list/list-toolbar.svelte';
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import type { TableColumn } from '@sqlstack/ui-kit/list/table-columns';
	import { plural } from '@sqlstack/ui-kit/counts';
	import { auditsPassing } from '$lib/status/main/audits-passing';
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import Checkbox from '@sqlstack/ui-kit/checkbox/checkbox.svelte';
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
		{ value: 'direct', label: 'Direct' },
		{ value: 'virtual', label: 'Virtual' }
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
		const parameters: URLSearchParams = new URLSearchParams();
		for (const name of [...selectedBuildableNames].sort()) {
			parameters.append('select', `pipeline:${name}`);
		}
		void goto(`${base}/plan?${parameters.toString()}`);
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
		{ id: 'select', label: '', width: '44px' },
		{ id: 'pipeline', label: 'Pipeline', minWidth: 200 },
		{ id: 'mode', label: 'Mode', width: '100px' },
		{ id: 'source', label: 'Source', minWidth: 180 },
		{ id: 'boundary', label: 'Boundary', width: '110px' },
		{ id: 'models', label: 'Models', width: '80px', align: 'right' },
		{ id: 'anchors', label: 'Anchors', width: '80px', align: 'right' },
		{ id: 'audits', label: 'Audits', width: '130px' },
		{ id: 'ingest', label: 'Ingest', width: '100px' },
		{ id: 'freshness', label: 'Expected freshness', width: '200px' }
	];
	const tableRows = $derived([
		...filteredRows.map((row) => ({ name: row.pipeline.name, row, inactive: null })),
		...filteredInactivePipelines.map((pipeline) => ({ name: pipeline.name, row: null, inactive: pipeline }))
	]);

	function setShowInactivePipelines(checked: boolean): void {
		showInactivePipelines = checked;
		if (checked) void destruction.loadInactivePipelines();
	}

</script>

<AppTopbar title="Pipelines">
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
	<Button
		aria-label="Destructive actions…"
		onclick={() => (destructiveActionsOpen = true)}
	>
		<span class="max-md:hidden">Destructive actions…</span><span class="md:hidden">…</span>
	</Button>
</AppTopbar>

<div class="flex min-h-0 flex-1 flex-col">
	<ListToolbar
		bind:query={searchQuery}
		placeholder="Search pipelines"
		total={plural(filteredRows.length + filteredInactivePipelines.length, 'pipeline')}
	>
		{#snippet filters()}
			<SegmentedFilter
				bind:value={modeFilter}
				options={modeFilters.map((filter) => ({ ...filter, count: modeCounts[filter.value] }))}
				label="Filter pipelines by mode"
			/>
			<label class="text-muted-foreground flex items-center gap-2 text-[12.5px]">
				<Checkbox
					checked={showInactivePipelines}
					aria-label="Show inactive pipelines"
					onCheckedChange={(checked) => setShowInactivePipelines(checked === true)}
				/>
				<span>Show inactive</span>
				{#if destruction.loadingInactivePipelines}<span class="text-[var(--sb-text-faint)]">Loading…</span>{/if}
			</label>
		{/snippet}
		{#snippet actions()}
			<span class="text-muted-foreground text-[12.5px]" data-testid="pipeline-filter-summary">
				{#if selected.size > 0}
					{selected.size} selected{#if hiddenSelectedCount > 0} · {hiddenSelectedCount} outside filter{/if}
				{/if}
			</span>
		{/snippet}
	</ListToolbar>
	<DataTable
		{columns}
		rows={tableRows}
		key={(entry) => entry.name}
		empty="No pipelines match the current filters"
		label="Pipelines"
		class="static"
	>
		{#snippet head()}
			<Checkbox
				checked={allCurrentSelected}
				indeterminate={someCurrentSelected}
				disabled={selectablePipelineNames.length === 0}
				aria-label="Select all actionable pipelines in the current table"
				onCheckedChange={(checked) => setCurrentPipelines(selectablePipelineNames, checked === true)}
			/>
		{/snippet}
		{#snippet row(entry)}
			{#if entry.row}
				{@const row = entry.row}
				<tr>
					<td>
						<Checkbox
							checked={selected.has(row.pipeline.name)}
							disabled={!selectablePipelineNames.includes(row.pipeline.name)}
							aria-label="Select {row.pipeline.name} for an action"
							title={selectablePipelineNames.includes(row.pipeline.name)
								? undefined
								: 'Requires build or pipeline.destroy permission for this pipeline'}
							onCheckedChange={() => togglePipeline(row.pipeline.name)}
						/>
					</td>
					<td>
						<a
							href="{base}/pipelines/{row.pipeline.name}"
							class="text-primary code text-[12.5px] font-medium hover:underline"
							>{row.pipeline.name}</a
						>
						<div class="text-[var(--sb-text-faint)] code pt-0.5 text-[10.5px]">
							{row.pipeline.directory}
						</div>
					</td>
					<td>
						<span
							class="sb-tag"
							style:color={row.pipeline.mode === 'virtual'
								? 'var(--primary)'
								: 'var(--sb-text-faint)'}>{row.pipeline.mode === 'virtual' ? 'Virtual' : 'Direct'}</span
						>
					</td>
					<td>
						{#if row.source}
							<a
								href="{base}/sources/{row.source.name}"
								class="text-muted-foreground hover:text-foreground code text-[11.5px] hover:underline"
								>{row.source.name}</a
							>
							<div class="text-[var(--sb-text-faint)] pt-0.5 text-[10.5px]">
								{SOURCE_KIND_LABEL[row.source.kind]}
							</div>
						{:else}
							<span class="text-[var(--sb-text-faint)] text-[11.5px]">— view only</span>
						{/if}
					</td>
					<td>
						{#if row.pipeline.boundaryMode}
							<span class="sb-tag code">{row.pipeline.boundaryMode}</span>
						{:else}
							<span class="text-[var(--sb-text-faint)] code text-[11px]">—</span>
						{/if}
					</td>
					<td class="code text-[12px]">{row.models.length}</td>
					<td>
						<span
							class="code text-[12px]"
							style:color={row.anchors ? 'var(--sb-secondary)' : 'var(--sb-text-faint)'}
							>{row.anchors || '—'}</span
						>
					</td>
					<td>
						{#if row.audits.total === 0}
							<span class="text-[var(--sb-text-faint)] code text-[11px]">—</span>
						{:else}
							<span
								class="text-[12px]"
								style:color={row.audits.failing
									? 'var(--sb-error)'
									: row.audits.warning
										? 'var(--sb-warning)'
										: row.audits.passing === row.audits.total
											? 'var(--sb-success)'
											: 'var(--muted-foreground)'}>{auditsPassing(row.audits)}</span
							>
						{/if}
					</td>
					<td>
						{#if row.source}
							<span class="code text-[11.5px]" style:color="var(--sb-secondary)"
								>{formatRate(row.source.live.rowsPerSecond)}</span
							>
						{:else}
							<span class="text-[var(--sb-text-faint)] code text-[11px]">—</span>
						{/if}
					</td>
					<td>
						{#if row.freshness.monitored === 0}
							<span class="text-muted-foreground text-[11px]">Not monitored</span>
						{:else}
						<div class="flex items-center gap-2">
							<div class="flex h-3 w-[86px] gap-[2px] overflow-hidden rounded-[2px]">
								{#each Array(row.freshness.fresh) as _, index (`f${index}`)}
									<span class="flex-1 bg-[var(--sb-success)]"></span>
								{/each}
								{#each Array(row.freshness.lagging) as _, index (`l${index}`)}
									<span class="flex-1 bg-[var(--sb-warning)]"></span>
								{/each}
								{#each Array(row.freshness.stalled) as _, index (`s${index}`)}
									<span class="flex-1 bg-[var(--sb-error)]"></span>
								{/each}
							{#each Array(row.freshness.unknown) as _, index (`u${index}`)}
								<span class="flex-1 bg-[var(--sb-border-strong)]" title="not monitored"></span>
								{/each}
							</div>
							<span class="text-muted-foreground code text-[11px]"
								>{row.freshness.fresh} fresh{row.freshness.lagging
									? ` · ${row.freshness.lagging} late`
									: ''}{row.freshness.stalled ? ` · ${row.freshness.stalled} stale` : ''}</span
							>
						</div>
						{/if}
					</td>
				</tr>
			{:else if entry.inactive}
				{@const pipeline = entry.inactive}
				<tr class="bg-destructive/[0.025]">
					<td>
						<Checkbox
							checked={selected.has(pipeline.name)}
							disabled={!can('pipeline.destroy', pipeline.name)}
							aria-label="Select inactive {pipeline.name} for destruction"
							onCheckedChange={() => togglePipeline(pipeline.name)}
						/>
					</td>
					<td>
						<div class="code text-[12.5px] font-medium">{pipeline.name}</div>
						<div class="text-[var(--sb-text-faint)] code pt-0.5 text-[10.5px]">
							Last published {pipeline.lastPublishedAt}
						</div>
					</td>
					<td><span class="sb-tag text-destructive">Inactive</span></td>
					<td><span class="text-muted-foreground text-[11.5px]">Retained manifest</span></td>
					<td><span class="text-[var(--sb-text-faint)] code text-[11px]">—</span></td>
					<td class="code text-[12px]">{pipeline.modelCount}</td>
					<td><span class="text-[var(--sb-text-faint)] code text-[11px]">—</span></td>
					<td><span class="text-[var(--sb-text-faint)] code text-[11px]">—</span></td>
					<td><span class="code text-[11.5px]">{pipeline.resourceCount} resources</span></td>
					<td><span class="text-muted-foreground text-[11px]">Not active</span></td>
				</tr>
			{/if}
		{/snippet}
	</DataTable>
	{#if showInactivePipelines && destruction.inactivePipelinesError}
		<div class="border-t border-destructive/30 bg-destructive/5 px-[18px] py-3 font-mono text-[11px] text-destructive" role="alert">
			{destruction.inactivePipelinesError}
		</div>
	{/if}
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
