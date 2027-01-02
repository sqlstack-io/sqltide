<script lang="ts">
	import LineageCanvas from '$lib/presentation/components/lineage/lineage-canvas.svelte';
	import { DEFAULT_FIT, type FitOptions } from '$lib/presentation/components/lineage/flow-controller.svelte';
	import RotateIcon from '@lucide/svelte/icons/rotate-ccw';
	import EdgeLegend from '$lib/presentation/components/lineage/edge-legend.svelte';
	import { compactGraphExtent } from '$lib/lineage/main/compact-graph-extent';
	import { buildLogicalGraph } from '$lib/domain/main/graphs/build-logical-graph';
	import { modelByName } from '$lib/domain/main/lookups/model-by-name';
	import type { Project } from '$lib/domain/types';
	import type { Graph, GraphNode } from '$lib/lineage/types';
	import type { Plan } from '$lib/planning/types';

	type Props = {
		project: Project;
		plan: Plan;
		/** Models `--exclude` leaves out; they keep their published version. */
		excluded?: string[];
		/** Models the selection names, for plans whose entries don't say why each model is in (virtual). */
		selected?: string[];
		/** Fill the box the graph is put in, as the Graph view does, instead of fitting its height to the graph. */
		fill?: boolean;
	};
	let { project, plan, excluded = [], selected = [], fill = false }: Props = $props();

	/**
	 * Above a plan's list the canvas is as tall as the graph it draws, so a short pipeline leaves no
	 * empty canvas, and never taller than the cap. A graph whose cards could not be read at the zoom
	 * that fits it there, as on a phone, is left to the Graph view, so the list keeps its place.
	 */
	const CAP: number = 360;
	const MIN_HEIGHT: number = 96;
	/** Below this zoom a card's name is too small to read. */
	const READABLE_ZOOM: number = 0.45;
	/** The share of the canvas the fitted graph fills; the rest is the padding round it. */
	const FILL: number = 0.84;
	/** Room for the line a card adds under its name, which the layout does not count. */
	const NOTE_ROOM: number = 20;
	/** The zoom buttons stand in a column at the canvas's corner; a shorter canvas would have them cover a card. */
	const CONTROLS_ROOM: number = 240;
	let width = $state<number>(0);
	let boxHeight = $state<number>(0);

	/**
	 * The lineage graph cut down to the plan.
	 *
	 * Two tiers, because a table can say WHICH models are in scope but not what
	 * shape the blast radius has:
	 *
	 *   selected   named by a selector
	 *   in scope   dragged in downstream — also dropped and recreated
	 *   held back  read but not rebuilt — sources and models outside the closure
	 *
	 * The held-back tier is drawn rather than filtered out. Dropping it would
	 * leave the closure looking self-rooting, hiding exactly the inputs someone
	 * checking a destructive command needs to see.
	 */
	const inScope = $derived(
		new Set<string>([
			...plan.entries.map((entry) => entry.modelName),
			...plan.phases.flatMap((phase) => phase.modelNames)
		])
	);
	/**
	 * Separating these two is the whole point of the scope card's "1 selected ·
	 * 9 downstream of selection": the second number is the one that surprises
	 * people, and only the graph shows where it goes.
	 */
	const selectedNames = $derived(
		new Set<string>([
			...plan.entries.filter((entry) => entry.reason === 'selected').map((entry) => entry.modelName),
			...selected.filter((name) => inScope.has(name))
		])
	);
	const heldBack = $derived(
		new Set<string>([
			...plan.prerequisites.map((prerequisite) => prerequisite.name),
			...plan.phases.flatMap((phase) => phase.contextModelNames)
		])
	);

	const full = $derived<Graph>(buildLogicalGraph(project));

	const graph = $derived<Graph>({
		nodes: full.nodes.filter(
			(node) => inScope.has(node.logicalName) || heldBack.has(node.logicalName)
		),
		edges: full.edges.filter((edge) => {
			const source: GraphNode | undefined = full.nodes.find((node) => node.id === edge.source);
			const target: GraphNode | undefined = full.nodes.find((node) => node.id === edge.target);
			if (!source || !target) return false;
			const keep: (name: string) => boolean = (name: string): boolean =>
				inScope.has(name) || heldBack.has(name);
			return keep(source.logicalName) && keep(target.logicalName);
		})
	});

	const mutedIds = $derived(
		new Set<string>(
			graph.nodes.filter((node) => !inScope.has(node.logicalName)).map((node) => node.id)
		)
	);

	const excludedIds = $derived(
		new Set<string>(
			graph.nodes
				.filter((node) => excluded.includes(node.logicalName) && !inScope.has(node.logicalName))
				.map((node) => node.id)
		)
	);

	/** The kinds of card this graph draws, which the row above it names. */
	const used = $derived({
		selected: graph.nodes.some((node) => selectedNames.has(node.logicalName)),
		downstream: graph.nodes.some((node) => inScope.has(node.logicalName) && !selectedNames.has(node.logicalName)),
		read: graph.nodes.some((node) => !inScope.has(node.logicalName) && !excluded.includes(node.logicalName)),
		excluded: graph.nodes.some((node) => excluded.includes(node.logicalName) && !inScope.has(node.logicalName))
	});

	const emphasisIds = $derived(
		new Set<string>(
			graph.nodes.filter((node) => selectedNames.has(node.logicalName)).map((node) => node.id)
		)
	);

	/**
	 * Being a replay root is already visible: it is exactly a model whose driving
	 * edge arrives from a held-back node. What the shape cannot say is how the
	 * replay is BOUNDED, and that an aggregate may not honour the bound at all —
	 * so only those two facts are annotated.
	 */
	/** Prerequisites the warehouse does not actually hold — the plan would fail. */
	const missingNames = $derived(
		new Set<string>(
			plan.prerequisites
				.filter((prerequisite) => !prerequisite.present)
				.map((prerequisite) => prerequisite.name)
		)
	);

	const notes = $derived.by(() => {
		const map = new Map<string, { text: string; tone: 'info' | 'warn' }>();
		const bounded: boolean = plan.replayWindow.mode === 'from';
		for (const node of graph.nodes) {
			if (missingNames.has(node.logicalName)) {
				map.set(node.id, { text: 'missing — not in warehouse', tone: 'warn' });
				continue;
			}
			if (!inScope.has(node.logicalName)) continue;
			const root: Plan['replayRoots'][number] | undefined = plan.replayRoots.find(
				(item) => item.modelName === node.logicalName
			);
			const aggregate: boolean = modelByName(project, node.logicalName)?.isAggregate ?? false;
			// Aggregation prevents a clean split, so a start time may be ignored and
			// the whole history replayed. That is a cost surprise, not a detail.
			if (bounded && aggregate) {
				map.set(node.id, { text: 'may replay all', tone: 'warn' });
			} else if (root) {
				map.set(node.id, { text: `root · ${root.boundaryMode}`, tone: 'info' });
			}
		}
		return map;
	});

	// Selection changes the node set, so the layout must be recomputed rather
	// than reused; the canvas keys its relayout off this.
	const salt = $derived(
		`plan:${graph.nodes.length}:${mutedIds.size}:${plan.command.length}:${plan.replayWindow.mode}`
	);

	const extent = $derived(compactGraphExtent(graph));
	/** The zoom at which the whole graph fits the width and the cap, never above 1; null until both are known. */
	const zoom = $derived(extent && width ? Math.min(1, (width * FILL) / extent.width, (CAP * FILL) / (extent.height + NOTE_ROOM)) : null);
	const readable = $derived(fill || (zoom !== null && zoom >= READABLE_ZOOM));
	const height = $derived(extent && zoom !== null ? Math.max(MIN_HEIGHT, Math.ceil(((extent.height + NOTE_ROOM) * zoom) / FILL)) : MIN_HEIGHT);

	let selectedId = $state<string | null>(null);
	let canvas = $state<{ relayout: () => void } | undefined>();
	let fitView = $state<((opts?: FitOptions) => void) | undefined>();

	// A programmatic fitView() does not inherit the fitViewOptions given to the
	// <SvelteFlow> attribute, so the bounds have to be restated or a small plan
	// zooms to 1.8. Sharing one constant keeps the refit framing identical to
	// the initial one.
	const FIT: FitOptions = DEFAULT_FIT;

	// Changing the selection changes the node set, and SvelteFlow's `fitView`
	// attribute only fires on init. Without this the graph keeps the previous
	// selection's pan and zoom, so a narrower plan lands off-screen.
	//
	// The box's own size is part of the key. A one-row graph is as tall at a phone's
	// width as on a desktop, so a window made narrower would otherwise keep the wide
	// window's zoom and push its last cards past the edge.
	//
	// A plain variable, not $state: comparing against it inside the effect would
	// otherwise make the effect depend on its own write.
	let fittedSalt: string | null = null;
	$effect(() => {
		// Until the box is measured there is no size to fit to.
		if (!width) return;
		const key: string = `${salt}:${width}:${boxHeight}:${height}:${readable}`;
		if (key === fittedSalt) return;
		const first: boolean = fittedSalt === null;
		fittedSalt = key;
		// On mount SvelteFlow's own fitView attribute has already framed the
		// graph. Refitting on top of it just animates from one frame to another,
		// which is the readjustment you see on every page load.
		if (first) return;
		// Queue behind the canvas's own layout effect.
		const timer: ReturnType<typeof setTimeout> = setTimeout(() => fitView?.(FIT), 80);
		return () => clearTimeout(timer);
	});
</script>

<div class="w-full" class:h-full={fill} bind:clientWidth={width} bind:clientHeight={boxHeight}>
<div class={fill ? 'flex h-full flex-col' : 'framed flex flex-col'} class:short={!fill && height < CONTROLS_ROOM} style:display={readable ? undefined : 'none'} data-testid="plan-graph">
	{#if graph.nodes.length === 0}
		<div class="text-muted-foreground grid place-items-center py-6 font-mono text-[11.5px]">
			nothing in scope
		</div>
	{:else}
		<!--
			Above the plan's list the row names only the kinds of card this graph draws. The edge kinds,
			the zoom hint and Reset layout are in the Graph view, which has the room for them.
		-->
		{#if fill || used.selected || used.downstream || used.read || used.excluded}
			<div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border-subtle)] px-2 py-1.5">
				{#if fill || used.selected}
					<span class="flex items-center gap-1.5 font-mono text-[10px]">
						<span class="ring-primary/70 h-[9px] w-[9px] rounded-[2px] border border-[var(--border-strong)] ring-2" style:background="var(--card)"></span>
						selected
					</span>
				{/if}
				{#if fill || used.downstream}
					<span class="flex items-center gap-1.5 font-mono text-[10px]">
						<span class="h-[9px] w-[9px] rounded-[2px] border border-[var(--border-strong)]" style:background="var(--card)"></span>
						downstream
					</span>
				{/if}
				{#if fill || used.read}
					<span class="text-[var(--sb-text-faint)] flex items-center gap-1.5 font-mono text-[10px]">
						<span class="h-[9px] w-[9px] rounded-[2px] border border-dashed border-[var(--border-strong)] opacity-45"></span>
						read, not rebuilt
					</span>
				{/if}
				{#if used.excluded}
					<span class="flex items-center gap-1.5 font-mono text-[10px]">
						<span
							class="h-[9px] w-[9px] rounded-[2px] border border-dashed"
							style:border-color="color-mix(in srgb, var(--sb-error) 55%, transparent)"
							style:background="color-mix(in srgb, var(--sb-error) 7%, var(--card))"
						></span>
						excluded, kept as published
					</span>
				{/if}
				{#if fill}
					<span class="bg-border h-[11px] w-px"></span>
					<EdgeLegend compact />
					<div class="ml-auto flex items-center gap-1.5">
						<span class="text-[var(--sb-text-faint)] hidden font-mono text-[10px] lg:inline">ctrl + scroll to zoom</span>
						<button
							class="text-muted-foreground hover:text-foreground flex items-center gap-1.5 rounded-[4px] border border-border px-2 py-1 font-mono text-[10px]"
							onclick={() => {
								canvas?.relayout();
								setTimeout(() => fitView?.(FIT), 80);
							}}
						>
							<RotateIcon size={11} /> Reset layout
						</button>
					</div>
				{/if}
			</div>
		{/if}

		<div class={fill ? 'min-h-0 flex-1' : ''} style:height={fill ? undefined : `${height}px`}>
			<LineageCanvas
				{project}
				{graph}
				{mutedIds}
				{emphasisIds}
				{excludedIds}
				{notes}
				groupMode="none"
				compactNodes
				embedded
				layoutSalt={salt}
				bind:selectedId
				bind:fitView
				bind:this={canvas}
			/>
		</div>
	{/if}
</div>
</div>

<style>
	/* Above the plan's list the graph has its own frame; in the Graph view the page frames it. */
	.framed {
		margin-bottom: 16px;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.short :global(.svelte-flow__controls) {
		display: none;
	}
</style>
