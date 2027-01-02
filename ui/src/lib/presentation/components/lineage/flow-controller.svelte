<script module lang="ts">
	/**
	 * Mirrors the subset of SvelteFlow's FitViewOptions callers need. The
	 * `fitView` ATTRIBUTE on <SvelteFlow> applies fitViewOptions, but a
	 * programmatic fitView() call does not inherit them — so a caller that
	 * refits after a layout change has to restate its zoom bounds or it will
	 * blow past them.
	 */
	export type FitOptions = {
		duration?: number;
		padding?: number;
		minZoom?: number;
		maxZoom?: number;
	};

	/**
	 * One definition, used both for the <SvelteFlow> fitView attribute and for
	 * any programmatic refit. When these drifted apart the initial frame and the
	 * refit disagreed, so every page load visibly settled from one to the other.
	 */
	export const DEFAULT_FIT: FitOptions = { padding: 0.08, minZoom: 0.4, maxZoom: 1.1 };

	/** TRIAL: what a host needs to size its block from the drawing and to open it on the first cards. */
	export type FlowView = {
		/** The box round every card at zoom 1, and the middle of the leftmost cards; null before the layout is in. */
		drawing: () => { x: number; y: number; width: number; height: number; firstY: number } | null;
		show: (viewport: { x: number; y: number; zoom: number }) => void;
	};
</script>

<script lang="ts">
	// Lives inside <SvelteFlow> so it can access the flow context, and exposes
	// fitView() upward so the parent can reset pan+zoom after re-layout.
	import { useSvelteFlow } from '@xyflow/svelte';

	let { fitView = $bindable(), view = $bindable() }: { fitView?: (opts?: FitOptions) => void; view?: FlowView } = $props();

	const flow = useSvelteFlow();
	fitView = (opts) => flow.fitView({ duration: 300, ...opts });
	view = {
		drawing: () => {
			const cards = flow.getNodes().filter((node) => !node.hidden && !node.id.startsWith('group:') && !node.id.startsWith('lane:'));
			if (!cards.length) return null;
			const boxes = cards.map((node) => ({
				left: node.position.x,
				top: node.position.y,
				right: node.position.x + (node.measured?.width ?? node.width ?? 186),
				bottom: node.position.y + (node.measured?.height ?? node.height ?? 64)
			}));
			const x: number = Math.min(...boxes.map((box) => box.left));
			const y: number = Math.min(...boxes.map((box) => box.top));
			const first = boxes.filter((box) => box.left <= x + 10);
			return {
				x,
				y,
				width: Math.max(...boxes.map((box) => box.right)) - x,
				height: Math.max(...boxes.map((box) => box.bottom)) - y,
				firstY: first.reduce((sum, box) => sum + (box.top + box.bottom) / 2, 0) / first.length
			};
		},
		show: (viewport) => void flow.setViewport(viewport, { duration: 0 })
	};
</script>
