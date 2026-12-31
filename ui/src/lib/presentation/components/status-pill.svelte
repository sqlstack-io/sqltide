<script lang="ts">
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { ModelStatus } from '$lib/domain/types';
	import { modelStatusHelp, modelStatusLabel, modelStatusTone } from '$lib/status/constants';

	let { status }: { status: ModelStatus } = $props();
</script>

<span title={modelStatusHelp[status]}>
	{#if status === 'unknown'}
		<span class="text-muted-foreground">—</span>
	{:else}
	<StatusLabel
		tone={modelStatusTone[status]}
		label={modelStatusLabel[status]}
		muted={status === 'source'}
	/>
	{/if}
</span>
