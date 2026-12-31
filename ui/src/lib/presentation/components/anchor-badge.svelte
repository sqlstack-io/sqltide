<script lang="ts">
	import AnchorIcon from '@lucide/svelte/icons/anchor';
	import { ANCHOR_REASON } from '$lib/domain/constants';
	import type { AnchorState } from '$lib/domain/types';

	let { anchor }: { anchor: AnchorState } = $props();

	// Anchor eligibility is SQLTide-native and operationally meaningful — it's
	// where a replay can start. Crucially we show WHY NOT, which the CLI never does.
	const shortLabel: Record<AnchorState, string> = {
		eligible: 'Anchor',
		aggregate: 'Aggregate',
		mutable_ref: 'Mutable ref',
		never: 'Anchor never',
		lineage_loss: 'No lineage',
		view: 'View'
	};

	const eligible = $derived(anchor === 'eligible');
</script>

<span
	class="inline-flex items-center gap-1 text-[12px]"
	style:color={eligible ? 'var(--sb-secondary)' : 'var(--sb-text-faint)'}
	title={ANCHOR_REASON[anchor]}
>
	{#if eligible}<AnchorIcon size={11} />{/if}
	{shortLabel[anchor]}
</span>
