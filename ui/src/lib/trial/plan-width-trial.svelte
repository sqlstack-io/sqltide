<script lang="ts" module>
	export type PlanWidth = 'today' | 'fill' | 'centred';
	const KEY: string = 'sqltide-trial-plan-width';
	const STYLES: { value: PlanWidth; label: string; title: string }[] = [
		{ value: 'today', label: 'Today', title: 'Capped at 1,354px and held left' },
		{ value: 'fill', label: 'Fill', title: 'The page’s full width; columns as wide as their content' },
		{ value: 'centred', label: 'Centred', title: 'Capped at 1,354px and centred' }
	];
</script>

<script lang="ts">
	// TRIAL ONLY, not for merging: a switch between widths for the Plan page, remembered in this browser.
	// The rules below restyle the shared plan parts from outside, which a real change would do in the parts.
	import SegmentedFilter from '@sqlstack/ui-kit/list/segmented-filter.svelte';
	import { onMount } from 'svelte';

	let width = $state<PlanWidth>('today');
	onMount(() => {
		const kept: string | null = localStorage.getItem(KEY);
		if (STYLES.some((style) => style.value === kept)) width = kept as PlanWidth;
		return () => document.documentElement.removeAttribute('data-plan-width');
	});
	$effect(() => {
		document.documentElement.setAttribute('data-plan-width', width);
	});
</script>

<span class="try" data-testid="plan-width-trial">
	<span class="label">Try width</span>
	<SegmentedFilter label="Try a width for the plan" value={width} options={STYLES} onselect={(next: PlanWidth) => ((width = next), localStorage.setItem(KEY, next))} />
</span>

<style>
	.try {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 1px 2px 1px 8px;
		border: 1px dashed var(--border);
		border-radius: var(--radius);
	}
	.label {
		color: var(--sb-text-faint);
		font-size: 11.5px;
		white-space: nowrap;
	}

	/* Fill: nothing is capped, so the toolbar, the graph, the index and the list end at the page's edge. */
	:global(html[data-plan-width='fill'] .plan-browser),
	:global(html[data-plan-width='fill'] .summary.capped),
	:global(html[data-plan-width='fill'] :is(.protections, .facts, .graph, .roots, .own, .danger, .orders)) {
		max-width: none;
	}
	/* Fill: every row shares three columns: the name as wide as the longest name, the action after it, the reason in the rest. */
	@media (min-width: 1100px) {
		:global(html[data-plan-width='fill'] .plan-browser .rows) {
			display: grid;
			grid-template-columns: fit-content(42%) max-content minmax(0, 1fr);
			column-gap: 32px;
		}
		:global(html[data-plan-width='fill'] .plan-browser .rows > *),
		:global(html[data-plan-width='fill'] .plan-browser .rows > .plan-row > *) {
			grid-column: 1 / -1;
		}
		:global(html[data-plan-width='fill'] .plan-browser .rows > .plan-row),
		:global(html[data-plan-width='fill'] .plan-browser .rows > .plan-row > .row) {
			display: grid;
			grid-template-columns: subgrid;
			column-gap: 32px;
		}
	}
	/* Fill, between a phone and 1,100px: three columns would squeeze the reason, so it goes under the name as it does on a phone. */
	@media (min-width: 768px) and (max-width: 1099px) {
		:global(html[data-plan-width='fill'] .plan-browser .plan-row > .row) {
			grid-template-columns: minmax(0, 1fr) fit-content(40%);
			gap: 2px 12px;
		}
		:global(html[data-plan-width='fill'] .plan-browser .plan-row > .row > .detail) {
			grid-column: 1 / -1;
		}
	}
	/* Fill: a reason that has to wrap keeps a word with "· diff", so the link is never alone on a line, and a long word breaks. */
	:global(html[data-plan-width='fill'] .plan-browser .row .detail) {
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	/* Centred: today's cap, with the spare width shared between both sides. */
	:global(html[data-plan-width='centred'] .plan-browser),
	:global(html[data-plan-width='centred'] .summary.capped),
	:global(html[data-plan-width='centred'] :is(.protections, .facts, .graph, .roots, .own, .danger, .orders)) {
		width: 100%;
		margin-right: auto;
		margin-left: auto;
	}
</style>
