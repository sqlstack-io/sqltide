<script lang="ts">
	import { SOURCE_KIND_LABEL } from '$lib/domain/constants';
	import Button from '@sqlstack/ui-kit/button/button.svelte';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { planCommandHref } from '$lib/plan-command/main/plan-command-href';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ReplaceIcon from '@lucide/svelte/icons/replace';
	import NetworkIcon from '@lucide/svelte/icons/network';
	import AnchorIcon from '@lucide/svelte/icons/anchor';
	import AppTopbar from '$lib/presentation/components/app-topbar.svelte';
	import PipelineGraph from '$lib/presentation/components/pipeline/pipeline-graph.svelte';
	import StatusPill from '$lib/presentation/components/status-pill.svelte';
	import FactRow from '$lib/presentation/components/fact-row.svelte';
	import Sparkline from '$lib/presentation/components/sparkline.svelte';
	import { getProject } from '$lib/api/main/project/get-project';
	import { createPipelineView } from '$lib/pipeline-view/main/create-pipeline-view';

	const project = getProject();
	const pipelineView = createPipelineView();
	const pipelineName = $derived(page.params.name ?? '');
	const snapshot = $derived(pipelineView.snapshot(project, pipelineName));
	const pipeline = $derived(snapshot.pipeline);
	const source = $derived(snapshot.source);
	const tree = $derived(snapshot.tree);
	const models = $derived(snapshot.models);
	const sideRefs = $derived(snapshot.sideReferences);

	// URL-addressable like every other view toggle, so a specific reading of a
	// pipeline is shareable. Derived from the URL and navigated with `goto` —
	// shallow `replaceState` never updates `page.url` (see Plan page note).
	const view = $derived<'tree' | 'graph'>(
		page.url.searchParams.get('view') === 'graph' ? 'graph' : 'tree'
	);

	function setView(next: 'tree' | 'graph'): void {
		const url: URL = new URL(page.url);
		if (next === 'tree') url.searchParams.delete('view');
		else url.searchParams.set('view', next);
		void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
	}
</script>

{#snippet actions()}
	<Button href="{base}/lineage?pipeline={pipelineName}"><NetworkIcon />Lineage</Button>
	<Button variant="default" href={planCommandHref({ select: [`pipeline:${pipelineName}`] })}><ReplaceIcon />Plan rebuild</Button>
{/snippet}

<AppTopbar title={pipelineName}>
	<div class="contents max-md:hidden">{@render actions()}</div>
</AppTopbar>

<div class="min-h-0 flex-1 overflow-y-auto">
	{#if !pipeline}
		<div class="px-[18px] py-10 text-center">
			<p class="text-muted-foreground text-[13px]">No pipeline named <code>{pipelineName}</code>.</p>
			<a href="{base}/pipelines" class="text-primary mt-2 inline-block font-mono text-[11.5px]"
				>← Back to pipelines</a
			>
		</div>
	{:else}
		<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border px-[18px] py-2.5">
			<a
				href="{base}/pipelines"
				class="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[12.5px]"
				><ArrowLeftIcon size={12} /> Pipelines</a
			>
			<span class="text-[var(--sb-text-faint)]">/</span>
			<span class="code min-w-0 text-[11.5px] [overflow-wrap:anywhere]">{pipeline.name}</span>
			<span class="text-[var(--sb-text-faint)] font-mono text-[11px] [overflow-wrap:anywhere] max-md:w-full md:ml-auto"
				>{pipeline.directory}</span
			>
			<div class="flex w-full flex-wrap gap-2 md:hidden">{@render actions()}</div>
		</div>

		<div class="grid grid-cols-1 gap-5 p-[18px] lg:grid-cols-[minmax(0,1fr)_320px]">
			<div class="flex min-w-0 flex-col gap-5">
				<!-- source header -->
				{#if source}
					<div class="rounded-[4px] border border-border p-3.5">
						<div class="flex flex-wrap items-start gap-4">
							<div class="min-w-[180px] flex-1">
								<div
									class="text-muted-foreground pb-1 text-[12px] font-medium"
								>
									Source
								</div>
								<a
									href="{base}/sources/{source.name}"
									class="text-primary font-mono text-[13px] font-medium [overflow-wrap:anywhere] hover:underline"
									>{source.name}</a
								>
								<div class="text-muted-foreground pt-1 font-mono text-[11px]">
									{SOURCE_KIND_LABEL[source.kind]} ·
									{source.topic ?? source.relationName} · {source.boundaryMode}
								</div>
							</div>
							<div class="shrink-0 text-right">
								<Sparkline values={source.live.throughput} width={130} height={28} />
								<div class="pt-1 font-mono text-[11px]" style:color="var(--sb-secondary)">
									{pipelineView.formatRate(source.live.rowsPerSecond)}
								</div>
							</div>
							<div class="w-[150px] shrink-0 max-sm:w-full">
								<FactRow
									label="Kafka lag"
									value={source.live.kafkaLagMessages === null
										? '—'
										: `${pipelineView.formatCompact(source.live.kafkaLagMessages)} msg`}
								/>
								<FactRow
									label="Last arrival"
									value={source.live.lastArrivalSeconds === null
										? '—'
										: `${pipelineView.formatDuration(source.live.lastArrivalSeconds)} ago`}
								/>
								<FactRow
									label="Retention"
									value={source.retentionDays === null ? 'None' : `${source.retentionDays}d`}
									tone={source.retentionDays === null ? 'success' : 'default'}
								/>
							</div>
						</div>
					</div>
				{:else}
					<div class="rounded-[4px] border border-border p-3.5">
						<div class="text-muted-foreground text-[12.5px]">View-only pipeline — no source.</div>
					</div>
				{/if}

				<!-- STREAM TREE: legible precisely because every table model has exactly
				     one driving input, making the driving graph a tree rooted at the source. -->
				<div>
					<div
						class="text-muted-foreground flex items-center gap-2 pb-2 text-[12px] font-medium"
					>
						{view === 'tree' ? 'Stream tree' : 'Pipeline graph'}
						<div class="ml-auto flex overflow-hidden rounded-[4px] border border-border">
							<button
								aria-pressed={view === 'tree'}
								class="px-2.5 py-1 font-mono text-[10px] normal-case tracking-normal transition-colors {view ===
								'tree'
									? 'bg-[var(--sb-hover)] text-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
								title="Follows the driving input"
								onclick={() => setView('tree')}>Tree</button
							>
							<button
								aria-pressed={view === 'graph'}
								class="border-l border-border px-2.5 py-1 font-mono text-[10px] normal-case tracking-normal transition-colors {view ===
								'graph'
									? 'bg-[var(--sb-hover)] text-foreground'
									: 'text-muted-foreground hover:text-foreground'}"
								title="Includes side references"
								onclick={() => setView('graph')}>Graph</button
							>
						</div>
					</div>

					{#if view === 'graph'}
						<PipelineGraph {project} {pipelineName} />
					{:else}
					<div aria-label="Stream tree" data-testid="stream-tree" class="stream-tree rounded-[4px] border border-border">
						<div class="tree-head text-muted-foreground bg-[var(--sb-surface-low)] border-b border-border py-1.5 text-[12px] font-medium">
							<span>Node</span>
							<span>Engine</span>
							<span>Relation</span>
							<span class="text-right">Rows</span>
							<span>Status</span>
							<span>Replay</span>
						</div>

						{#each tree as row (row.name)}
							<div data-node-name={row.name} class="tree-row border-b border-[var(--border-subtle)] py-2 last:border-b-0">
								<div class="tree-guides">
									{#each row.ancestorHasNext as hasNext, depth (depth)}
										<span class="sb-tree-guide {hasNext ? '' : 'sb-tree-guide-empty'}"></span>
									{/each}
									{#if row.depth > 0}
										<span class="sb-tree-guide sb-tree-guide-elbow {row.isLast ? 'sb-tree-guide-last' : ''}"></span>
									{/if}
								</div>
								<div class="tree-name code text-[12px]">
									{#if row.kind === 'source'}
										<span style:color="var(--sb-text-faint)">{row.name}</span>
									{:else if row.model}
										<a href="{base}/catalog/{row.name}" class="text-primary hover:underline">{row.name}</a>
									{/if}
								</div>
								<span class="tree-status" class:tree-blank={!row.model || row.model.status === 'unknown'}>
									{#if row.model}<StatusPill status={row.model.status} />{/if}
								</span>
								<div class="tree-meta text-muted-foreground code text-[10.5px]">
									<span class="tree-engine">
										{row.kind === 'source' ? 'SOURCE' : (row.model?.storage.engine ?? 'VIEW').replace('()', '')}
									</span>
									<span class="tree-relation">
										{row.kind === 'source' ? row.source?.relationName : row.model?.relationName}
									</span>
									<span class="tree-rows" class:tree-blank={row.model?.kind === 'view'}>
										{#if row.kind === 'source'}
											{pipelineView.formatCompact(row.source?.live.rows ?? 0)}<span class="tree-stacked">&nbsp;rows</span>
										{:else if row.model?.kind === 'view'}
											—
										{:else}
											{pipelineView.formatCompact(row.model?.live.rows ?? 0)}<span class="tree-stacked">&nbsp;rows</span>
										{/if}
									</span>
									<span class="tree-replay" class:tree-blank={!row.model || row.model.kind === 'view'}>
										{#if row.model?.anchor === 'eligible'}
											<span class="tree-stacked">Replay&nbsp;</span><span class="inline-flex items-center gap-1 font-mono text-[10px]" style:color="var(--sb-secondary)"
												><AnchorIcon size={10} /> anchor</span
											>
										{:else if row.model}
											<span class="tree-stacked">Replay&nbsp;</span><span class="text-[var(--sb-text-faint)] font-mono text-[10px]"
												>{row.model.anchor === 'aggregate'
													? 'aggregate'
													: row.model.anchor === 'mutable_ref'
														? 'mutable ref'
														: row.model.anchor === 'never'
															? 'anchor never'
															: 'view'}</span
											>
										{/if}
									</span>
								</div>
							</div>
						{/each}
					</div>
					{/if}
				</div>

				<!-- side references -->
				{#if sideRefs.length}
					<div>
						<div
							class="text-muted-foreground flex items-baseline gap-2 pb-2 text-[12px] font-medium"
						>
							Side references
						</div>
						{#each sideRefs as item (item.from + item.ref.name)}
							<div class="flex items-center gap-2.5 border-b border-[var(--border-subtle)] py-2">
								<a href="{base}/catalog/{item.from}" class="text-primary code text-[11.5px] hover:underline"
									>{item.from}</a
								>
								<span class="text-[var(--sb-text-faint)] font-mono text-[11px]">←</span>
								<a
									href={item.ref.isSource
										? `${base}/sources/${item.ref.name}`
										: `${base}/catalog/${item.ref.name}`}
									class="text-muted-foreground hover:text-foreground code text-[11.5px] hover:underline"
									>{item.ref.name}</a
								>
								<span
									class="ml-auto font-mono text-[10.5px]"
									style:color={item.ref.type === 'mutable_reference'
										? 'var(--sb-warning)'
										: 'var(--sb-text-faint)'}>{pipelineView.refTypeLabel[item.ref.type]}</span
								>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- right rail -->
			<div class="flex flex-col gap-5">
				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Definition
					</div>
					<FactRow label="Selector" value="pipeline:{pipeline.name}" mono />
					<FactRow label="Directory" value={pipeline.directory} mono />
					<FactRow label="Source" value={pipeline.sourceName ?? 'none'} mono />
					<FactRow label="Mode" value={pipeline.mode === 'virtual' ? 'Virtual' : 'Direct'} />
					<FactRow label="Boundary" value={pipeline.boundaryMode ?? '—'} mono />
					<FactRow label="Models" value={String(models.length)} />
					<FactRow label="Database" value={project.database} mono />
					{#if pipeline.naming?.viewPrefix}
						<FactRow label="View prefix" value={pipeline.naming.viewPrefix} mono />
					{/if}
					{#if pipeline.naming?.tablePrefix}
						<FactRow label="Table prefix" value={pipeline.naming.tablePrefix} mono />
					{/if}
				</div>

				{#if source}
					<div>
						<div
							class="text-muted-foreground pb-1.5 text-[12px] font-medium"
						>
							Source window
						</div>
					<FactRow label="Retained from" value={pipelineView.formatTimestamp(source.live.oldestEventAt)} />
					<FactRow label="Newest event" value={pipelineView.formatTimestamp(source.live.newestEventAt)} />
					<FactRow label="Retained rows" value={pipelineView.formatCompact(source.live.rows)} />
					</div>
				{/if}

				<div>
					<div
						class="text-muted-foreground pb-1.5 text-[12px] font-medium"
					>
						Models
					</div>
					{#each models as model (model.name)}
					{@const counts = pipelineView.auditCounts(project, model.name)}
						<div class="flex items-center gap-2 border-b border-[var(--border-subtle)] py-1.5">
							<a href="{base}/catalog/{model.name}" class="text-primary code truncate text-[11.5px] hover:underline"
								>{model.name}</a
							>
							<span class="ml-auto shrink-0 font-mono text-[10px]">
								{#if counts.total && project.checkResultsArrived}
									<span
										style:color={counts.failing
											? 'var(--sb-error)'
											: counts.warning
												? 'var(--sb-warning)'
												: 'var(--sb-success)'}>{counts.passing}/{counts.total}</span
									>
								{/if}
							</span>
							<span class="shrink-0 text-right font-mono text-[10px]"
								>{pipelineView.formatAgo(model.live.newestRowAt, project.capturedAt)}</span
							>
						</div>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	/* The Stream tree lays its rows out by the width of its own column, not the window: columns when they fit,
	   and otherwise the name and status on one line with the other facts wrapping beneath. */
	.stream-tree {
		container-type: inline-size;
	}
	.tree-head {
		display: none;
	}
	.tree-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		column-gap: 12px;
		padding-inline: 12px;
	}
	.tree-guides {
		display: flex;
		grid-area: 1 / 1 / span 2 / auto;
	}
	.tree-name {
		grid-area: 1 / 2;
		overflow-wrap: anywhere;
	}
	.tree-status {
		grid-area: 1 / 3;
	}
	.tree-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
		grid-area: 2 / 2 / auto / span 2;
		padding-top: 2px;
		overflow-wrap: anywhere;
	}
	.tree-blank {
		display: none;
	}
	/* Stacked rows are two lines tall, so the branch meets the name's line and not the middle of the row. */
	.tree-row :global(.sb-tree-guide-elbow::after) {
		top: 9px;
	}
	.tree-row :global(.sb-tree-guide-last::before) {
		bottom: auto;
		height: 9px;
	}
	@container (min-width: 820px) {
		.tree-head,
		.tree-row {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) 112px 210px 62px 84px 92px;
			align-items: center;
			column-gap: 12px;
			padding-inline: 12px;
		}
		.tree-head > :first-child {
			grid-column: 1 / span 2;
		}
		.tree-guides {
			grid-area: 1 / 1;
			align-self: stretch;
		}
		.tree-meta {
			display: contents;
		}
		.tree-engine {
			grid-area: 1 / 3;
		}
		.tree-relation {
			grid-area: 1 / 4;
		}
		.tree-rows {
			grid-area: 1 / 5;
			text-align: right;
		}
		.tree-status {
			grid-area: 1 / 6;
		}
		.tree-replay {
			grid-area: 1 / 7;
		}
		.tree-blank {
			display: inline;
		}
		.tree-stacked {
			display: none;
		}
		.tree-row :global(.sb-tree-guide-elbow::after) {
			top: 50%;
		}
		.tree-row :global(.sb-tree-guide-last::before) {
			bottom: 50%;
			height: auto;
		}
	}
</style>
