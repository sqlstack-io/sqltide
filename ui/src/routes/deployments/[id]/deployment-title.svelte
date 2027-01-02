<script lang="ts">
	import { base } from '$app/paths';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { plural } from '@sqlstack/ui-kit/counts';
	import StatusLabel from '@sqlstack/ui-kit/list/status-label.svelte';
	import type { DeploymentDetail } from '$lib/domain/types';
	import { deploymentStateTone } from '$lib/status/constants';
	import { deploymentLabel } from '$lib/status/main/deployment-label';

	// The way back to Deployments and, once the deployment has loaded, its state.
	let { detail }: { detail: DeploymentDetail | null } = $props();
</script>

<div class="flex items-center gap-2 pb-3">
	<a href="{base}/deployments" class="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[12.5px]"
		><ArrowLeftIcon size={12} /> Deployments</a
	>
	{#if detail}
	<StatusLabel
		tone={deploymentStateTone[detail.state] ?? 'var(--sb-text-faint)'}
		label={deploymentLabel(detail)}
	/>
	{#if detail.state === 'physical_missing'}
		<span class="text-[11.5px]" style:color="var(--sb-error)">
			{#if detail.missingRelationNames.length > 0}{plural(detail.missingRelationNames.length, 'mapped relation')} missing · {/if}Promotion and rollback are disabled
		</span>
	{/if}
	{/if}
</div>
