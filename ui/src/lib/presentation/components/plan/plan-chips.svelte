<script lang="ts">
	// The kind of build a plan is and how much it replays, as chips in the shared Plan page's toolbar.
	import { planChips } from '$lib/plan-view/main/plan-chips';
	import type { Plan } from '$lib/planning/types';

	type Props = {
		plan: Plan;
		/** The `--start-time` the command gives. */
		startTime: string | null;
	};
	let { plan, startTime }: Props = $props();
	const chips = $derived(planChips(plan, startTime));
</script>

<span class="chips">
	{#each chips as chip (chip.key)}<span class="sb-tag" title={chip.title} data-testid={chip.key === 'kind' ? 'plan-build-mode' : 'plan-replay'}>{chip.text}</span>{/each}
</span>

<style>
	/* Each chip sits in the toolbar's row as the shared option chips do, and wraps with them. */
	.chips {
		display: contents;
	}
	.chips .sb-tag {
		color: var(--foreground);
		font-variant-numeric: tabular-nums;
		/* A long range breaks onto the next line on a phone; it is never cut. */
		white-space: normal;
		overflow-wrap: anywhere;
	}
</style>
