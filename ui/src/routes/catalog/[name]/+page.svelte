<script lang="ts">
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { base } from '$app/paths';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import { page } from '$app/state';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ReplaceIcon from '@lucide/svelte/icons/replace';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import SqlBlock from '$lib/presentation/components/sql-block.svelte';
	import StatusPill from '$lib/presentation/components/status-pill.svelte';
	import AnchorBadge from '$lib/presentation/components/anchor-badge.svelte';
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import SpanTrack from '$lib/presentation/components/span-track.svelte';
	import { getApp } from '$lib/api/main/project/get-app';
	import { getProject } from '$lib/api/main/project/get-project';
	import { modelBacking } from '$lib/catalog-view/main/model-backing';
	import { plural } from '@sqlstack/ui-kit/counts';
	import { createCatalogView } from '$lib/catalog-view/main/create-catalog-view';
	import ModelDrift from '$lib/catalog-view/components/model-drift.svelte';
	import type { Project } from '$lib/domain/types';

	const project: Project = getProject();
	const catalogView = createCatalogView();
	const modelName = $derived(page.params.name ?? '');
	const view = $derived(catalogView.modelView(project, modelName));
	const model = $derived(view.model);
	const audits = $derived(view.audits);
	const tests = $derived(view.tests);
	const source = $derived(view.source);
	const coverage = $derived(view.coverage);
	const artifacts = $derived(view.artifacts);
	const upstream = $derived(view.upstream);
	const downstream = $derived(view.downstream);
	const app = getApp();
	/** The deployment readers of this model see; null for a model built directly. */
	const backing = $derived(model ? modelBacking(app.deployments, model.relationName) : null);
</script>

<AppTopbar title={modelName}>
	<Button variant="default" href={planCommandHref({ select: [modelName] })} aria-label="Plan rebuild"><ReplaceIcon /><span class="max-md:hidden">Plan rebuild</span></Button>
</AppTopbar>

<div class="min-h-0 flex-1 overflow-y-auto">
	{#if !model}
		<div class="px-[18px] py-10 text-center">
			<p class="text-muted-foreground text-[13px]">No model named <code>{modelName}</code>.</p>
			<a href="{base}/catalog" class="text-primary mt-2 inline-block font-mono text-[11.5px]"
				>← Back to catalog</a
			>
		</div>
	{:else}
		<div class="flex items-center gap-2.5 border-b border-border px-[18px] py-2.5">
			<a
				href="{base}/catalog"
				class="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[12.5px]"
				><ArrowLeftIcon size={12} /> Catalog</a
			>
			<span class="text-[var(--sb-text-faint)]">/</span>
			<a href="{base}/pipelines/{model.pipeline}" class="text-primary font-mono text-[11px]"
				>{model.pipeline}</a
			>
			<div class="ml-auto flex items-center gap-3">
				<StatusPill status={model.status} />
				<AnchorBadge anchor={model.anchor} />
			</div>
		</div>

		<div class="grid grid-cols-1 gap-5 p-[18px] lg:grid-cols-[minmax(0,1fr)_340px]">
			<!-- main column -->
			<div class="flex min-w-0 flex-col gap-5">
				{#if model.description}
					<p class="text-muted-foreground text-[13px] leading-relaxed">{model.description}</p>
				{/if}

				<ModelDrift drift={model.live.semanticDrift} />

				<!-- All four artifacts SQLTide produces. The MV DDL in particular
				     cannot be seen from the CLI at all. -->
				<div>
					<div
						class="text-muted-foreground pb-2 text-[12px] font-medium"
					>
						SQL artifacts
					</div>
					<SqlBlock {artifacts} maxHeight="420px" caption="pipelines/{model.pipeline}/{model.name}.sql" />
				</div>

				<!-- columns -->
				<div>
					<div
						class="text-muted-foreground pb-2 text-[12px] font-medium"
					>
						Columns · exact ClickHouse types
					</div>
					<table class="sb-list static w-full text-left">
						<thead>
							<tr
								class="text-muted-foreground text-[12px] font-medium"
							>
								<th class="px-3 py-2 font-medium">Column</th>
								<th class="px-3 py-2 font-medium">Type</th>
								<th class="px-3 py-2 font-medium">Note</th>
							</tr>
						</thead>
						<tbody>
							{#each model.columns.filter((column) => column.replayRole === null) as column (column.name)}
								<tr>
									<td class="code px-3 text-[12px]">{column.name}</td>
									<td class="text-muted-foreground code px-3 text-[11.5px]">{column.type}</td>
									<td class="text-muted-foreground px-3 text-[11.5px]">{column.description ?? ''}</td>
								</tr>
							{/each}
							{#each model.columns.filter((column) => column.replayRole !== null) as column (column.name)}
								<tr class="sb-row-off">
									<td class="code px-3 text-[12px] italic">{column.name}</td>
									<td class="text-muted-foreground code px-3 text-[11.5px]">{column.type}</td>
									<td class="text-muted-foreground px-3 text-[11.5px]"
										>replay {column.replayRole}</td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>

				<!-- lineage -->
				<div class="grid grid-cols-2 gap-5">
					<div>
						<div
							class="text-muted-foreground pb-2 text-[12px] font-medium"
						>
							Upstream
						</div>
						{#if upstream.length === 0}
							<p class="text-muted-foreground text-[12px]">No references.</p>
						{/if}
						{#each upstream as ref (ref.name + ref.type)}
							<div class="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5">
								<a
									class="text-primary font-mono text-[11.5px] hover:underline"
									href={ref.isSource ? `${base}/sources/${ref.name}` : `${base}/catalog/${ref.name}`}
									>{ref.name}</a
								>
								<span
									class="ml-auto font-mono text-[10px]"
								style:color={ref.type === 'mutable_reference'
										? 'var(--sb-warning)'
										: ref.type === 'driving_input'
											? 'var(--sb-secondary)'
											: 'var(--sb-text-faint)'}>{catalogView.refTypeLabel[ref.type]}</span
								>
							</div>
						{/each}
					</div>
					<div>
						<div
							class="text-muted-foreground pb-2 text-[12px] font-medium"
						>
							Downstream
						</div>
						{#if downstream.length === 0}
							<p class="text-muted-foreground text-[12px]">
								Nothing reads this model.
							</p>
						{/if}
						{#each downstream as child (child.name)}
							<div class="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5">
								<a class="text-primary font-mono text-[11.5px] hover:underline" href="{base}/catalog/{child.name}"
									>{child.name}</a
								>
								<span class="ml-auto"><StatusPill status={child.status} /></span>
							</div>
						{/each}
					</div>
				</div>
			</div>

			<!-- right rail -->
			<div class="flex flex-col gap-5">
				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Live
					</div>
					{#if model.kind === 'view'}
						<p class="text-muted-foreground text-[11.5px]">No stored data.</p>
					{:else}
						<FactRow label="Rows" value={catalogView.formatInteger(model.live.rows)} />
						<FactRow label="Disk" value={catalogView.formatBytes(model.live.diskBytes)} />
						<FactRow label="Parts" value={String(model.live.parts)} />
						<FactRow
							label="Newest row"
							value={catalogView.formatAgo(model.live.newestRowAt, project.capturedAt)}
							title={catalogView.formatTimestamp(model.live.newestRowAt)}
						/>
						<FactRow
							label="Lag"
							value={model.live.lagSeconds === null
								? '—'
								: catalogView.formatDuration(model.live.lagSeconds)}
							tone={model.status === 'stalled'
								? 'error'
								: model.status === 'lagging'
									? 'warning'
									: 'default'}
						/>
					{/if}
					<FactRow
						label="vs compiled"
						value={model.live.inSyncWithCompiled ? 'in sync' : 'drift'}
						tone={model.live.inSyncWithCompiled ? 'success' : 'warning'}
					/>
					{#each model.live.driftReasons as reason (reason)}
						<div
							class="border-b border-[var(--border-subtle)] py-1.5 font-mono text-[10.5px] leading-relaxed"
							style:color="var(--sb-warning)"
						>
							{reason}
						</div>
					{/each}
					<FactRow
						label="Ownership"
					value={catalogView.ownershipLabel[model.live.ownership]}
						tone={model.live.ownership === 'direct' ? 'default' : 'warning'}
					/>
				</div>

				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Storage
					</div>
					<FactRow label="Kind" value={model.kind} />
					<FactRow label="Relation" value={model.relationName} mono />
					{#if backing}
						<FactRow label="Backed by" value={backing.shortId} href="{base}/deployments/{backing.deploymentId}" title="Deployment {backing.deploymentId}" mono />
						{#if backing.otherCopies}
							<FactRow label="Also retained in" value={plural(backing.otherCopies, 'other deployment')} />
						{/if}
					{/if}
					{#if model.mvRelationName}
						<FactRow label="Writing MV" value={model.mvRelationName} mono />
					{/if}
					<FactRow label="Engine" value={model.storage.engine ?? '—'} mono />
					<FactRow
						label="Order by"
						value={model.storage.orderBy.length ? model.storage.orderBy.join(', ') : '—'}
						mono
					/>
					<FactRow label="Partition by" value={model.storage.partitionBy ?? '—'} mono />
					<FactRow label="TTL" value={model.storage.ttl ?? '—'} mono />
					{#if model.storage.settings}
						{#each Object.entries(model.storage.settings) as [key, value] (key)}
							<FactRow label={key} value={value} mono />
						{/each}
					{/if}
				</div>

				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Replay
					</div>
					<div class="pb-2"><AnchorBadge anchor={model.anchor} /></div>
					<FactRow label="Driving input" value={model.drivingInput ?? 'none'} mono />
					{#if source}
						<FactRow label="Root source" value={source.name} href="{base}/sources/{source.name}" />
						<FactRow label="Boundary" value={source.boundaryMode} mono />
					{/if}
					{#if model.live.recordedCoverage}
						<FactRow
							label="Coverage from"
							value={catalogView.formatTimestamp(model.live.recordedCoverage.from)}
						/>
						<FactRow label="Coverage to" value={catalogView.formatTimestamp(model.live.recordedCoverage.to)} />
					{/if}
				</div>

				<!-- Reconstruction: the standing latent condition the CLI never reports. -->
				{#if coverage && coverage.state !== 'unknown' && source}
					<div>
						<div
							class="text-muted-foreground pb-1.5 text-[12px] font-medium"
						>
							Reconstruction
						</div>
						{#if coverage.state === 'lossless'}
							<p class="text-[11.5px]" style:color="var(--sb-success)">
								{source.name} has no TTL — fully rebuildable.
							</p>
						{:else}
							{@const domainFrom = coverage.heldFrom ?? source.live.oldestEventAt}
							<div class="flex flex-col gap-1.5 pb-2">
								<div class="text-muted-foreground flex items-baseline gap-2 font-mono text-[10px]">
									<span>source retains</span><span class="ml-auto"
										>{catalogView.formatDaySpan(coverage.retainedDays ?? 0)}</span
									>
								</div>
								<SpanTrack
									domainFrom={domainFrom}
									domainTo={project.capturedAt}
									height={14}
									bands={[
										{
											from: coverage.retainedFrom ?? domainFrom,
											to: project.capturedAt,
											colour: 'var(--sb-secondary)',
											opacity: 0.55
										}
									]}
								/>
								<div class="text-muted-foreground flex items-baseline gap-2 font-mono text-[10px]">
									<span>this model holds</span><span class="ml-auto"
										>{catalogView.formatDaySpan(coverage.heldDays ?? 0)}</span
									>
								</div>
								<SpanTrack
									domainFrom={domainFrom}
									domainTo={project.capturedAt}
									height={14}
									bands={[
										{
											from: domainFrom,
											to: project.capturedAt,
											colour: 'var(--primary)',
											opacity: 0.5
										}
									]}
								/>
							</div>
							{#if coverage.state === 'truncating'}
								<p class="text-[11.5px]" style:color="var(--sb-warning)">
									{catalogView.formatDaySpan(coverage.unreconstructableDays ?? 0)} more than {source.name} can
									rebuild
								</p>
							{:else}
								<span title="{source.name} can rebuild every day this model holds">
									<StatusLabel tone="var(--sb-success)" label="Fully rebuildable" />
								</span>
							{/if}
						{/if}
					</div>
				{/if}

				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Checks
					</div>
					{#if audits.length === 0 && tests.length === 0}
						<p class="text-muted-foreground text-[12px]">None reference this model.</p>
					{/if}
					{#each audits as audit (audit.name)}
						<div class="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5">
							<span
								class="h-1.5 w-1.5 shrink-0 rounded-[2px]"
								style:background={!audit.result
									? 'var(--border)'
									: audit.result.passed
										? 'var(--sb-success)'
										: audit.severity === 'warning'
											? 'var(--sb-warning)'
											: 'var(--sb-error)'}
							></span>
							<span class="min-w-0 font-mono text-[11px] [overflow-wrap:anywhere]">{audit.name}</span>
							{#if audit.result && !audit.result.passed}
								<span class="ml-auto shrink-0 font-mono text-[10px]" style:color="var(--sb-error)"
									>{catalogView.formatInteger(audit.result.failingRowCount)}</span
								>
							{/if}
						</div>
					{/each}
					{#each tests as test (test.name)}
						<div class="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5">
							<span
								class="h-1.5 w-1.5 shrink-0 rounded-[2px]"
								style:background={!test.result
									? 'var(--border)'
									: test.result.passed
										? 'var(--sb-success)'
										: 'var(--sb-error)'}
							></span>
							<span class="min-w-0 text-[11px] [overflow-wrap:anywhere]">{test.name}</span>
						</div>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>
